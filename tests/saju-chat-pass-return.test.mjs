import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import { renderToStaticMarkup } from "react-dom/server";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const orderId = "10000000-0000-4000-8000-000000000001";
const otherOrderId = "10000000-0000-4000-8000-000000000002";
const paymentId = `saju-chat-${orderId}`;
const member = { id: "20000000-0000-4000-8000-000000000001" };
const otherMember = { id: "20000000-0000-4000-8000-000000000002" };
const paidAt = "2026-12-08T09:00:00Z";
const dbUrl = "https://chat-return.example.test";
const unavailable = { status: "unavailable" };

function load(path, adapters = {}) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const exports = {};
  new Function("require", "exports", compiled)((name) => {
    if (name === "server-only") return {};
    assert.ok(Object.hasOwn(adapters, name), `Unexpected dependency: ${name}`);
    return adapters[name];
  }, exports);
  return exports;
}

const characterKeys = load("../lib/ai-saju/chat/character-key.ts");

const react = require("react");
const jsxRuntime = require("react/jsx-runtime");
const cancelMessage = "사용자가 결제를 취소하였습니다.";

function renderReturn(query) {
  const { ChatPassReturn } = load(
    "../components/ai-saju/chat/chat-pass-return.tsx",
    {
      react,
      "react/jsx-runtime": jsxRuntime,
      "next/navigation": {
        useSearchParams: () => new URLSearchParams(query),
        useRouter: () => ({}),
      },
      "@/components/ui/button": {
        Button: ({ href, children }) =>
          react.createElement(href ? "a" : "button", { href }, children),
      },
      "@/lib/ai-saju/chat/pass-return-action": {
        confirmSajuChatPassReturn: () => assert.fail("Unexpected server call"),
      },
    },
  );
  return renderToStaticMarkup(react.createElement(ChatPassReturn));
}

test("포트원 실패 응답의 명시적 취소 문구는 고정 안내와 재확인 버튼을 보여 준다", () => {
  const query = new URLSearchParams({
    paymentId,
    character: "mago",
    code: "fixture-failure",
    message: cancelMessage,
  });
  const html = renderReturn(query);
  assert.match(html, /결제를 취소했어요/);
  assert.match(html, /다시 확인하기/);
  assert.match(html, /대화 목록으로/);
  assert.ok(!html.includes(cancelMessage));

  query.delete("paymentId");
  const withoutId = renderReturn(query);
  assert.match(withoutId, /결제를 취소했어요/);
  assert.doesNotMatch(withoutId, /다시 확인하기/);
});

test("추정 취소 코드, 모호한 메시지, 중복 쿼리는 기존 확인 화면을 사용한다", () => {
  const cases = [
    [{ code: "USER_CANCEL" }],
    [{ message: cancelMessage }],
    [{ code: " ", message: cancelMessage }],
    [{ code: "fixture-failure", message: `${cancelMessage} 원문 예시` }],
    [{ code: "fixture-failure", pgMessage: cancelMessage }],
    ...["paymentId", "character", "code", "message", "pgCode"].map(
      (duplicate) => [
        { code: "fixture-failure", message: cancelMessage, pgCode: "fixture" },
        duplicate,
      ],
    ),
  ];

  for (const [params, duplicate] of cases) {
    const query = new URLSearchParams({
      paymentId,
      character: "mago",
      ...params,
    });
    if (duplicate) query.append(duplicate, query.get(duplicate));
    const html = renderReturn(query);
    assert.match(
      html,
      duplicate === "paymentId"
        ? /결제 정보를 확인할 수 없어요/
        : /결제를 확인하고 있어요/,
    );
    assert.doesNotMatch(
      html,
      /결제를 취소했어요|사용자가 결제를 취소|원문 예시/,
    );
  }
});

function model(options = {}) {
  const order = {
    id: orderId,
    user_id: member.id,
    payment_id: paymentId,
    payment_method: "portone_test",
    payment_status: "pending",
    amount: 9900,
    currency: "KRW",
    paid_at: null,
    ...options.order,
  };
  const session = { user: member, error: null, ...options.session };
  const calls = [];
  let failIssue = options.failIssue;
  let failRead = options.failRead;
  const db = createClient(dbUrl, "fixture-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      async fetch(input, init) {
        const url = new URL(input);
        assert.equal(url.origin, dbUrl);
        if (url.pathname === "/rest/v1/rpc/issue_saju_chat_pass") {
          calls.push("issue");
          assert.equal(init.method, "POST");
          assert.deepEqual(JSON.parse(init.body), { p_order_id: orderId });
          assert.equal(order.payment_status, "paid");
          if (failIssue) {
            failIssue = false;
            return Response.json({ code: "P0001" }, { status: 400 });
          }
          return Response.json({ id: "fixture-pass" });
        }

        assert.equal(url.pathname, "/rest/v1/saju_chat_orders");
        const filters = [...url.searchParams].filter(
          ([column]) => column !== "select",
        );
        const matches = filters.every(
          ([column, filter]) => filter === `eq.${order[column]}`,
        );
        if (init.method === "GET") {
          const accessCheck = url.searchParams.get("select") === "id";
          calls.push(accessCheck ? "access" : "read");
          if (accessCheck) {
            assert.deepEqual(filters.map(([column]) => column).sort(), [
              "id",
              "payment_id",
              "user_id",
            ]);
            if (failRead) {
              failRead = false;
              return Response.json({ code: "P0001" }, { status: 400 });
            }
          }
          return Response.json(matches ? [order] : []);
        }

        assert.equal(init.method, "PATCH");
        calls.push("save");
        assert.ok(matches);
        Object.assign(order, JSON.parse(init.body));
        return Response.json([{ id: orderId }]);
      },
    },
  });
  const admin = { createAdminClient: () => db };
  const confirmPayment = load("../lib/ai-saju/chat/pass-payment.ts", {
    "@/lib/supabase/admin": admin,
    "@/lib/payments/portone": {
      async verifyPortonePaid(id, amount) {
        calls.push("verify");
        assert.equal(id, paymentId);
        assert.equal(amount, 9900);
        return { ok: true, paidAt };
      },
    },
  });
  const { confirmSajuChatPassReturn: confirm } = load(
    "../lib/ai-saju/chat/pass-return-action.ts",
    {
      "./character-key": characterKeys,
      "@/lib/supabase/admin": admin,
      "@/lib/supabase/server": {
        createClient: () => ({
          auth: {
            async getUser() {
              calls.push("auth");
              return { data: { user: session.user }, error: session.error };
            },
          },
        }),
      },
      "./pass-payment": confirmPayment,
    },
  );
  return { calls, confirm, order, session };
}

test("채팅 결제 ID 형식이 틀리면 회원과 주문을 조회하지 않는다", async () => {
  const state = model();
  for (const input of [
    null,
    [paymentId],
    `saju-${orderId}`,
    "saju-chat-invalid",
    `${paymentId}\n`,
  ]) {
    assert.deepEqual(await state.confirm(input, "mago"), unavailable);
  }
  assert.deepEqual(state.calls, []);
});

test("미로그인, 익명 회원, 다른 회원, 누락·불일치 주문은 같은 응답을 받는다", async () => {
  for (const [options, input, calls] of [
    [
      { session: { user: null, error: { name: "AuthSessionMissingError" } } },
      paymentId,
      ["auth"],
    ],
    [
      { session: { user: { ...member, is_anonymous: true } } },
      paymentId,
      ["auth"],
    ],
    [{ session: { user: otherMember } }, paymentId, ["auth", "access"]],
    [{ order: { user_id: null } }, paymentId, ["auth", "access"]],
    [{ order: { payment_id: "different" } }, paymentId, ["auth", "access"]],
    [{}, `saju-chat-${otherOrderId}`, ["auth", "access"]],
  ]) {
    const state = model(options);
    assert.deepEqual(await state.confirm(input, "mago"), unavailable);
    assert.deepEqual(state.calls, calls);
    assert.equal(state.order.payment_status, "pending");
  }
});

test("대화 스위치가 꺼져도 시작한 본인 주문을 확인한다", async () => {
  const previous = process.env.AI_SAJU_CHAT_ENABLED;
  process.env.AI_SAJU_CHAT_ENABLED = "0";
  try {
    const state = model();
    assert.deepEqual(await state.confirm(paymentId, "seonnyeo"), {
      status: "confirmed",
      href: "/ai-saju/chat/seonnyeo",
    });
    assert.deepEqual(state.calls, [
      "auth",
      "access",
      "read",
      "verify",
      "save",
      "issue",
    ]);
  } finally {
    if (previous === undefined) delete process.env.AI_SAJU_CHAT_ENABLED;
    else process.env.AI_SAJU_CHAT_ENABLED = previous;
  }
});

test("발급 실패 뒤 같은 주문을 다시 확인하면 회원 권한을 대조한 뒤 발급을 이어 간다", async () => {
  const state = model({ failIssue: true });
  assert.deepEqual(await state.confirm(paymentId, "todak"), {
    status: "retry",
  });
  assert.equal(state.order.payment_status, "paid");
  assert.equal(state.order.paid_at, paidAt);

  state.session.user = otherMember;
  assert.deepEqual(await state.confirm(paymentId, "todak"), unavailable);
  assert.deepEqual(state.calls.splice(0), [
    "auth",
    "access",
    "read",
    "verify",
    "save",
    "issue",
    "auth",
    "access",
  ]);

  state.session.user = member;
  assert.deepEqual(await state.confirm(paymentId, "todak"), {
    status: "confirmed",
    href: "/ai-saju/chat/todak",
  });
  assert.deepEqual(state.calls, ["auth", "access", "read", "issue"]);
});

test("주문 조회가 일시 실패하면 결제 조회 없이 재시도 안내를 보낸다", async () => {
  const state = model({ failRead: true });
  assert.deepEqual(await state.confirm(paymentId, "mago"), { status: "retry" });
  assert.deepEqual(state.calls, ["auth", "access"]);
});

test("허용되지 않은 캐릭터 키와 누락된 키는 대화 목록으로 연결한다", async () => {
  const state = model({ order: { payment_status: "paid", paid_at: paidAt } });
  for (const character of [
    null,
    "toString",
    "../mago",
    "https://example.test",
  ]) {
    assert.deepEqual(await state.confirm(paymentId, character), {
      status: "confirmed",
      href: "/ai-saju/chat",
    });
  }
});

test("상담권 확인 뒤 사용하던 대화방으로 돌아간다", async () => {
  const state = model({ order: { payment_status: "paid", paid_at: paidAt } });
  for (const key of ["seonnyeo", "cheongnam", "dosa", "dasibom"]) {
    assert.deepEqual(await state.confirm(paymentId, key), {
      status: "confirmed",
      href: `/ai-saju/chat/${key}`,
    });
  }
});
