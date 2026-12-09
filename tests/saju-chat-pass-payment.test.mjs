import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const orderId = "10000000-0000-4000-8000-000000000001";
const passId = "10000000-0000-4000-8000-000000000002";
const paymentId = "saved-chat-payment";
const paidAt = "2026-12-08T13:00:00.123456+09:00";
const dbUrl = "https://chat-pass.example.test";

function loadModule(path, adapters) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  assert.match(source, /^import "server-only";/);
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const exports = {};
  new Function("require", "exports", compiled)((name) => {
    if (name === "server-only") return {};
    if (!Object.hasOwn(adapters, name)) {
      throw new Error(`Unexpected dependency: ${name}`);
    }
    return adapters[name];
  }, exports);
  return exports;
}

const { verifyPortonePaid } = loadModule("../lib/payments/portone.ts", {});

function model(options = {}) {
  const order = {
    id: orderId,
    payment_id: paymentId,
    payment_method: "portone_test",
    payment_status: "pending",
    amount: 9900,
    currency: "KRW",
    paid_at: null,
    ...options.order,
  };
  const payment = {
    status: "PAID",
    amount: { total: 9900 },
    currency: "KRW",
    paidAt,
    ...options.payment,
  };
  const calls = [];
  const passes = new Map();
  let saved = 0;
  let failIssue = options.failIssue;
  const db = createClient(dbUrl, "fixture-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      async fetch(input, init) {
        const url = new URL(input);
        assert.equal(url.origin, dbUrl);
        if (url.pathname === "/rest/v1/saju_chat_orders") {
          const matches = [...url.searchParams]
            .filter(([column]) => column !== "select")
            .every(([column, filter]) => filter === `eq.${order[column]}`);
          if (init.method === "GET") {
            calls.push("read");
            return Response.json(matches ? [order] : []);
          }

          assert.equal(init.method, "PATCH");
          calls.push("save");
          assert.equal(url.searchParams.get("payment_status"), "eq.pending");
          assert.equal(url.searchParams.get("payment_id"), `eq.${paymentId}`);
          if (!matches) return Response.json([]);
          assert.deepEqual(JSON.parse(init.body), {
            payment_status: "paid",
            paid_at: payment.paidAt,
          });
          Object.assign(order, JSON.parse(init.body));
          saved += 1;
          if (options.loseSaveResponse && saved === 1) {
            throw new TypeError("Save response lost");
          }
          return Response.json([{ id: orderId }]);
        }

        assert.equal(url.pathname, "/rest/v1/rpc/issue_saju_chat_pass");
        assert.equal(init.method, "POST");
        assert.equal(
          new Headers(init.headers).get("accept"),
          "application/vnd.pgrst.object+json",
        );
        assert.deepEqual(JSON.parse(init.body), { p_order_id: orderId });
        calls.push("issue");
        assert.equal(order.payment_status, "paid");
        assert.ok(order.paid_at);
        if (failIssue) {
          failIssue = false;
          return Response.json({ code: "P0001" }, { status: 400 });
        }

        // 발급 RPC의 주문별 잠금과 기존 상담권 반환을 모형으로 재현한다.
        if (!passes.has(orderId)) {
          passes.set(orderId, { id: passId });
          if (options.loseIssueResponse) {
            throw new TypeError("Issue response lost");
          }
        }
        return Response.json(passes.get(orderId));
      },
    },
  });
  const { confirmSajuChatPassPayment: confirm } = loadModule(
    "../lib/ai-saju/chat/pass-payment.ts",
    {
      "@/lib/supabase/admin": { createAdminClient: () => db },
      "@/lib/payments/portone": {
        verifyPortonePaid: (id, amount) => {
          assert.equal(id, paymentId);
          assert.equal(amount, 9900);
          return verifyPortonePaid(id, amount, {
            env: { PORTONE_API_SECRET: "fixture-secret" },
            async fetchImpl(url) {
              assert.equal(url, `https://api.portone.io/payments/${paymentId}`);
              calls.push("verify");
              await options.onVerify?.(order);
              return Response.json(payment);
            },
          });
        },
      },
    },
  );
  return { confirm, order, calls, passes, saved: () => saved };
}

test("검증한 승인 시각을 대기 주문에 저장한 뒤 상담권을 발급한다", async () => {
  const db = model();
  assert.deepEqual(await db.confirm(orderId), { ok: true, passId });
  assert.deepEqual(db.calls, ["read", "verify", "save", "issue"]);
  assert.equal(db.order.paid_at, paidAt);
  assert.equal(db.saved(), 1);
});

test("무통장 대기·발급 주문은 포트원 결제 검증이나 상담권 발급을 거치지 않는다", async () => {
  for (const payment_status of ["pending", "paid"]) {
    const db = model({
      order: {
        payment_method: "bank_transfer",
        payment_id: null,
        payment_status,
      },
    });
    assert.deepEqual(await db.confirm(orderId), {
      ok: false,
      reason: "order_not_found",
    });
    assert.deepEqual(db.calls, ["read"]);
  }
});

test("유효하지 않은 주문 ID 또는 없는 주문은 결제를 확인하지 않는다", async () => {
  const db = model();
  assert.deepEqual(await db.confirm("invalid"), {
    ok: false,
    reason: "invalid_order_id",
  });
  assert.deepEqual(db.calls, []);
  assert.deepEqual(await db.confirm(passId), {
    ok: false,
    reason: "order_not_found",
  });
  assert.deepEqual(db.calls, ["read"]);
});

for (const [label, payment, reason] of [
  ["승인 시각 누락", { paidAt: undefined }, "invalid_paid_at"],
  [
    "시간대 없는 승인 시각",
    { paidAt: "2026-12-08T04:00:00" },
    "invalid_paid_at",
  ],
  ["잘못된 승인 날짜", { paidAt: "2026-02-30T04:00:00Z" }, "invalid_paid_at"],
  ["결제 금액 불일치", { amount: { total: 100 } }, "amount_mismatch"],
  ["결제 통화 불일치", { currency: "USD" }, "currency_mismatch"],
  ["미결제", { status: "READY" }, "not_paid"],
]) {
  test(`${label}이면 결제 상태와 상담권을 바꾸지 않는다`, async () => {
    const db = model({ payment });
    assert.deepEqual(await db.confirm(orderId), { ok: false, reason });
    assert.deepEqual(db.calls, ["read", "verify"]);
    assert.equal(db.order.payment_status, "pending");
    assert.equal(db.order.paid_at, null);
    assert.equal(db.passes.size, 0);
  });
}

test("주문의 금액이나 통화가 상담권과 다르면 포트원 조회 전에 중단한다", async () => {
  for (const order of [{ amount: 100 }, { currency: "USD" }]) {
    const db = model({ order });
    assert.deepEqual(await db.confirm(orderId), {
      ok: false,
      reason: "invalid_order_payment",
    });
    assert.deepEqual(db.calls, ["read"]);
  }
});

test("검증 중 먼저 취소된 주문은 결제 완료로 덮어쓰지 않는다", async () => {
  const db = model({
    onVerify(order) {
      order.payment_status = "cancelled";
    },
  });
  assert.deepEqual(await db.confirm(orderId), {
    ok: false,
    reason: "order_not_payable",
  });
  assert.deepEqual(db.calls, ["read", "verify", "save", "read"]);
  assert.equal(db.order.payment_status, "cancelled");
  assert.equal(db.order.paid_at, null);
});

test(
  "동시 요청은 결제를 한 번 저장하고 모두 같은 상담권을 돌려준다",
  { timeout: 2000 },
  async () => {
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    let verifying = 0;
    const db = model({
      async onVerify() {
        verifying += 1;
        if (verifying === 2) release();
        await gate;
      },
    });

    const results = await Promise.all([
      db.confirm(orderId),
      db.confirm(orderId),
    ]);
    assert.deepEqual(results, [
      { ok: true, passId },
      { ok: true, passId },
    ]);
    assert.equal(db.calls.filter((call) => call === "save").length, 2);
    assert.equal(db.saved(), 1);
    assert.equal(db.passes.size, 1);
  },
);

test("발급 실패 뒤 결제 기록을 유지하고 발급 단계부터 재시도한다", async () => {
  const db = model({ failIssue: true });
  assert.deepEqual(await db.confirm(orderId), {
    ok: false,
    reason: "pass_issue_failed",
  });
  assert.equal(db.order.payment_status, "paid");
  assert.equal(db.order.paid_at, paidAt);
  assert.equal(db.passes.size, 0);

  assert.deepEqual(await db.confirm(orderId), { ok: true, passId });
  assert.deepEqual(db.calls, [
    "read",
    "verify",
    "save",
    "issue",
    "read",
    "issue",
  ]);
  assert.equal(db.saved(), 1);
});

test("결제 저장 응답이 유실돼도 다음 요청에서 발급을 이어 간다", async () => {
  const db = model({ loseSaveResponse: true });
  assert.deepEqual(await db.confirm(orderId), {
    ok: false,
    reason: "payment_save_failed",
  });
  assert.equal(db.order.paid_at, paidAt);
  assert.deepEqual(await db.confirm(orderId), { ok: true, passId });
  assert.deepEqual(db.calls, ["read", "verify", "save", "read", "issue"]);
  assert.equal(db.saved(), 1);
});

test("발급 응답이 유실돼도 이미 발급한 상담권을 돌려준다", async () => {
  const db = model({ loseIssueResponse: true });
  assert.deepEqual(await db.confirm(orderId), {
    ok: false,
    reason: "pass_issue_failed",
  });
  assert.equal(db.passes.get(orderId).id, passId);
  assert.deepEqual(await db.confirm(orderId), { ok: true, passId });
  assert.deepEqual(db.calls, [
    "read",
    "verify",
    "save",
    "issue",
    "read",
    "issue",
  ]);
  assert.equal(db.saved(), 1);
  assert.equal(db.passes.size, 1);
});
