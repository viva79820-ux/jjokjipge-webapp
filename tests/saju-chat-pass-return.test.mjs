import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const react = require("react");
const { installClassDom, textOf } = require("./classes-dom.mjs");
const orderId = "10000000-0000-4000-8000-000000000001";
const member = { id: "20000000-0000-4000-8000-000000000001" };
const otherMember = { id: "20000000-0000-4000-8000-000000000002" };
const cancelMessage = "사용자가 결제를 취소하였습니다.";
const failureMessages = {
  cancelled: "결제를 취소했어요.",
  approve_failed: "카드 결제를 승인하지 못했어요. 결제 내역을 확인해 주세요.",
  amount_mismatch: "결제 금액이 주문과 달라요. 고객센터에 문의해 주세요.",
  save_failed:
    "결제 결과를 저장하지 못했어요. 다시 결제하기 전에 고객센터에 문의해 주세요.",
  invalid: "결제 정보를 확인하지 못했어요.",
};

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

const paymentCopy = load("../components/ai-saju/pay/payment-id.ts");
const jsxRuntime = require("react/jsx-runtime");

function renderReturn(query, action) {
  const { ChatPassReturn } = load(
    "../components/ai-saju/chat/chat-pass-return.tsx",
    {
      react,
      "react/jsx-runtime": jsxRuntime,
      "next/navigation": {
        useSearchParams: () => new URLSearchParams(query),
      },
      "@/components/ui/button": {
        Button: ({ href, children, onClick }) =>
          react.createElement(
            href ? "a" : "button",
            { href, onClick },
            children,
          ),
      },
      "@/components/ai-saju/pay/payment-id": paymentCopy,
      "@/lib/ai-saju/chat/pass-return-action": {
        readSajuChatPassReturn:
          action || (() => assert.fail("Unexpected server call")),
      },
    },
  );
  return renderToStaticMarkup(react.createElement(ChatPassReturn));
}

test("실패 코드마다 고정 안내를 보여주고 포트원 취소 문구는 쓰지 않는다", () => {
  for (const [code, message] of Object.entries(failureMessages)) {
    const html = renderReturn(
      new URLSearchParams({ order: orderId, result: "failed", code }),
    );
    assert.match(html, /결제가 완료되지 않았어요/);
    assert.ok(html.includes(message), code);
    assert.equal(html.includes(cancelMessage), false, code);
    assert.equal(html.includes("다시 확인하기"), false, code);
    assert.match(html, /href="\/ai-saju\/chat"/);
  }

  const unknown = renderReturn(
    new URLSearchParams({
      order: orderId,
      result: "failed",
      code: "USER_CANCEL",
      message: cancelMessage,
    }),
  );
  assert.ok(unknown.includes(failureMessages.invalid));
  assert.equal(unknown.includes(cancelMessage), false);

  const legacy = renderReturn(
    new URLSearchParams({
      paymentId: `saju-chat-${orderId}`,
      code: "fixture-failure",
      message: cancelMessage,
    }),
  );
  assert.match(legacy, /결제 정보를 확인할 수 없어요/);
  assert.equal(legacy.includes("결제를 취소했어요"), false);
  assert.equal(legacy.includes(cancelMessage), false);
});

test("중복된 결과 쿼리와 주문 번호가 없는 성공은 결제 정보 안내로 돌린다", () => {
  const duplicated = new URLSearchParams({
    order: orderId,
    result: "paid",
  });
  duplicated.append("result", "failed");
  const html = renderReturn(duplicated);
  assert.match(html, /결제 정보를 확인할 수 없어요/);
  assert.equal(html.includes("상담권이 발급되었어요"), false);

  const missingOrder = renderReturn(new URLSearchParams({ result: "paid" }));
  assert.match(missingOrder, /결제 정보를 확인할 수 없어요/);
});

test("성공 복귀는 발급을 확인하기 전에 대기 문구만 보여 준다", () => {
  const html = renderReturn(
    new URLSearchParams({ order: orderId, result: "paid" }),
  );
  assert.match(html, /결제를 확인하고 있어요/);
  assert.equal(html.includes("상담권이 발급되었어요"), false);
});

test("성공 복귀는 발급된 상담권과 남은 질문 수를 보여 준다", async () => {
  const document = installClassDom();
  const calls = [];
  const { ChatPassReturn } = load(
    "../components/ai-saju/chat/chat-pass-return.tsx",
    {
      react,
      "react/jsx-runtime": jsxRuntime,
      "next/navigation": {
        useSearchParams: () =>
          new URLSearchParams({ order: orderId, result: "paid" }),
      },
      "@/components/ui/button": {
        Button: ({ href, children, onClick }) =>
          react.createElement(
            href ? "a" : "button",
            { href, onClick },
            children,
          ),
      },
      "@/components/ai-saju/pay/payment-id": paymentCopy,
      "@/lib/ai-saju/chat/pass-return-action": {
        async readSajuChatPassReturn(id) {
          calls.push(id);
          if (calls.length === 1) {
            return {
              status: "issued",
              remaining: 10,
              paymentMethod: "kcp_test",
            };
          }
          return {
            status: "issued",
            remaining: 10,
            paymentMethod: "kcp_live",
          };
        },
      },
    },
  );
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const { createRoot } = await import("react-dom/client");
  const { act } = react;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(react.createElement(ChatPassReturn));
  });
  assert.match(textOf(container), /상담권이 발급되었어요/);
  assert.match(textOf(container), /남은 질문 10개/);
  assert.match(textOf(container), /테스트 결제 · 실제 청구 없음/);
  assert.deepEqual(calls, [orderId]);

  const liveParams = new URLSearchParams({
    order: "10000000-0000-4000-8000-000000000002",
    result: "paid",
  });
  const { ChatPassReturn: LiveReturn } = load(
    "../components/ai-saju/chat/chat-pass-return.tsx",
    {
      react,
      "react/jsx-runtime": jsxRuntime,
      "next/navigation": {
        useSearchParams: () => liveParams,
      },
      "@/components/ui/button": {
        Button: ({ href, children }) =>
          react.createElement(href ? "a" : "button", { href }, children),
      },
      "@/components/ai-saju/pay/payment-id": paymentCopy,
      "@/lib/ai-saju/chat/pass-return-action": {
        async readSajuChatPassReturn() {
          return {
            status: "issued",
            remaining: 7,
            paymentMethod: "kcp_live",
          };
        },
      },
    },
  );
  const live = document.createElement("div");
  document.body.appendChild(live);
  const liveRoot = createRoot(live);
  await act(async () => {
    liveRoot.render(react.createElement(LiveReturn));
  });
  assert.match(textOf(live), /남은 질문 7개/);
  assert.equal(textOf(live).includes("테스트 결제 · 실제 청구 없음"), false);
  await act(async () => {
    root.unmount();
    liveRoot.unmount();
  });
});

function model(options = {}) {
  const order = {
    id: orderId,
    user_id: member.id,
    payment_method: "kcp_test",
    payment_status: "paid",
    ...options.order,
  };
  const pass = {
    order_id: orderId,
    user_id: member.id,
    questions_total: 10,
    questions_used: 0,
    payment_status: "paid",
    ...options.pass,
  };
  const session = { user: member, error: null, ...options.session };
  const calls = [];
  const db = {
    from(table) {
      const filters = [];
      const chain = {
        select() {
          return chain;
        },
        eq(column, value) {
          filters.push([column, value]);
          return chain;
        },
        async maybeSingle() {
          calls.push(table);
          if (table === "saju_chat_orders" && options.failOrder) {
            return { data: null, error: { message: "fail" } };
          }
          if (table === "saju_chat_passes" && options.failPass) {
            return { data: null, error: { message: "fail" } };
          }
          const owner = filters.find(([column]) => column === "user_id")?.[1];
          if (table === "saju_chat_orders") {
            const id = filters.find(([column]) => column === "id")?.[1];
            if (order.user_id !== owner || order.id !== id) {
              return { data: null, error: null };
            }
            return {
              data: {
                payment_method: order.payment_method,
                payment_status: order.payment_status,
              },
              error: null,
            };
          }
          const passOrder = filters.find(
            ([column]) => column === "order_id",
          )?.[1];
          if (
            options.missingPass ||
            pass.user_id !== owner ||
            pass.order_id !== passOrder
          ) {
            return { data: null, error: null };
          }
          return { data: pass, error: null };
        },
      };
      return chain;
    },
  };
  const { readSajuChatPassReturn: read } = load(
    "../lib/ai-saju/chat/pass-return-action.ts",
    {
      "@/lib/supabase/admin": { createAdminClient: () => db },
      "@/lib/supabase/server": {
        createClient: async () => ({
          auth: {
            async getUser() {
              calls.push("auth");
              return { data: { user: session.user }, error: session.error };
            },
          },
        }),
      },
    },
  );
  return { calls, read, order };
}

test("주문 번호가 아니면 회원과 상담권을 조회하지 않는다", async () => {
  const state = model();
  for (const input of [null, orderId.slice(0, 8), `${orderId}\n`, [orderId]]) {
    assert.deepEqual(await state.read(input), { status: "unavailable" });
  }
  assert.deepEqual(state.calls, []);
});

test("비회원, 익명 회원, 다른 회원의 주문은 상담권을 돌려주지 않는다", async () => {
  for (const [options, calls] of [
    [
      { session: { user: null, error: { name: "AuthSessionMissingError" } } },
      ["auth"],
    ],
    [{ session: { user: { ...member, is_anonymous: true } } }, ["auth"]],
    [{ session: { user: otherMember } }, ["auth", "saju_chat_orders"]],
  ]) {
    const state = model(options);
    assert.deepEqual(await state.read(orderId), { status: "unavailable" });
    assert.deepEqual(state.calls, calls);
  }
});

test("결제 완료가 아닌 주문과 무통장 주문은 발급 화면으로 가지 않는다", async () => {
  for (const order of [
    { payment_status: "pending" },
    { payment_method: "bank_transfer" },
    { payment_method: "portone_test" },
  ]) {
    const state = model({ order });
    assert.deepEqual(await state.read(orderId), { status: "unavailable" });
    assert.deepEqual(state.calls, ["auth", "saju_chat_orders"]);
  }
});

test("본인의 결제 완료 상담권은 남은 질문 수를 돌려준다", async () => {
  for (const paymentMethod of ["kcp_test", "kcp_live"]) {
    const state = model({
      order: { payment_method: paymentMethod },
      pass: { questions_used: 3 },
    });
    assert.deepEqual(await state.read(orderId.toUpperCase()), {
      status: "issued",
      remaining: 7,
      paymentMethod,
    });
    assert.deepEqual(state.calls, [
      "auth",
      "saju_chat_orders",
      "saju_chat_passes",
    ]);
  }
});

test("상담권이 아직 없거나 조회가 실패하면 다시 확인만 허용한다", async () => {
  for (const options of [
    { missingPass: true },
    { failPass: true },
    { failOrder: true },
    { session: { error: { name: "AuthRetryableFetchError" }, user: null } },
  ]) {
    const state = model(options);
    assert.deepEqual(await state.read(orderId), { status: "retry" });
  }
  const missing = model({ missingPass: true });
  await missing.read(orderId);
  assert.deepEqual(missing.calls, [
    "auth",
    "saju_chat_orders",
    "saju_chat_passes",
  ]);
  const failedOrder = model({ failOrder: true });
  await failedOrder.read(orderId);
  assert.deepEqual(failedOrder.calls, ["auth", "saju_chat_orders"]);
});
