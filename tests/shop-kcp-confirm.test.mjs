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
  "process",
  ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText,
);
const payment = {
  orderNo: "s50000000000040008000000000000001",
  tno: "12345678901234",
  amount: 61000,
};
const orderId = "50000000-0000-4000-8000-000000000001";
const stored = {
  total: "61000.0",
  status: "payment_confirmed",
  kcp_tno: payment.tno,
};

function harness(
  rpc,
  {
    env = { KCP_ENV: "test" },
    read = () => ({ data: null, error: null }),
  } = {},
) {
  const calls = [];
  const reads = [];
  const exports = {};
  compile(
    (name) => {
      if (name === "server-only") return {};
      assert.equal(name, "@/lib/supabase/admin");
      return {
        createAdminClient: () => ({
          async rpc(name, args) {
            calls.push({ name, args });
            return rpc(name, args);
          },
          from(table) {
            const query = { table, filters: [] };
            return {
              select(columns) {
                query.columns = columns;
                return this;
              },
              eq(column, value) {
                query.filters.push([column, value]);
                return this;
              },
              async maybeSingle() {
                reads.push(query);
                return read();
              },
            };
          },
        }),
      };
    },
    exports,
    { env },
  );
  return { ...exports, calls, reads };
}

test("승인 저장은 카드 수단·상점 주문번호·거래번호·금액을 지정된 RPC에만 보낸다", async () => {
  let replied = "confirmed";
  const { confirmShopKcpPayment, calls, reads } = harness(() => ({
    data: replied,
    error: null,
  }));
  assert.deepEqual(await confirmShopKcpPayment(payment), { ok: true, orderId });
  replied = "replayed";
  assert.deepEqual(await confirmShopKcpPayment(payment), { ok: true, orderId });
  const call = {
    name: "confirm_shop_kcp_payment",
    args: {
      p_order_no: payment.orderNo,
      p_payment_method: "kcp_test",
      p_tno: payment.tno,
      p_amount: payment.amount,
    },
  };
  assert.deepEqual(calls, [call, call]);
  assert.deepEqual(reads, []);
});

test("승인 저장 거절은 주문 없음·금액 불일치·다른 거래·취소 사유로 나눈다", async () => {
  let order;
  const { confirmShopKcpPayment, calls, reads } = harness(
    () => ({ data: "rejected", error: null }),
    {
      env: { KCP_ENV: "live" },
      read: () => ({ data: order, error: null }),
    },
  );
  for (const [data, reason] of [
    [null, "not_found"],
    [{ ...stored, total: 1 }, "amount_mismatch"],
    [
      { ...stored, status: "shipping", kcp_tno: "23456789012345" },
      "already_paid_other",
    ],
    [{ ...stored, status: "cancelled" }, "cancelled"],
    [{ ...stored, status: "pending_payment", kcp_tno: null }, "failed"],
  ]) {
    order = data;
    assert.deepEqual(await confirmShopKcpPayment(payment), {
      ok: false,
      reason,
    });
  }
  assert.ok(calls.every(({ args }) => args.p_payment_method === "kcp_live"));
  assert.equal(reads.length, 5);
  for (const read of reads) {
    assert.deepEqual(read, {
      table: "orders",
      columns: "total,status,kcp_tno",
      filters: [
        ["kcp_order_no", payment.orderNo],
        ["payment_method", "kcp_live"],
      ],
    });
  }
});

test("승인 값이 올바르지 않으면 RPC를 호출하지 않는다", async () => {
  const { confirmShopKcpPayment, calls } = harness(() =>
    assert.fail("unexpected RPC"),
  );
  for (const [patch, reason] of [
    [{ orderNo: "O-20261218-0001" }, "not_found"],
    [{ orderNo: payment.orderNo.replace(/^s/, "b") }, "not_found"],
    [{ tno: " " }, "failed"],
    [{ tno: "x".repeat(201) }, "failed"],
    [{ amount: 0 }, "amount_mismatch"],
    [{ amount: 1.5 }, "amount_mismatch"],
    [{ amount: "61000" }, "amount_mismatch"],
    [{ amount: Infinity }, "amount_mismatch"],
  ]) {
    assert.deepEqual(await confirmShopKcpPayment({ ...payment, ...patch }), {
      ok: false,
      reason,
    });
  }
  assert.equal(calls.length, 0);
});

test("RPC 응답 유실 시 같은 거래가 저장된 경우에만 성공을 복구한다", async () => {
  let order = stored;
  const { confirmShopKcpPayment, calls } = harness(
    () => {
      throw new Error("응답 유실");
    },
    { read: () => ({ data: order, error: null }) },
  );
  assert.deepEqual(await confirmShopKcpPayment(payment), { ok: true, orderId });
  order = { ...stored, kcp_tno: "23456789012345" };
  assert.deepEqual(await confirmShopKcpPayment(payment), {
    ok: false,
    reason: "failed",
  });
  assert.equal(calls.length, 2);
});

test("선점과 포기는 전용 RPC가 실제로 변경한 경우에만 참을 반환한다", async () => {
  const changed = new Set();
  const { claimShopKcpApproval, abandonShopKcpOrder, calls, reads } = harness(
    (rpc) => {
      const data = !changed.has(rpc);
      changed.add(rpc);
      return { data, error: null };
    },
    { env: { KCP_ENV: "live" } },
  );
  const input = { orderNo: payment.orderNo };
  assert.equal(await claimShopKcpApproval(input), true);
  assert.equal(await claimShopKcpApproval(input), false);
  assert.equal(await abandonShopKcpOrder(input), true);
  assert.equal(await abandonShopKcpOrder(input), false);
  assert.deepEqual(
    calls,
    [
      "claim_shop_kcp_approval",
      "claim_shop_kcp_approval",
      "abandon_shop_kcp_order",
      "abandon_shop_kcp_order",
    ].map((name) => ({
      name,
      args: { p_order_no: payment.orderNo, p_payment_method: "kcp_live" },
    })),
  );
  assert.deepEqual(reads, []);
});

test("설정이 없거나 주문번호가 잘못되면 선점·포기·확정 RPC를 호출하지 않는다", async () => {
  const unset = harness(() => assert.fail("unexpected RPC"), { env: {} });
  assert.equal(await unset.claimShopKcpApproval(payment), false);
  assert.equal(await unset.abandonShopKcpOrder(payment), false);
  assert.deepEqual(await unset.confirmShopKcpPayment(payment), {
    ok: false,
    reason: "failed",
  });
  assert.equal(unset.calls.length, 0);

  const enabled = harness(() => assert.fail("unexpected RPC"));
  assert.equal(
    await enabled.claimShopKcpApproval({ orderNo: "invalid" }),
    false,
  );
  assert.equal(
    await enabled.abandonShopKcpOrder({ orderNo: "invalid" }),
    false,
  );
  assert.equal(enabled.calls.length, 0);
});

test("선점·포기 RPC 오류를 변경 성공으로 보지 않는다", async () => {
  const failing = harness(() => ({ data: true, error: { code: "P0001" } }));
  assert.equal(await failing.claimShopKcpApproval(payment), false);
  assert.equal(await failing.abandonShopKcpOrder(payment), false);
});
