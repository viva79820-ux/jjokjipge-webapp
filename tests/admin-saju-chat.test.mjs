import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";

const ts = createRequire(import.meta.url)("typescript");
const root = new URL("../", import.meta.url);
const read = (file) =>
  readFileSync(new URL(file, root), "utf8").replace(/\r\n/g, "\n");

function load(file, adapters = {}, processStub = process) {
  const exports = {};
  const output = ts.transpileModule(read(file), {
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  new Function("require", "exports", "process", output)(
    (name) => {
      assert.ok(name in adapters, `${file}: ${name}`);
      return adapters[name];
    },
    exports,
    processStub,
  );
  return exports;
}

function functionBody(source, name) {
  const start = source.search(
    new RegExp(`(?:export\\s+)?async function ${name}\\b`),
  );
  assert.ok(start >= 0, name);
  const rest = source.slice(start);
  const next = rest.slice(1).search(/\n(?:export\s+)?(?:async\s+)?function\s+/);
  return next === -1 ? rest : rest.slice(0, next + 1);
}

const orderRules = load("lib/admin/saju-order-rules.ts");
const refundInput = load("lib/admin/saju-chat-refund-input.ts");
const chat = load("lib/admin/saju-chat.ts", {
  "server-only": {},
  "@/lib/supabase/server": {
    async createClient() {
      throw new Error("createClient");
    },
  },
  "@/lib/supabase/admin": {
    createAdminClient() {
      throw new Error("createAdminClient");
    },
  },
  "./auth": {
    async requireAdmin() {
      throw new Error("requireAdmin");
    },
  },
  "./saju-order-rules": orderRules,
});

const now = new Date("2026-12-04T04:00:00.000Z");

function pass(overrides) {
  return {
    questions_used: 1,
    questions_total: 10,
    expires_at: "2026-12-11T04:00:00.000Z",
    ...overrides,
  };
}

test("관리자가 아니면 상담권 주문, 상담권 목록과 대화방 요약을 읽지 않는다", async () => {
  const calls = [];
  const guarded = load("lib/admin/saju-chat.ts", {
    "server-only": {},
    "@/lib/supabase/server": {
      async createClient() {
        calls.push("client");
        return {
          from(table) {
            calls.push(table);
          },
        };
      },
    },
    "@/lib/supabase/admin": {
      createAdminClient() {
        calls.push("service");
      },
    },
    "./auth": {
      async requireAdmin() {
        calls.push("admin");
        return null;
      },
    },
    "./saju-order-rules": orderRules,
  });
  assert.equal(
    await guarded.getSajuChatPassList({ status: "", page: 1 }),
    null,
  );
  assert.equal(await guarded.getSajuChatThreadSummary(now), null);
  assert.equal(await guarded.getSajuChatPendingDeposits(1), null);
  assert.equal(
    await guarded.getSajuChatOrder("10000000-0000-4000-8000-000000000001"),
    null,
  );
  assert.deepEqual(calls, ["admin", "admin", "admin", "admin"]);
});

test("주문 UUID, 포트원 결제 ID, KCP 주문번호와 거래번호로 정확히 일치하는 주문을 찾는다", async () => {
  const id = "abcdef00-0000-4000-8000-000000000001";
  const paymentId = `saju-chat-${id}`;
  const kcpTno = "20260521435727";
  const kcpOrderNo = `c${id.replaceAll("-", "")}`;
  const order = {
    id,
    payment_id: paymentId,
    kcp_tno: null,
    payment_method: "portone_test",
    payment_status: "paid",
    amount: 9900,
    currency: "KRW",
    paid_at: "2026-12-08T13:00:00+09:00",
    saju_chat_passes: null,
  };
  const kcpOrder = {
    ...order,
    payment_id: kcpOrderNo,
    payment_method: "kcp_test",
    kcp_tno: kcpTno,
  };
  const dbUrl = "https://admin-chat.example.test";
  const calls = [];
  const db = createClient(dbUrl, "fixture-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      async fetch(input, init) {
        const url = new URL(input);
        assert.equal(url.origin, dbUrl);
        if (url.pathname === "/rest/v1/saju_chat_pass_uses") {
          assert.equal(init.method, "HEAD");
          assert.equal(
            url.searchParams.get("pass_id"),
            `eq.${order.saju_chat_passes.id}`,
          );
          assert.equal(url.searchParams.get("status"), "eq.consumed");
          calls.push("pass-uses");
          return new Response(null, { headers: { "content-range": "*/1" } });
        }
        assert.equal(url.pathname, "/rest/v1/saju_chat_orders");
        assert.equal(init.method, "GET");
        assert.equal(
          url.searchParams.get("select"),
          "id,payment_id,kcp_tno,payment_method,payment_status,depositor_name,deposit_due_at,amount,currency,paid_at,saju_chat_passes(id,payment_status,questions_used,questions_total)",
        );
        const filters = [...url.searchParams].filter(
          ([key]) => key !== "select",
        );
        assert.equal(filters.length, 1);
        const [[column, expression]] = filters;
        calls.push([column, expression]);
        if (
          (column === "kcp_tno" && expression === `eq.${kcpTno}`) ||
          (column === "payment_id" && expression === `eq.${kcpOrderNo}`)
        )
          return Response.json([kcpOrder]);
        const expected =
          column === "id" ? `eq.${id.toUpperCase()}` : `eq.${paymentId}`;
        return Response.json(expression === expected ? [order] : []);
      },
    },
  });
  const { getSajuChatOrder } = load("lib/admin/saju-chat.ts", {
    "server-only": {},
    "@/lib/supabase/server": {
      createClient() {
        assert.fail("주문 조회에서 회원용 클라이언트를 호출했습니다.");
      },
    },
    "@/lib/supabase/admin": {
      createAdminClient() {
        calls.push("service");
        return db;
      },
    },
    "./auth": {
      async requireAdmin() {
        calls.push("admin");
        return { userId: "admin" };
      },
    },
    "./saju-order-rules": orderRules,
  });
  assert.deepEqual(await getSajuChatOrder(` ${id.toUpperCase()} `), {
    status: "found",
    query: id.toUpperCase(),
    order: { ...order, saju_chat_passes: null },
    partialRefund: null,
  });
  order.saju_chat_passes = {
    id: "11111111-1111-4111-8111-111111111111",
    payment_status: "paid",
    questions_used: 3,
    questions_total: 10,
  };
  assert.deepEqual(await getSajuChatOrder(paymentId), {
    status: "found",
    query: paymentId,
    order,
    partialRefund: { refund: null, answered: 2, inProgress: 1, toRevoke: 7 },
  });
  for (const query of [kcpTno, kcpOrderNo]) {
    assert.deepEqual(await getSajuChatOrder(` ${query} `), {
      status: "found",
      query,
      order: kcpOrder,
      partialRefund: null,
    });
  }
  const unmatched = `saju-chat-${id.toUpperCase()}`;
  assert.deepEqual(await getSajuChatOrder(unmatched), {
    status: "not_found",
    query: unmatched,
  });
  assert.deepEqual(await getSajuChatOrder([id, paymentId]), {
    status: "invalid",
  });
  assert.deepEqual(await getSajuChatOrder(paymentId.slice(0, -1)), {
    status: "invalid",
  });
  assert.deepEqual(calls, [
    "admin",
    "service",
    ["id", `eq.${id.toUpperCase()}`],
    "admin",
    "service",
    ["payment_id", `eq.${paymentId}`],
    "pass-uses",
    "admin",
    "service",
    ["kcp_tno", `eq.${kcpTno}`],
    "admin",
    "service",
    ["payment_id", `eq.${kcpOrderNo}`],
    "admin",
    "service",
    ["payment_id", `eq.${unmatched}`],
    "admin",
    "admin",
  ]);
});

test("상담권 목록의 연결 주문 링크는 필터와 페이지를 유지한다", () => {
  const id = "abcdef00-0000-4000-8000-000000000001";
  assert.equal(
    chat.sajuChatListUrl({ status: "paid", page: 2 }, 2, id),
    `/admin/saju-chat?status=paid&page=2&order=${id}`,
  );
  const page = read("app/admin/(panel)/saju-chat/page.tsx");
  assert.match(
    page,
    /row\.orderId \? \([\s\S]*연결 주문 열기[\s\S]*연결 주문 없음/,
  );
  assert.match(page, /pass \? "발급 완료" : "미발급"/);
});

test("상담권 상태 이름표와 필터에 부분 환불 상태를 표시한다", () => {
  assert.equal(chat.sajuChatPaymentStatusLabels.pending, "결제 대기");
  assert.equal(chat.sajuChatPaymentStatusLabels.paid, "결제 완료");
  assert.equal(chat.sajuChatPaymentStatusLabels.cancelled, "취소");
  assert.equal(chat.sajuChatPaymentStatusLabels.refunded, "환불");
  assert.deepEqual(chat.sajuChatStatusFilters, [
    "paid",
    "pending",
    "cancelled",
    "refunded",
    "refund_pending",
    "partially_refunded",
  ]);
  assert.equal(chat.sajuChatPaymentStatusLabel("paid"), "결제 완료");
  assert.equal(
    chat.sajuChatPaymentStatusLabel("refund_pending"),
    "환불 처리 중",
  );
  assert.equal(
    chat.sajuChatPaymentStatusLabel("partially_refunded"),
    "부분 환불",
  );
  assert.equal(chat.sajuChatPaymentStatusLabel("other"), "알 수 없음");
});

test("남은 상태는 소진을 먼저 보고 만료 시각이 지금과 같거나 이르면 기한 지남이다", () => {
  assert.equal(chat.sajuChatAvailabilityLabels.used_up, "소진");
  assert.equal(chat.sajuChatAvailabilityLabels.expired, "기한 지남");
  assert.equal(chat.sajuChatAvailabilityLabels.usable, "사용 가능");
  assert.equal(
    chat.sajuChatAvailability(pass({ questions_used: 10 }), now),
    "used_up",
  );
  assert.equal(
    chat.sajuChatAvailability(
      pass({
        questions_used: 10,
        expires_at: "2026-12-01T00:00:00.000Z",
      }),
      now,
    ),
    "used_up",
  );
  assert.equal(
    chat.sajuChatAvailability(
      pass({ expires_at: "2026-12-04T04:00:00.000Z" }),
      now,
    ),
    "expired",
  );
  assert.equal(
    chat.sajuChatAvailability(
      pass({ expires_at: "2026-12-04T03:59:59.000Z" }),
      now,
    ),
    "expired",
  );
  assert.equal(
    chat.sajuChatAvailability(
      pass({ expires_at: "2026-12-04T04:00:00.001Z" }),
      now,
    ),
    "usable",
  );
  assert.equal(
    chat.sajuChatAvailability(pass({ expires_at: null }), now),
    "usable",
  );
});

test("user_id가 없으면 탈퇴 회원이고 있으면 이름 또는 이메일이다", () => {
  assert.equal(
    chat.sajuChatMemberLabel(null, {
      name: "회원 A",
      email: "a@example.invalid",
    }),
    "탈퇴 회원",
  );
  assert.equal(
    chat.sajuChatMemberLabel("user", {
      name: "  회원 A  ",
      email: "a@example.invalid",
    }),
    "회원 A",
  );
  assert.equal(
    chat.sajuChatMemberLabel("user", {
      name: "  ",
      email: " a@example.invalid ",
    }),
    "a@example.invalid",
  );
  assert.equal(
    chat.sajuChatMemberLabel("user", { name: null, email: null }),
    "등록된 이름이 없어요.",
  );
});

test("상담권 번호는 아이디 앞 8자이고 페이지 크기는 사주 주문과 같다", () => {
  assert.equal(
    chat.sajuChatPassNo("12345678-1111-4111-8111-111111111111"),
    "12345678",
  );
  assert.equal(chat.SAJU_CHAT_PAGE_SIZE, orderRules.SAJU_ORDER_PAGE_SIZE);
  assert.equal(chat.sajuChatRecentSince(now), "2026-11-27T04:00:00.000Z");
});

test("대화 메시지와 사주·생년월일은 조회하지 않는다", () => {
  const source = read("lib/admin/saju-chat.ts");
  const page = read("app/admin/(panel)/saju-chat/page.tsx");
  const screen = `${source}\n${page}`;
  assert.equal(screen.includes('from("saju_chat_messages")'), false);
  assert.equal(screen.includes("from('saju_chat_messages')"), false);
  assert.equal(source.includes("saju_chat_messages"), false);
  assert.equal(source.includes("birth_input"), false);
  assert.equal(source.includes("guest_key_hash"), false);
  assert.equal(source.includes("gender"), false);
  assert.match(source, /\.select\("id", \{ count: "exact", head: true \}\)/);
  assert.match(source, /from\("profiles"\)\s*\.select\("id,name"\)/);
  for (const name of ["getSajuChatPassList", "getSajuChatThreadSummary"]) {
    const body = functionBody(source, name);
    const guard = body.search(/requireAdmin\s*\(/);
    const query = body.search(/createClient\s*\(|\.from\s*\(/);
    assert.ok(guard >= 0, name);
    assert.ok(query > guard, name);
  }
  assert.match(source, /getUserById/);
  assert.equal(
    /export const (dynamic|revalidate|runtime|instant|maxDuration)/.test(page),
    false,
  );
});

test("관리자 메뉴에 AI 대화가 AI 사용량 옆에 있다", () => {
  const source = read("components/admin/menu-tabs.tsx");
  const entries = [...source.matchAll(/\["([^"]+)", "([^"]+)"\]/g)].map(
    (match) => [match[1], match[2]],
  );
  const labels = entries.map(([label]) => label);
  const usage = labels.indexOf("AI 사용량");
  const chatMenu = labels.indexOf("AI 대화");
  assert.equal(chatMenu, usage + 1);
  assert.deepEqual(entries[chatMenu], ["AI 대화", "/admin/saju-chat"]);
  assert.equal(labels.filter((label) => label === "AI 대화").length, 1);
  const page = read("app/admin/(panel)/saju-chat/page.tsx");
  assert.match(page, /getSajuCharacterNames\(\)/);
  assert.match(page, /name=\{names\[row\.characterKey\]\}/);
  const labelsSource = read("lib/admin/saju-product-rules.ts");
  assert.match(labelsSource, /mago: "마고할머니"/);
  assert.match(labelsSource, /seonnyeo: "선녀보살"/);
  assert.match(labelsSource, /todak: "토닥이\(마음천사\)"/);
  assert.equal(page.includes("환불 처리"), false);
  assert.equal(page.includes("수정"), false);
});

function refundFixture({
  admin = true,
  orderOverrides = {},
  issued = true,
  passOverrides = {},
  readError = false,
  lock = false,
  kcpEnv = "test",
  kcpCodes = [],
} = {}) {
  const id = "abcdef00-0000-4000-8000-000000000001";
  const paymentId = orderOverrides.payment_method?.startsWith("kcp_")
    ? `c${id.replaceAll("-", "")}`
    : `saju-chat-${id}`;
  const order = {
    payment_id: paymentId,
    payment_method: "portone_test",
    payment_status: "paid",
    amount: 9_900,
    currency: "KRW",
    ...orderOverrides,
  };
  const pass = issued
    ? {
        payment_id: order.payment_id,
        payment_status: order.payment_status,
        amount: order.amount,
        ...passOverrides,
      }
    : null;
  const calls = [];
  const cancellations = [];
  let writes = 0;
  const db = createClient("https://refund-db.example.test", "fixture-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      async fetch(input, init) {
        const url = new URL(input);
        if (init.method === "GET") {
          calls.push("order");
          assert.equal(url.pathname, "/rest/v1/saju_chat_orders");
          assert.equal(url.searchParams.get("id"), `eq.${id}`);
          assert.equal(
            url.searchParams.get("select"),
            "payment_id,kcp_tno,payment_method,payment_status,amount,currency,saju_chat_passes(payment_id,amount,payment_status)",
          );
          return readError
            ? Response.json({ code: "42501" }, { status: 403 })
            : Response.json([{ ...order, saju_chat_passes: pass }]);
        }

        calls.push("rpc");
        assert.equal(init.method, "POST");
        assert.equal(url.pathname, "/rest/v1/rpc/apply_saju_chat_full_refund");
        assert.deepEqual(JSON.parse(init.body), {
          p_order_id: id,
          p_payment_id: paymentId,
          p_refunded_amount: 9_900,
        });
        if (lock) {
          lock = false;
          return Response.json({ code: "55P03" }, { status: 409 });
        }
        for (const row of [order, pass]) {
          if (row?.payment_status !== "paid") continue;
          row.payment_status = "refunded";
          writes++;
        }
        return new Response(null, { status: 204 });
      },
    },
  });
  const { reflectSajuChatFullRefund } = load(
    "lib/admin/saju-chat-refund-actions.ts",
    {
      "next/cache": {
        revalidatePath(path) {
          assert.equal(path, "/admin/saju-chat");
          calls.push("refresh");
        },
      },
      "@/lib/payments/kcp": {
        async cancelKcpPayment(options) {
          calls.push("kcp");
          cancellations.push(options);
          const code = kcpCodes[cancellations.length - 1];
          return code
            ? { ok: false, code, message: "가짜 KCP 오류" }
            : { ok: true, canceledAmount: null };
        },
      },
      "@/lib/supabase/admin": {
        createAdminClient() {
          calls.push("service");
          return db;
        },
      },
      "./auth": {
        async requireAdmin() {
          calls.push("admin");
          return admin ? { userId: "admin" } : null;
        },
      },
      "./saju-order-rules": orderRules,
    },
    { env: { KCP_ENV: kcpEnv } },
  );
  return {
    calls,
    cancellations,
    order,
    pass,
    get writes() {
      return writes;
    },
    run(value = id) {
      const form = new FormData();
      form.set("orderId", value);
      form.set("payment_id", "untrusted-payment-id");
      form.set("tno", "untrusted-tno");
      form.set("amount", "1");
      return reflectSajuChatFullRefund({ success: false, message: "" }, form);
    },
  };
}

test("비관리자와 잘못된 주문 UUID는 주문을 조회하지 않는다", async () => {
  const nonAdmin = refundFixture({ admin: false });
  assert.match((await nonAdmin.run()).message, /관리자 권한/);
  assert.deepEqual(nonAdmin.calls, ["admin"]);
  assert.equal(nonAdmin.writes, 0);

  const invalid = refundFixture();
  assert.match((await invalid.run("not-a-uuid")).message, /주문 UUID/);
  assert.deepEqual(invalid.calls, ["admin"]);
  assert.equal(invalid.writes, 0);
});

test("미결제·부분 환불·금액이나 통화 불일치·조회 오류는 변경 0건이다", async (t) => {
  const blocked = [
    ["미결제", { orderOverrides: { payment_status: "pending" } }, /결제 완료/],
    ["취소", { orderOverrides: { payment_status: "cancelled" } }, /결제 완료/],
    ["주문 금액 불일치", { orderOverrides: { amount: 8_900 } }, /주문 금액/],
    ["주문 통화 불일치", { orderOverrides: { currency: "USD" } }, /통화/],
    ["주문 조회 오류", { readError: true }, /주문을 불러오지 못했습니다/],
    ["결제 완료 포트원", {}, /옛 포트원 주문은 결제사에 다시 조회하지 않고/],
  ];
  for (const [name, options, expected] of blocked) {
    await t.test(name, async () => {
      const fixture = refundFixture(options);
      const result = await fixture.run();
      assert.equal(result.success, false);
      assert.match(result.message, expected);
      assert.deepEqual(fixture.calls.slice(0, 3), [
        "admin",
        "service",
        "order",
      ]);
      assert.equal(fixture.calls.includes("rpc"), false);
      assert.equal(fixture.calls.includes("refresh"), false);
      assert.equal(fixture.writes, 0);
    });
  }
});

test("동시 요청과 이미 반영된 주문은 같은 성공 결과를 반환한다", async () => {
  const fixture = refundFixture({
    orderOverrides: {
      payment_method: "kcp_test",
      kcp_tno: "20260521435727",
    },
  });
  const [first, duplicate] = await Promise.all([fixture.run(), fixture.run()]);
  assert.equal(first.success, true);
  assert.deepEqual(duplicate, first);
  assert.equal(fixture.calls.filter((call) => call === "rpc").length, 2);
  assert.equal(fixture.order.payment_status, "refunded");
  assert.equal(fixture.pass.payment_status, "refunded");
  assert.equal(fixture.writes, 2);

  fixture.calls.length = 0;
  assert.deepEqual(await fixture.run(), first);
  assert.deepEqual(fixture.calls, ["admin", "service", "order", "refresh"]);
  assert.equal(fixture.writes, 2);
});

test("55P03은 변경 없이 재시도를 안내하고 재시도하면 반영한다", async () => {
  const fixture = refundFixture({
    lock: true,
    orderOverrides: {
      payment_method: "kcp_test",
      kcp_tno: "20260521435727",
    },
  });
  const locked = await fixture.run();
  assert.equal(locked.success, false);
  assert.match(locked.message, /잠시 후 다시 시도/);
  assert.equal(fixture.writes, 0);
  assert.equal(fixture.calls.includes("refresh"), false);

  assert.equal((await fixture.run()).success, true);
  assert.equal(fixture.writes, 2);
});

test("결제 완료·미발급 포트원 주문은 환불을 반영하지 않는다", async () => {
  const fixture = refundFixture({ issued: false });
  const result = await fixture.run();
  assert.equal(result.success, false);
  assert.match(result.message, /옛 포트원 주문은 결제사에 다시 조회하지 않고/);
  assert.deepEqual(fixture.calls, ["admin", "service", "order"]);
  assert.equal(fixture.order.payment_status, "paid");
  assert.equal(fixture.pass, null);
  assert.equal(fixture.writes, 0);
});

const kcpTno = "20260521435727";
const kcpPaidOrder = { payment_method: "kcp_test", kcp_tno: kcpTno };

test("KCP 테스트·실결제는 저장된 거래의 전액 취소가 성공한 뒤에만 반영한다", async () => {
  for (const kcpEnv of ["test", "live"]) {
    const fixture = refundFixture({
      kcpEnv,
      orderOverrides: { ...kcpPaidOrder, payment_method: `kcp_${kcpEnv}` },
    });
    assert.equal((await fixture.run()).success, true);
    assert.deepEqual(fixture.calls, [
      "admin",
      "service",
      "order",
      "kcp",
      "rpc",
      "refresh",
    ]);
    assert.deepEqual(fixture.cancellations, [
      { tno: kcpTno, reason: "AI 사주 상담권 전액 환불" },
    ]);
    assert.equal(fixture.order.payment_status, "refunded");
    assert.equal(fixture.pass.payment_status, "refunded");

    fixture.calls.length = 0;
    assert.equal((await fixture.run()).success, true);
    assert.deepEqual(fixture.calls, ["admin", "service", "order", "refresh"]);
    assert.equal(fixture.cancellations.length, 1);
  }
});

test("KCP 전액 취소 실패는 주문과 상담권을 바꾸지 않는다", async () => {
  for (const code of ["network", "8132", "8099", "8311"]) {
    const fixture = refundFixture({
      orderOverrides: kcpPaidOrder,
      kcpCodes: [code],
    });
    const result = await fixture.run();
    assert.equal(result.success, false);
    assert.match(result.message, /KCP 전액 취소/);
    assert.deepEqual(fixture.calls, ["admin", "service", "order", "kcp"]);
    assert.equal(fixture.writes, 0);
    assert.equal(fixture.order.payment_status, "paid");
    assert.equal(fixture.pass.payment_status, "paid");
  }
});

test("KCP 취소 뒤 DB 반영이 실패해도 이미 취소됨 응답(8133)으로 다시 반영한다", async () => {
  const fixture = refundFixture({
    orderOverrides: kcpPaidOrder,
    kcpCodes: [null, "8133"],
    lock: true,
  });
  assert.equal((await fixture.run()).success, false);
  assert.equal(fixture.writes, 0);
  assert.equal((await fixture.run()).success, true);
  assert.equal(fixture.writes, 2);
  assert.equal(fixture.cancellations.length, 2);
  assert.equal(fixture.calls.includes("portone"), false);
});

test("권한·결제 환경·거래번호·상담권 상태가 맞지 않으면 KCP를 호출하지 않는다", async () => {
  const denied = refundFixture({ admin: false, orderOverrides: kcpPaidOrder });
  assert.match((await denied.run()).message, /관리자 권한/);
  assert.deepEqual(denied.calls, ["admin"]);

  for (const [options, message] of [
    [{ kcpEnv: "live" }, /결제 환경/],
    [{ orderOverrides: { kcp_tno: null } }, /거래번호/],
    [{ passOverrides: { payment_status: "refund_pending" } }, /부분 환불/],
    [{ passOverrides: { payment_status: "partially_refunded" } }, /부분 환불/],
    [{ passOverrides: { amount: 1 } }, /상담권 결제/],
  ]) {
    const fixture = refundFixture({
      ...options,
      orderOverrides: { ...kcpPaidOrder, ...options.orderOverrides },
    });
    const result = await fixture.run();
    assert.equal(result.success, false);
    assert.match(result.message, message);
    assert.deepEqual(fixture.calls, ["admin", "service", "order"]);
    assert.equal(fixture.writes, 0);
  }
});

function partialRefundFixture({
  admin = true,
  inProgress = 0,
  paymentMethod = "portone_test",
  kcpEnv = paymentMethod === "kcp_live" ? "live" : "test",
  refundOverrides,
  orderOverrides,
  beforeKcpResponse,
} = {}) {
  const id = "abcdef00-0000-4000-8000-000000000001";
  const adminId = "11111111-0000-4000-8000-000000000001";
  const isKcp = orderRules.isSajuKcpPaymentMethod(paymentMethod);
  const paymentId = isKcp ? `c${id.replaceAll("-", "")}` : `saju-chat-${id}`;
  const tno = "20250521435727";
  const order = {
    id,
    payment_id: paymentId,
    payment_method: paymentMethod,
    amount: 9_900,
    currency: "KRW",
    payment_status: "paid",
    kcp_tno: isKcp ? tno : null,
    ...orderOverrides,
  };
  const pass = {
    id: "22222222-0000-4000-8000-000000000001",
    payment_id: paymentId,
    amount: 9_900,
    payment_status: refundOverrides?.applied_at
      ? "partially_refunded"
      : refundOverrides
        ? "refund_pending"
        : "paid",
    questions_used: 3 + inProgress,
    questions_total: 10,
  };
  const cancellation = {
    id: "cancel-partial",
    status: "SUCCEEDED",
    totalAmount: 6_930,
    requestedAt: now.toISOString(),
  };
  const payment = {
    id: paymentId,
    status: "PARTIAL_CANCELLED",
    amount: { total: 9_900, cancelled: 6_930 },
    currency: "KRW",
    cancellations: [cancellation],
  };
  const kcpReceipt = {
    ok: true,
    tno,
    cancelSeq: "24071031943029",
    canceledAt: "20261218093100",
    canceledAmount: 6_930,
    remainingAmount: 2_970,
  };
  let kcpResult = kcpReceipt;
  const calls = [];
  let refund = refundOverrides
    ? {
        id: "33333333-0000-4000-8000-000000000001",
        order_id: id,
        expected_amount: 6_930,
        voided_at: null,
        applied_at: null,
        applied_by: null,
        ...refundOverrides,
      }
    : null;
  let partialAmountUnavailable = false;
  let rpcError;
  const db = createClient(
    "https://partial-refund.example.test",
    "fixture-key",
    {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        async fetch(input, init) {
          const { pathname, searchParams } = new URL(input);
          const name = pathname.split("/").at(-1);
          if (init.method === "PATCH") {
            assert.equal(name, "saju_chat_partial_refunds");
            assert.equal(searchParams.get("id"), `eq.${refund.id}`);
            assert.equal(searchParams.get("applied_at"), "is.null");
            const args = JSON.parse(init.body);
            if (args.applied_by !== null) {
              calls.push("claim");
              assert.deepEqual(args, { applied_by: adminId });
              assert.equal(searchParams.get("refund_kind"), "eq.partial");
              assert.equal(searchParams.get("voided_at"), "is.null");
              assert.equal(searchParams.get("applied_by"), "is.null");
              if (refund.applied_by || refund.applied_at || refund.voided_at)
                return Response.json([]);
              refund.applied_by = adminId;
              return Response.json([{ id: refund.id }]);
            }
            calls.push("release");
            assert.deepEqual(args, { applied_by: null });
            assert.equal(searchParams.get("applied_by"), `eq.${adminId}`);
            assert.equal(refund.applied_by, adminId);
            refund.applied_by = null;
            return new Response(null, { status: 204 });
          }
          calls.push(name);
          if (init.method === "HEAD") {
            assert.equal(name, "saju_chat_pass_uses");
            assert.equal(searchParams.get("pass_id"), `eq.${pass.id}`);
            assert.equal(searchParams.get("status"), "eq.consumed");
            return new Response(null, {
              headers: { "content-range": `*/${inProgress}` },
            });
          }
          if (init.method === "GET") {
            if (name === "saju_chat_orders") {
              assert.equal(searchParams.get("id"), `eq.${id}`);
              return Response.json([{ ...order, saju_chat_passes: pass }]);
            }
            assert.equal(name, "saju_chat_partial_refunds");
            const voidLookup = searchParams.get("select")?.includes("!inner");
            if (!voidLookup)
              assert.equal(searchParams.get("voided_at"), "is.null");
            const filter =
              searchParams.get("id") ?? searchParams.get("order_id");
            return Response.json(
              refund &&
                !refund.voided_at &&
                (filter === `eq.${refund.id}` || filter === `eq.${id}`)
                ? [
                    {
                      ...refund,
                      saju_chat_orders: {
                        payment_method: order.payment_method,
                      },
                    },
                  ]
                : [],
            );
          }

          const args = JSON.parse(init.body);
          const error = (message) =>
            Response.json({ message, code: "P0001" }, { status: 400 });
          if (rpcError) return error(rpcError);
          if (name === "prepare_saju_chat_partial_refund") {
            assert.equal(args.p_order_id, id);
            assert.equal(args.p_admin_id, adminId);
            assert.equal(args.p_received_at, "2025-12-01T04:01:00.000Z");
            assert.equal(args.p_eligibility_basis, "접수 내역 확인");
            assert.match(args.p_refund_id, /^[\da-f-]{36}$/);
            refund ??= {
              id: args.p_refund_id,
              order_id: id,
              received_at: args.p_received_at,
              eligibility_basis: args.p_eligibility_basis,
              applied_at: null,
              applied_by: null,
              voided_at: null,
            };
            assert.equal(args.p_refund_id, refund.id);
            if (partialAmountUnavailable) {
              refund.voided_at = now.toISOString();
              pass.payment_status = "paid";
              return Response.json([refund]);
            }
            refund.questions_to_revoke = inProgress ? null : 7;
            refund.expected_amount = inProgress ? null : 6_930;
            pass.payment_status = "refund_pending";
            return Response.json([refund]);
          }
          assert.equal(args.p_refund_id, refund.id);
          if (refund.applied_at || refund.voided_at)
            return error("PARTIAL_REFUND_INVALID_STATE");
          if (name === "void_saju_chat_partial_refund") {
            assert.deepEqual(args, { p_refund_id: refund.id });
            refund.voided_at = now.toISOString();
            pass.payment_status = "paid";
            return new Response(null, { status: 204 });
          }
          assert.equal(name, "apply_saju_chat_partial_refund");
          if (isKcp) assert.equal(refund.applied_by, adminId);
          assert.deepEqual(args, {
            p_refund_id: refund.id,
            p_payment_id: paymentId,
            p_cancellation_id: isKcp ? kcpReceipt.cancelSeq : cancellation.id,
            p_cancelled_amount: 6_930,
            p_cancelled_total: 6_930,
          });
          refund.portone_cancellation_id = args.p_cancellation_id;
          refund.applied_at = now.toISOString();
          pass.payment_status = "partially_refunded";
          return new Response(null, { status: 204 });
        },
      },
    },
  );
  const adapters = {
    "./auth": {
      async requireAdmin() {
        calls.push("admin");
        return admin ? { userId: adminId } : null;
      },
    },
    "./saju-order-rules": orderRules,
    "@/lib/supabase/admin": {
      createAdminClient() {
        calls.push("service");
        return db;
      },
    },
  };
  const { getSajuChatOrder } = load("lib/admin/saju-chat.ts", {
    ...adapters,
    "server-only": {},
    "@/lib/supabase/server": {},
  });
  function loadActions() {
    return load(
      "lib/admin/saju-chat-partial-refund-actions.ts",
      {
        ...adapters,
        "./saju-chat-refund-input": refundInput,
        "next/cache": {
          revalidatePath(path) {
            assert.equal(path, "/admin/saju-chat");
            calls.push("refresh");
          },
        },
        "@/lib/payments/kcp": {
          async cancelKcpPayment(options) {
            calls.push("kcp");
            assert.deepEqual(options, {
              tno,
              reason: "AI 사주 상담권 부분 환불",
              partial: { amount: 6_930, remainingAmount: 9_900 },
            });
            assert.equal(refund.applied_by, adminId);
            await beforeKcpResponse?.();
            return kcpResult;
          },
        },
      },
      { env: { KCP_ENV: kcpEnv } },
    );
  }
  const actions = loadActions();
  function run(action, fields, instance = actions) {
    const data = new FormData();
    for (const [key, value] of Object.entries(fields)) data.set(key, value);
    return instance[action]({ success: false, message: "" }, data);
  }

  return {
    order,
    pass,
    payment,
    cancellation,
    kcpReceipt,
    calls,
    refund: () => refund,
    details: () => getSajuChatOrder(id),
    finishQuestion() {
      inProgress = 0;
      pass.questions_used = 3;
    },
    respondKcp(result) {
      kcpResult = result;
    },
    rejectRpc(message) {
      rpcError = message;
    },
    finishWithoutPartialAmount() {
      inProgress = 0;
      partialAmountUnavailable = true;
    },
    prepare(overrides) {
      return run("prepareSajuChatPartialRefund", {
        orderId: id,
        receivedAt: "2025-12-01T13:01",
        eligibilityBasis: " 접수 내역 확인 ",
        ...overrides,
      });
    },
    apply: (anotherInstance = false) =>
      run(
        "applySajuChatPartialRefund",
        { refundId: refund?.id ?? id, amount: "1" },
        anotherInstance ? loadActions() : actions,
      ),
    void: () =>
      run("voidSajuChatPartialRefund", { refundId: refund?.id ?? id }),
  };
}

test("부분 환불 준비 후 진행 중 질문이 끝나야 금액을 확정하고 포트원 주문은 반영하지 않는다", async () => {
  const fixture = partialRefundFixture({ inProgress: 1 });
  assert.equal((await fixture.prepare()).success, true);
  const pending = (await fixture.details()).partialRefund;
  assert.deepEqual(
    [pending.answered, pending.inProgress, pending.toRevoke],
    [3, 1, 6],
  );
  assert.equal(pending.refund.expected_amount, null);
  assert.match((await fixture.apply()).message, /먼저 확정/);
  assert.equal(fixture.calls.includes("portone"), false);

  fixture.finishQuestion();
  const refundId = fixture.refund().id;
  assert.equal(
    (await fixture.prepare({ refundId, receivedAt: "", eligibilityBasis: "" }))
      .success,
    true,
  );
  const ready = (await fixture.details()).partialRefund;
  assert.equal(ready.refund.id, refundId);
  assert.equal(ready.refund.expected_amount, 6_930);
  assert.deepEqual(
    [ready.answered, ready.inProgress, ready.toRevoke],
    [3, 0, 7],
  );

  const applied = await fixture.apply();
  assert.equal(applied.success, false);
  assert.match(applied.message, /옛 포트원 주문은 결제사에 다시 조회하지 않고/);
  assert.equal(fixture.calls.includes("portone"), false);
  assert.equal(fixture.calls.includes("kcp"), false);
  assert.equal(fixture.refund().applied_at, null);
  assert.equal(fixture.pass.payment_status, "refund_pending");
});

test("준비된 포트원 부분 환불은 결제사 조회 없이 반영하지 않는다", async () => {
  const fixture = partialRefundFixture();
  assert.equal((await fixture.prepare()).success, true);
  fixture.calls.length = 0;
  const state = await fixture.apply();
  assert.equal(state.success, false);
  assert.match(state.message, /옛 포트원 주문은 결제사에 다시 조회하지 않고/);
  assert.deepEqual(fixture.calls, [
    "admin",
    "service",
    "saju_chat_partial_refunds",
    "saju_chat_orders",
  ]);
  assert.equal(fixture.refund().applied_at, null);
});

test("부분 환불 준비를 취소할 수 있고 취소한 건에는 반영할 수 없다", async () => {
  const fixture = partialRefundFixture();
  assert.equal((await fixture.prepare()).success, true);
  assert.equal((await fixture.void()).success, true);
  assert.equal(fixture.order.payment_status, "paid");
  assert.equal(fixture.pass.payment_status, "paid");
  assert.ok(fixture.refund().voided_at);
  assert.match((await fixture.apply()).message, /상태가 바뀌었습니다/);
  assert.equal(fixture.calls.includes("portone"), false);
});

test("KCP 상점 주문번호와 확정 금액으로 부분 취소하고 고유번호를 반영한다", async () => {
  for (const paymentMethod of ["kcp_test", "kcp_live"]) {
    const fixture = partialRefundFixture({ paymentMethod });
    assert.equal((await fixture.prepare()).success, true);
    fixture.calls.length = 0;
    assert.equal((await fixture.apply()).success, true);
    assert.deepEqual(fixture.calls, [
      "admin",
      "service",
      "saju_chat_partial_refunds",
      "saju_chat_orders",
      "claim",
      "kcp",
      "apply_saju_chat_partial_refund",
      "refresh",
    ]);
    assert.equal(
      fixture.refund().portone_cancellation_id,
      fixture.kcpReceipt.cancelSeq,
    );
    assert.equal(fixture.pass.payment_status, "partially_refunded");
  }
});

test("별도 서버의 중복 KCP 요청이나 준비 취소가 진행 중인 부분 취소를 건드리지 않는다", async () => {
  const started = Promise.withResolvers();
  const resume = Promise.withResolvers();
  const fixture = partialRefundFixture({
    paymentMethod: "kcp_test",
    refundOverrides: {},
    beforeKcpResponse() {
      started.resolve();
      return resume.promise;
    },
  });
  const first = fixture.apply();
  await Promise.race([
    started.promise,
    first.then((result) => assert.fail(result.message)),
  ]);
  try {
    assert.match((await fixture.apply(true)).message, /처리 중/);
    assert.match((await fixture.void()).message, /처리 중/);
  } finally {
    resume.resolve();
  }
  assert.equal((await first).success, true);
  assert.equal((await fixture.apply(true)).success, true);
  assert.equal(fixture.calls.filter((call) => call === "kcp").length, 1);
  assert.equal(fixture.calls.includes("void_saju_chat_partial_refund"), false);
});

test("KCP가 취소를 거절하면 선점을 해제하고 환불 또는 상담권을 바꾸지 않는다", async () => {
  const fixture = partialRefundFixture({
    paymentMethod: "kcp_test",
    refundOverrides: {},
  });
  const before = { ...fixture.refund() };
  fixture.respondKcp({ ok: false, code: "8099" });
  assert.match((await fixture.apply()).message, /거절/);
  assert.deepEqual(fixture.refund(), before);
  assert.equal(fixture.pass.payment_status, "refund_pending");
  assert.equal(fixture.calls.includes("apply_saju_chat_partial_refund"), false);
  assert.equal((await fixture.void()).success, true);
});

test("KCP 결과 불명·영수증 불일치·DB 반영 실패 시 재취소하지 않는다", async (t) => {
  for (const [name, alter] of [
    ["통신 오류", (f) => f.respondKcp({ ok: false, code: "network" })],
    [
      "고유번호 누락",
      (f) => f.respondKcp({ ...f.kcpReceipt, cancelSeq: undefined }),
    ],
    ["거래번호 불일치", (f) => f.respondKcp({ ...f.kcpReceipt, tno: "9" })],
    [
      "취소 금액 불일치",
      (f) => f.respondKcp({ ...f.kcpReceipt, canceledAmount: 1 }),
    ],
    [
      "잔액 불일치",
      (f) => f.respondKcp({ ...f.kcpReceipt, remainingAmount: 7 }),
    ],
    ["DB 반영 실패", (f) => f.rejectRpc("PARTIAL_REFUND_INVALID_STATE")],
  ]) {
    await t.test(name, async () => {
      const fixture = partialRefundFixture({
        paymentMethod: "kcp_test",
        refundOverrides: {},
      });
      alter(fixture);
      assert.match((await fixture.apply()).message, /다시 취소하지 말고/);
      assert.match((await fixture.apply(true)).message, /다시 취소하지 말고/);
      assert.equal(fixture.refund().applied_at, null);
      assert.equal(fixture.refund().portone_cancellation_id, undefined);
      assert.equal(fixture.calls.filter((call) => call === "kcp").length, 1);
      assert.equal(
        fixture.calls.includes("apply_saju_chat_partial_refund"),
        name === "DB 반영 실패",
      );
    });
  }
});

test("KCP 주문 환경·거래번호·결제 상태 또는 확정 금액이 맞지 않으면 취소를 요청하지 않는다", async () => {
  for (const options of [
    { kcpEnv: "live" },
    { orderOverrides: { kcp_tno: null } },
    { orderOverrides: { payment_status: "refunded" } },
    { refundOverrides: { expected_amount: null } },
    { refundOverrides: { expected_amount: 9_900 } },
  ]) {
    const fixture = partialRefundFixture({
      paymentMethod: "kcp_test",
      refundOverrides: {},
      ...options,
    });
    assert.equal((await fixture.apply()).success, false);
    assert.equal(fixture.calls.includes("claim"), false);
    assert.equal(fixture.calls.includes("kcp"), false);
  }
});

test("이미 반영된 KCP 부분 환불은 결제사나 반영 함수를 다시 호출하지 않는다", async () => {
  const fixture = partialRefundFixture({
    paymentMethod: "kcp_live",
    refundOverrides: {
      applied_at: now.toISOString(),
      portone_cancellation_id: "24071031943029",
    },
  });
  assert.equal((await fixture.apply()).success, true);
  assert.deepEqual(fixture.calls, [
    "admin",
    "service",
    "saju_chat_partial_refunds",
    "refresh",
  ]);
});

test("진행 중 질문이 끝난 뒤 부분 환불 대상이 사라지면 준비 해제를 알린다", async () => {
  const fixture = partialRefundFixture({ inProgress: 1 });
  assert.equal((await fixture.prepare()).success, true);
  fixture.finishWithoutPartialAmount();
  const response = await fixture.prepare({ refundId: fixture.refund().id });
  assert.equal(response.success, false);
  assert.match(response.message, /답변 완료 질문과 남은 질문이 모두/);
  assert.equal(fixture.pass.payment_status, "paid");
  assert.equal(fixture.calls.at(-1), "refresh");
});

test("관리자 권한과 접수 정보 검증을 통과해야 부분 환불을 진행한다", async () => {
  const denied = partialRefundFixture({ admin: false });
  for (const action of [denied.prepare, denied.apply, denied.void]) {
    assert.match((await action()).message, /관리자 권한/);
  }
  assert.deepEqual(denied.calls, ["admin", "admin", "admin"]);
  const fixture = partialRefundFixture();
  assert.match(
    (await fixture.prepare({ receivedAt: "2025-02-30T13:01" })).message,
    /접수 시각/,
  );
  assert.match(
    (await fixture.prepare({ receivedAt: "2099-12-01T13:01" })).message,
    /접수 시각/,
  );
  assert.match(
    (await fixture.prepare({ eligibilityBasis: "  " })).message,
    /판단한 근거/,
  );
  assert.equal(
    fixture.calls.includes("prepare_saju_chat_partial_refund"),
    false,
  );
});

test("부분 환불 DB 오류는 관리자 화면에 한국어로 안내한다", async () => {
  const fixture = partialRefundFixture();
  fixture.rejectRpc("PARTIAL_REFUND_NOT_ELIGIBLE");
  assert.match((await fixture.prepare()).message, /부분 환불 대상/);
  fixture.rejectRpc("PARTIAL_REFUND_PAYMENT_MISMATCH");
  assert.match((await fixture.prepare()).message, /포트원 결과와 다릅니다/);
  fixture.rejectRpc(undefined);
  await fixture.prepare();
  assert.match(
    (await fixture.apply()).message,
    /옛 포트원 주문은 결제사에 다시 조회하지 않고/,
  );
  assert.equal(fixture.refund().applied_at, null);
});

test("상담권 주문 조회 화면은 KCP 거래번호와 환불 폼을 보여 준다", () => {
  const page = read("app/admin/(panel)/saju-chat/page.tsx");
  assert.match(page, /주문 UUID, 상점 주문번호 또는 KCP 거래번호/);
  assert.equal(page.includes("주문 UUID 또는 포트원 결제 ID"), false);
  assert.match(page, /label="KCP 거래번호"/);
  assert.match(
    page,
    /const cardPaymentMethod =\s*order && isSajuKcpPaymentMethod\(order\.payment_method\)\s*\? order\.payment_method\s*:\s*null/,
  );
  assert.equal(page.match(/paymentMethod=\{cardPaymentMethod\}/g)?.length, 2);
  assert.match(page, /method === "bank_transfer"\) return "무통장입금"/);
  assert.match(page, /return sajuPaymentMethodLabels\[method\]/);
  assert.match(page, /label="포트원 결제 ID"/);
  assert.match(page, /포트원 테스트 결제 · 실제 청구 없음 · 환불할 금액 없음/);
  assert.equal(
    page.includes('order.payment_method === "portone_test" ||'),
    false,
  );
});

test("주문이나 상담권이 부분 환불 상태이면 기존 전액 환불 폼을 숨긴다", () => {
  const page = read("app/admin/(panel)/saju-chat/page.tsx");
  assert.match(
    page,
    /canReflectSajuChatFullRefund\(order\) && \(\s*<SajuChatRefundForm/,
  );
  for (const status of ["refund_pending", "partially_refunded"]) {
    assert.equal(
      chat.canReflectSajuChatFullRefund({
        payment_method: "portone_test",
        payment_status: status,
        saju_chat_passes: null,
      }),
      false,
    );
    assert.equal(
      chat.canReflectSajuChatFullRefund({
        payment_method: "portone_test",
        payment_status: "paid",
        saju_chat_passes: { payment_status: status },
      }),
      false,
    );
    assert.equal(
      chat.sajuChatAvailability(pass({ payment_status: status }), now),
      "unavailable",
    );
  }
  for (const payment_method of ["kcp_test", "kcp_live"]) {
    for (const payment_status of ["paid", "pending", "refunded"]) {
      assert.equal(
        chat.canReflectSajuChatFullRefund({
          payment_method,
          payment_status,
          saju_chat_passes: null,
        }),
        payment_status === "paid",
      );
    }
  }
  assert.equal(
    chat.canReflectSajuChatFullRefund({
      payment_method: "portone_test",
      payment_status: "paid",
      saju_chat_passes: null,
    }),
    false,
  );
  for (const payment_method of ["portone_live", "bank_transfer"]) {
    assert.equal(
      chat.canReflectSajuChatFullRefund({
        payment_method,
        payment_status: "paid",
        saju_chat_passes: null,
      }),
      false,
    );
  }
});

test("KCP 환불 폼에는 포트원 콘솔 안내가 나오지 않는다", () => {
  const { jsx } = jsxRuntime;
  const orderId = "abcdef00-0000-4000-8000-000000000001";
  const facts = [["결제 금액", "9,900원"]];
  const adapters = {
    "react/jsx-runtime": jsxRuntime,
    "@/lib/admin/saju-order-rules": orderRules,
    "./review-form": {
      ReviewForm: ({ children }) => jsx("div", { children }),
      RefundReceiptFields: () => null,
    },
  };
  const { SajuChatRefundForm } = load(
    "app/admin/(panel)/saju-chat/refund-form.tsx",
    {
      ...adapters,
      "@/lib/admin/saju-chat-refund-actions": {},
    },
  );
  const { SajuChatPartialRefundForm } = load(
    "app/admin/(panel)/saju-chat/partial-refund-form.tsx",
    {
      ...adapters,
      "@/lib/admin/reservation-rules": { formatTime: (value) => value },
      "@/lib/admin/saju-chat-partial-refund-actions": {},
      "@/lib/products/rules": { formatWon: (amount) => `${amount}원` },
    },
  );
  const render = (component, props) =>
    renderToStaticMarkup(jsx(component, { orderId, facts, ...props }));
  assert.match(render(SajuChatRefundForm), /포트원에서 전액 취소가 끝난/);
  const kcpFull = render(SajuChatRefundForm, { paymentMethod: "kcp_test" });
  assert.match(kcpFull, /KCP에서 결제를 전액 취소한 뒤/);
  assert.doesNotMatch(kcpFull, /포트원/);
  assert.equal(render(SajuChatRefundForm, { facts: [] }), "");

  const details = {
    refund: { id: orderId, expected_amount: 6_930 },
    answered: 3,
    inProgress: 0,
    toRevoke: 7,
  };
  assert.match(render(SajuChatPartialRefundForm, { details }), /포트원 콘솔/);
  const kcpPartial = render(SajuChatPartialRefundForm, {
    details,
    paymentMethod: "kcp_live",
  });
  assert.match(kcpPartial, /KCP에서 6930원을 부분 취소하고 취소 번호를 기록/);
  assert.match(kcpPartial, /name="refundId"/);
  assert.doesNotMatch(kcpPartial, /포트원/);
  const applied = render(SajuChatPartialRefundForm, {
    paymentMethod: "kcp_live",
    details: {
      ...details,
      refund: {
        ...details.refund,
        applied_at: now.toISOString(),
        portone_cancellation_id: "24071031943029",
      },
    },
  });
  assert.match(applied, /KCP 부분 취소 번호[\s\S]*24071031943029/);
  assert.doesNotMatch(applied, /포트원/);
});

function bankActionFixture({
  admin = true,
  paid = false,
  cancelled = false,
} = {}) {
  const orderId = "abcdef00-0000-4000-8000-000000000001";
  const adminId = "11111111-0000-4000-8000-000000000001";
  const refundId = "22222222-0000-4000-8000-000000000001";
  const passId = "33333333-0000-4000-8000-000000000001";
  const calls = [];
  let pass = paid ? { id: passId } : null;
  let refund = null;
  let inProgress = true;
  const rpcError = (message) => Response.json({ message }, { status: 400 });
  const db = createClient("https://bank-actions.example.test", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      async fetch(input, init) {
        const url = new URL(input);
        const name = url.pathname.split("/").at(-1);
        if (name === "saju_chat_orders")
          return Response.json([{ payment_method: "bank_transfer" }]);
        if (name === "saju_chat_partial_refunds")
          return Response.json(refund ? [refund] : []);
        const args = JSON.parse(init.body);
        calls.push([name, args]);
        assert.equal(args.p_admin_id, adminId);
        assert.equal(
          args.p_order_id ?? args.p_refund_id,
          args.p_order_id ? orderId : refundId,
        );
        if (name === "confirm_saju_chat_order_deposit") {
          if (cancelled) return rpcError("SAJU_CHAT_ORDER_NOT_PENDING");
          pass ??= { id: passId };
          return Response.json([pass]);
        }
        if (name.startsWith("prepare_")) {
          const kind = name.includes("_full_") ? "full" : "partial";
          assert.equal(args.p_refund_id, refundId);
          assert.equal(args.p_received_at, "2025-12-01T04:01:00.000Z");
          assert.equal(args.p_eligibility_basis, "가상 주문 확인");
          refund ??= {
            id: refundId,
            refund_kind: kind,
            received_at: args.p_received_at,
            eligibility_basis: args.p_eligibility_basis,
          };
          refund.expected_amount = inProgress
            ? null
            : kind === "full"
              ? 9900
              : 6930;
          return Response.json([refund]);
        }
        assert.equal(name, `apply_saju_chat_bank_${refund.refund_kind}_refund`);
        if (refund.expected_amount === null)
          return rpcError("BANK_REFUND_INVALID_STATE");
        if (
          args.p_refunded_amount !== refund.expected_amount ||
          (refund.applied_at &&
            args.p_bank_refund_reference !== refund.bank_refund_reference)
        ) {
          return rpcError("BANK_REFUND_PAYMENT_MISMATCH");
        }
        if (!refund.applied_at) {
          refund.applied_at = now.toISOString();
          refund.bank_refund_reference = args.p_bank_refund_reference;
          refund.applied_by = args.p_admin_id;
        }
        return Response.json([refund]);
      },
    },
  });
  const actions = load("lib/admin/saju-chat-bank-actions.ts", {
    "./auth": {
      async requireAdmin() {
        calls.push("admin");
        return admin ? { userId: adminId } : null;
      },
    },
    "./saju-order-rules": orderRules,
    "./saju-chat-refund-input": refundInput,
    "@/lib/supabase/admin": { createAdminClient: () => db },
    "next/cache": {
      revalidatePath: (path) => assert.equal(path, "/admin/saju-chat"),
    },
    "next/navigation": {
      redirect: (path) => {
        assert.equal(path, `/admin/saju-chat?order=${orderId}`);
        throw new Error("redirect fixture");
      },
    },
  });
  function run(action, fields = {}) {
    const data = new FormData();
    for (const [key, value] of Object.entries({ orderId, refundId, ...fields }))
      data.set(key, value);
    // 폼에 관리자 ID가 있어도 세션에서 확인한 ID만 사용한다.
    data.set("adminId", orderId);
    return actions[action]({ success: false, message: "" }, data);
  }
  return {
    calls,
    pass: () => pass,
    refund: () => refund,
    finishQuestion: () => {
      inProgress = false;
    },
    deposit: () => run("confirmSajuChatDeposit"),
    prepare: (kind, retry = false) =>
      run("prepareSajuChatBankRefund", {
        refundKind: kind,
        ...(retry
          ? {}
          : {
              receivedAt: "2025-12-01T13:01",
              eligibilityBasis: " 가상 주문 확인 ",
            }),
      }),
    apply: (kind, amount, evidence) =>
      run("applySajuChatBankRefund", {
        refundKind: kind,
        bankAmount: amount,
        bankReference: evidence,
      }),
  };
}

test("비관리자는 입금 확인, 무통장 환불 접수와 송금 기록을 할 수 없다", async () => {
  const fixture = bankActionFixture({ admin: false });
  for (const result of [
    await fixture.deposit(),
    await fixture.prepare("full"),
    await fixture.apply("full", "9900", "모형거래"),
  ]) {
    assert.match(result.message, /관리자 권한/);
  }
  assert.deepEqual(fixture.calls, ["admin", "admin", "admin"]);
});

test("입금 확인을 다시 눌러도 같은 상담권이 보이고 취소 주문은 거절된다", async () => {
  const fixture = bankActionFixture();
  await assert.rejects(fixture.deposit(), /redirect fixture/);
  const first = fixture.pass();
  assert.ok(first.id);
  await assert.rejects(fixture.deposit(), /redirect fixture/);
  assert.equal(fixture.pass(), first);
  const cancelled = bankActionFixture({ cancelled: true });
  assert.match((await cancelled.deposit()).message, /취소/);
  assert.equal(cancelled.pass(), null);
});

for (const [kind, amount] of [
  ["full", 9900],
  ["partial", 6930],
]) {
  test(`무통장 ${kind} 환불은 금액 확정 뒤 같은 증빙만 재요청할 수 있다`, async () => {
    const fixture = bankActionFixture({ paid: true });
    assert.equal((await fixture.prepare(kind)).success, true);
    assert.equal(fixture.refund().expected_amount, null);
    assert.equal(
      (await fixture.apply(kind, amount, "가상거래-1")).success,
      false,
    );
    fixture.finishQuestion();
    assert.equal((await fixture.prepare(kind, true)).success, true);
    assert.equal(fixture.refund().expected_amount, amount);
    assert.equal(
      (await fixture.apply(kind, amount - 1, "가상거래-1")).success,
      false,
    );
    assert.equal(fixture.refund().applied_at, undefined);
    assert.equal(
      (await fixture.apply(kind, amount, " 가상거래-1 ")).success,
      true,
    );
    const record = { ...fixture.refund() };
    assert.equal(
      (await fixture.apply(kind, amount, "가상거래-1")).success,
      true,
    );
    assert.match(
      (await fixture.apply(kind, amount, "가상거래-2")).message,
      /송금 증빙/,
    );
    assert.deepEqual(fixture.refund(), record);
  });
}

function passListQuery(result) {
  const api = {
    select() {
      return api;
    },
    eq() {
      return api;
    },
    in() {
      return api;
    },
    order() {
      return api;
    },
    range() {
      return api;
    },
    returns() {
      return api;
    },
    then(resolve, reject) {
      return Promise.resolve(result).then(resolve, reject);
    },
  };
  return api;
}

function loadPassList({
  admin = { userId: "admin" },
  passes = [],
  count = passes.length,
  passError = null,
  orders = [],
  orderError = null,
} = {}) {
  const calls = [];
  const loaded = load("lib/admin/saju-chat.ts", {
    "server-only": {},
    "@/lib/supabase/server": {
      async createClient() {
        calls.push("client");
        return {
          from(table) {
            calls.push(["session", table]);
            if (table === "saju_chat_passes")
              return passListQuery({
                data: passError ? null : passes,
                error: passError,
                count: passError ? null : count,
              });
            if (table === "profiles")
              return passListQuery({
                data: passes.flatMap((row) =>
                  row.user_id ? [{ id: row.user_id, name: "가상회원" }] : [],
                ),
                error: null,
              });
            assert.fail(`회원용 조회 ${table}`);
          },
        };
      },
    },
    "@/lib/supabase/admin": {
      createAdminClient() {
        calls.push("service");
        return {
          from(table) {
            calls.push(["service", table]);
            assert.equal(table, "saju_chat_orders");
            return {
              select(columns) {
                calls.push(["select", columns]);
                return this;
              },
              in(column, ids) {
                calls.push(["in", column, ids]);
                return passListQuery({
                  data: orderError ? null : orders,
                  error: orderError,
                });
              },
            };
          },
          auth: {
            admin: {
              async getUserById() {
                assert.fail("이름이 있으면 이메일을 읽지 않는다");
              },
            },
          },
        };
      },
    },
    "./auth": {
      async requireAdmin() {
        calls.push("admin");
        return admin;
      },
    },
    "./saju-order-rules": orderRules,
  });
  return { loaded, calls };
}

const passFixture = {
  id: "aaaaaaaa-0000-4000-8000-000000000001",
  order_id: "bbbbbbbb-0000-4000-8000-000000000001",
  user_id: "cccccccc-0000-4000-8000-000000000001",
  amount: 9900,
  questions_total: 10,
  questions_used: 1,
  payment_status: "paid",
  paid_at: "2026-12-08T13:00:00+09:00",
  expires_at: "2026-12-22T13:00:00+09:00",
  created_at: "2026-12-08T13:00:00+09:00",
};

test("상담권 목록은 이 페이지 주문의 결제 방식만 읽고 포인트면 목록에 넘긴다", async () => {
  const { loaded, calls } = loadPassList({
    passes: [passFixture],
    orders: [{ id: passFixture.order_id, payment_method: "points" }],
  });
  const result = await loaded.getSajuChatPassList({ status: "", page: 1 });
  assert.equal(result.data[0].paymentMethod, "points");
  assert.equal(result.data[0].amount, 9900);
  assert.deepEqual(calls, [
    "admin",
    "client",
    ["session", "saju_chat_passes"],
    ["session", "profiles"],
    "service",
    ["service", "saju_chat_orders"],
    ["select", "id,payment_method"],
    ["in", "id", [passFixture.order_id]],
  ]);
});

test("상담권 0건과 연결 주문이 없는 목록은 주문 결제 방식을 읽지 않는다", async () => {
  const empty = loadPassList({ passes: [], count: 0 });
  assert.deepEqual(
    await empty.loaded.getSajuChatPassList({ status: "", page: 1 }),
    {
      data: [],
      count: 0,
    },
  );
  assert.equal(empty.calls.includes("service"), false);

  const unlinked = loadPassList({
    passes: [{ ...passFixture, order_id: null }],
  });
  const result = await unlinked.loaded.getSajuChatPassList({
    status: "",
    page: 1,
  });
  assert.equal(result.data[0].paymentMethod, null);
  assert.equal(result.data[0].orderId, null);
  assert.equal(unlinked.calls.includes("service"), false);
});

test("상담권 결제 방식을 읽지 못하면 목록 오류로 처리한다", async () => {
  const failed = loadPassList({
    passes: [passFixture],
    orderError: { message: "fail" },
  });
  await assert.rejects(
    () => failed.loaded.getSajuChatPassList({ status: "", page: 1 }),
    /AI 대화 상담권 목록을 불러오지 못했습니다/,
  );

  const missing = loadPassList({
    passes: [passFixture],
    orders: [],
  });
  await assert.rejects(
    () => missing.loaded.getSajuChatPassList({ status: "", page: 1 }),
    /AI 대화 상담권 목록을 불러오지 못했습니다/,
  );
});

test("상담권 목록 금액은 연결 주문이 포인트일 때만 포인트로 보인다", () => {
  const page = read("app/admin/(panel)/saju-chat/page.tsx");
  assert.match(
    page,
    /function passAmount\(row: SajuChatPassSummary\) \{\s*if \(row\.paymentMethod === "points"\)\s*return `\$\{row\.amount\.toLocaleString\("ko-KR"\)\}포인트`;\s*return formatWon\(row\.amount\);/,
  );
  assert.equal(page.match(/passAmount\(row\)/g)?.length, 2);
  assert.equal(page.includes("{formatWon(row.amount)}"), false);
  assert.match(page, /return formatWon\(row\.amount\);/);
  assert.match(
    page,
    /총 \{passes\.count\}건 · 페이지당 \{SAJU_CHAT_PAGE_SIZE\}건/,
  );
  assert.match(page, /aria-label="AI 대화 상담권 목록 페이지"/);
  assert.match(page, /formatWon\(order\.amount\)/);
  const source = read("lib/admin/saju-chat.ts");
  const body = functionBody(source, "getSajuChatPassList");
  const guard = body.search(/requireAdmin\s*\(/);
  const service = body.search(/readPassOrderPaymentMethods\s*\(/);
  assert.ok(guard >= 0 && service > guard);
  assert.match(source, /select\("id,payment_method"\)/);
});
