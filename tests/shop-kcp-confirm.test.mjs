import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const source = readFileSync(
  new URL("../lib/orders/kcp-confirm.ts", import.meta.url),
  "utf8",
);
const compile = new Function(
  "require",
  "exports",
  ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText,
);
const payment = {
  orderNo: "s50000000000040008000000000000001",
  paymentMethod: "kcp_test",
  tno: "12345678901234",
  amount: 61000,
};

function harness(rpc) {
  const calls = [];
  const exports = {};
  compile((name) => {
    if (name === "server-only") return {};
    assert.equal(name, "@/lib/supabase/admin");
    return {
      createAdminClient: () => ({
        async rpc(name, args) {
          calls.push({ name, args });
          return rpc(args);
        },
      }),
    };
  }, exports);
  return { ...exports, calls };
}

test("승인 저장은 카드 수단·상점 주문번호·거래번호·금액을 지정된 RPC에만 보낸다", async () => {
  const { confirmShopKcpPayment, calls } = harness(() => ({
    data: "confirmed",
    error: null,
  }));
  assert.deepEqual(await confirmShopKcpPayment(payment), {
    ok: true,
    replayed: false,
  });
  assert.deepEqual(calls, [
    {
      name: "confirm_shop_kcp_payment",
      args: {
        p_order_no: payment.orderNo,
        p_payment_method: "kcp_test",
        p_tno: payment.tno,
        p_amount: payment.amount,
      },
    },
  ]);
});

test("같은 거래의 재호출은 성공이고 금액 불일치·다른 거래·취소 주문은 거절된다", async () => {
  let status = "pending_payment";
  let tno = null;
  const { confirmShopKcpPayment } = harness((args) => {
    if (args.p_amount !== payment.amount || status === "cancelled") {
      return { data: "rejected", error: null };
    }
    if (status === "pending_payment") {
      status = "payment_confirmed";
      tno = args.p_tno;
      return { data: "confirmed", error: null };
    }
    return { data: args.p_tno === tno ? "replayed" : "rejected", error: null };
  });
  assert.deepEqual(await confirmShopKcpPayment(payment), {
    ok: true,
    replayed: false,
  });
  status = "shipping";
  assert.deepEqual(await confirmShopKcpPayment(payment), {
    ok: true,
    replayed: true,
  });
  const rejected = { ok: false, reason: "rejected" };
  assert.deepEqual(
    await confirmShopKcpPayment({ ...payment, amount: 1 }),
    rejected,
  );
  assert.deepEqual(
    await confirmShopKcpPayment({ ...payment, tno: "23456789012345" }),
    rejected,
  );
  status = "cancelled";
  assert.deepEqual(await confirmShopKcpPayment(payment), rejected);
});

test("승인 값이 올바르지 않으면 RPC를 호출하지 않는다", async () => {
  const { confirmShopKcpPayment, calls } = harness(() =>
    assert.fail("unexpected RPC"),
  );
  for (const patch of [
    { orderNo: "O-20261218-0001" },
    { orderNo: payment.orderNo.replace(/^s/, "b") },
    { paymentMethod: "bank_transfer" },
    { tno: " " },
    { tno: "123456789012345" },
    { amount: 0 },
    { amount: 1.5 },
    { amount: "61000" },
    { amount: Infinity },
  ]) {
    assert.deepEqual(await confirmShopKcpPayment({ ...payment, ...patch }), {
      ok: false,
      reason: "rejected",
    });
  }
  assert.equal(calls.length, 0);
});

test("RPC 응답 오류와 전송 실패는 거절과 구분해 재확인할 수 있다", async () => {
  for (const rpc of [
    () => ({ data: "confirmed", error: { code: "23505" } }),
    () => ({ data: true, error: null }),
    () => {
      throw new Error("응답 유실");
    },
  ]) {
    const { confirmShopKcpPayment, calls } = harness(rpc);
    assert.deepEqual(
      await confirmShopKcpPayment({ ...payment, paymentMethod: "kcp_live" }),
      {
        ok: false,
        reason: "failed",
      },
    );
    assert.equal(calls.length, 1);
    assert.equal(calls[0].args.p_payment_method, "kcp_live");
  }
});
