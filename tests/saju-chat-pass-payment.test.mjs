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
const orderNo = `c${orderId.replaceAll("-", "")}`;
const tno = "12345678901234";
const otherTno = "12345678901235";
const approval = { orderNo, tno, amount: 9_900 };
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
  const calls = [];
  const saveRequests = [];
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
            .every(([column, filter]) => {
              if (filter === "is.null") return order[column] === null;
              if (filter.startsWith("in.(")) {
                return filter.slice(4, -1).split(",").includes(order[column]);
              }
              return filter === `eq.${order[column]}`;
            });
          if (init.method === "GET") {
            calls.push("read");
            return Response.json(matches ? [order] : []);
          }

          assert.equal(init.method, "PATCH");
          calls.push("save");
          assert.equal(url.searchParams.get("payment_status"), "eq.pending");
          const update = JSON.parse(init.body);
          saveRequests.push({
            filters: Object.fromEntries(url.searchParams),
            update,
          });
          if (options.failSave) {
            return Response.json({ code: "42501" }, { status: 403 });
          }
          if (!matches) return Response.json([]);
          assert.equal(
            url.searchParams.get("payment_id"),
            `eq.${order.payment_id}`,
          );
          if (!url.searchParams.has("kcp_tno")) {
            throw new Error("portone payment must not be saved");
          }
          Object.assign(order, update);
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
          passes.set(orderId, { id: passId, payment_id: order.payment_id });
          if (options.loseIssueResponse) {
            throw new TypeError("Issue response lost");
          }
        }
        return Response.json(passes.get(orderId));
      },
    },
  });
  const {
    confirmSajuChatPassPayment: confirm,
    confirmSajuChatKcpPassPayment: confirmKcp,
  } = loadModule("../lib/ai-saju/chat/pass-payment.ts", {
    "@/lib/supabase/admin": { createAdminClient: () => db },
  });
  return {
    confirm,
    confirmKcp,
    order,
    calls,
    saveRequests,
    passes,
    saved: () => saved,
  };
}

function kcpModel({ order, ...options } = {}) {
  return model({
    ...options,
    order: {
      payment_id: orderNo,
      payment_method: "kcp_test",
      kcp_tno: null,
      ...order,
    },
  });
}

test("대기 중인 포트원 주문은 결제사에 조회하거나 상담권을 발급하지 않는다", async () => {
  const db = model();
  assert.deepEqual(await db.confirm(orderId), {
    ok: false,
    reason: "order_not_payable",
  });
  assert.deepEqual(db.calls, ["read"]);
  assert.equal(db.order.payment_status, "pending");
  assert.equal(db.order.paid_at, null);
  assert.equal(db.passes.size, 0);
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

test("주문의 금액이나 통화가 상담권과 다르면 발급하지 않는다", async () => {
  for (const order of [{ amount: 100 }, { currency: "USD" }]) {
    const db = model({ order });
    assert.deepEqual(await db.confirm(orderId), {
      ok: false,
      reason: "invalid_order_payment",
    });
    assert.deepEqual(db.calls, ["read"]);
  }
});

test("이미 결제된 포트원 주문은 결제사 조회 없이 상담권 발급을 다시 시도한다", async () => {
  const db = model({
    order: { payment_status: "paid", paid_at: paidAt },
    failIssue: true,
  });
  assert.deepEqual(await db.confirm(orderId), {
    ok: false,
    reason: "pass_issue_failed",
  });
  assert.equal(db.order.payment_status, "paid");
  assert.equal(db.order.paid_at, paidAt);
  assert.equal(db.passes.size, 0);

  assert.deepEqual(await db.confirm(orderId), { ok: true, passId });
  assert.deepEqual(db.calls, ["read", "issue", "read", "issue"]);
  assert.equal(db.saved(), 0);
});

test("발급 응답이 유실돼도 이미 발급한 상담권을 돌려준다", async () => {
  const db = model({
    order: { payment_status: "paid", paid_at: paidAt },
    loseIssueResponse: true,
  });
  assert.deepEqual(await db.confirm(orderId), {
    ok: false,
    reason: "pass_issue_failed",
  });
  assert.equal(db.passes.get(orderId).id, passId);
  assert.deepEqual(await db.confirm(orderId), { ok: true, passId });
  assert.deepEqual(db.calls, ["read", "issue", "read", "issue"]);
  assert.equal(db.saved(), 0);
  assert.equal(db.passes.size, 1);
});

test("KCP 승인 거래번호와 결제 시각을 한 번에 저장한 뒤 상담권을 발급한다", async () => {
  for (const payment_method of ["kcp_test", "kcp_live"]) {
    const db = kcpModel({ order: { payment_method } });
    assert.deepEqual(await db.confirmKcp(approval), { ok: true, passId });
    assert.deepEqual(db.calls, ["save", "issue"]);
    assert.deepEqual(db.saveRequests, [
      {
        filters: {
          payment_id: `eq.${orderNo}`,
          payment_method: "in.(kcp_test,kcp_live)",
          payment_status: "eq.pending",
          amount: "eq.9900",
          currency: "eq.KRW",
          kcp_tno: "is.null",
          select: "id",
        },
        update: {
          payment_status: "paid",
          paid_at: db.order.paid_at,
          kcp_tno: tno,
        },
      },
    ]);
    assert.ok(Number.isFinite(Date.parse(db.order.paid_at)));
    assert.equal(db.order.payment_status, "paid");
    assert.equal(db.order.kcp_tno, tno);
    assert.equal(db.order.payment_id, orderNo);
    assert.deepEqual(db.passes.get(orderId), {
      id: passId,
      payment_id: orderNo,
    });
    assert.equal(db.saved(), 1);
  }
});

test("KCP 승인액이나 주문 금액이 다르면 결제를 저장하거나 발급하지 않는다", async () => {
  const db = kcpModel();
  const mismatch = { ok: false, reason: "amount_mismatch" };
  assert.deepEqual(await db.confirmKcp({ ...approval, amount: 100 }), mismatch);
  assert.deepEqual(db.calls, []);

  const wrongAmount = kcpModel({ order: { amount: 100 } });
  assert.deepEqual(await wrongAmount.confirmKcp(approval), mismatch);
  assert.deepEqual(wrongAmount.calls, ["save", "read"]);
  assert.equal(wrongAmount.saved(), 0);
  assert.equal(wrongAmount.order.payment_status, "pending");
});

test("KCP 주문번호로 찾을 수 없거나 기존 결제수단이면 발급하지 않는다", async () => {
  for (const order of [
    { payment_id: `c${passId.replaceAll("-", "")}` },
    { payment_method: "bank_transfer" },
    { payment_method: "portone_test" },
  ]) {
    const db = kcpModel({ order });
    assert.deepEqual(await db.confirmKcp(approval), {
      ok: false,
      reason: "not_found",
    });
    assert.deepEqual(db.calls, ["save", "read"]);
    assert.equal(db.saved(), 0);
  }
});

test("이미 다른 KCP 거래번호로 결제된 주문은 덮어쓰거나 발급하지 않는다", async () => {
  const db = kcpModel({
    order: { payment_status: "paid", paid_at: paidAt, kcp_tno: otherTno },
  });
  assert.deepEqual(await db.confirmKcp(approval), {
    ok: false,
    reason: "already_paid_other",
  });
  assert.deepEqual(db.calls, ["save", "read"]);
  assert.equal(db.saved(), 0);
  assert.equal(db.order.kcp_tno, otherTno);
  assert.equal(db.order.paid_at, paidAt);
});

test("같은 KCP 거래번호의 동시 요청과 재호출은 같은 상담권을 반환한다", async () => {
  const db = kcpModel();
  const success = { ok: true, passId };
  assert.deepEqual(
    await Promise.all([db.confirmKcp(approval), db.confirmKcp(approval)]),
    [success, success],
  );
  const originalPaidAt = db.order.paid_at;
  assert.deepEqual(await db.confirmKcp(approval), success);
  assert.equal(db.saved(), 1);
  assert.equal(db.passes.size, 1);
  assert.equal(db.order.paid_at, originalPaidAt);
});

test("KCP 발급 실패 후 결제를 유지하고 같은 거래번호로 발급을 재시도한다", async () => {
  const db = kcpModel({ failIssue: true });
  assert.deepEqual(await db.confirmKcp(approval), {
    ok: false,
    reason: "issue_failed",
  });
  assert.equal(db.order.payment_status, "paid");
  assert.equal(db.order.kcp_tno, tno);
  assert.equal(db.passes.size, 0);
  assert.deepEqual(await db.confirmKcp(approval), { ok: true, passId });
  assert.equal(db.saved(), 1);
});

test("KCP 결제 저장 응답이 유실돼도 저장된 같은 거래를 확인해 발급한다", async () => {
  const db = kcpModel({ loseSaveResponse: true });
  assert.deepEqual(await db.confirmKcp(approval), { ok: true, passId });
  assert.deepEqual(db.calls, ["save", "read", "issue"]);
  assert.equal(db.saved(), 1);
});

test("KCP 결제가 저장되지 않았거나 종료된 주문에는 상담권을 발급하지 않는다", async () => {
  for (const db of [
    kcpModel({ failSave: true }),
    kcpModel({ order: { payment_status: "cancelled" } }),
    kcpModel({
      order: { payment_status: "refunded", paid_at: paidAt, kcp_tno: tno },
    }),
  ]) {
    assert.deepEqual(await db.confirmKcp(approval), {
      ok: false,
      reason: "failed",
    });
    assert.deepEqual(db.calls, ["save", "read"]);
    assert.equal(db.saved(), 0);
  }
});
