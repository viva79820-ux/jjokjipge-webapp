import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as rules from "../lib/admin/order-rules.ts";

const source = readFileSync(
  new URL("../lib/admin/order-actions.ts", import.meta.url),
  "utf8",
);
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;

const id = "11111111-1111-4111-8111-111111111111";
const tno = "12345678901234";
const orderNo = `s${id.replaceAll("-", "")}`;
const version = "2026-12-18T03:00:00.000Z";
const defaultRow = {
  id,
  updated_at: version,
  status: "payment_confirmed",
  requires_shipping: true,
  tracking_number: null,
  payment_method: "kcp_test",
  total: 25000,
  kcp_order_no: orderNo,
  kcp_tno: tno,
  kcp_refunded_amount: 0,
};

function harness({
  row,
  admin = { userId: id },
  cancel = () => ({ ok: true, canceledAmount: null }),
  save,
  env = "test",
} = {}) {
  const stored = { ...defaultRow, ...row };
  const events = [];
  const updates = [];
  const invalidations = [];
  const logs = [];
  const commit = (patch) =>
    Object.assign(stored, { ...patch, updated_at: "2026-12-18T03:01:00.000Z" });
  const adapters = {
    "./auth": {
      requireAdmin: async () => {
        events.push(["auth"]);
        return admin;
      },
    },
    "next/cache": { revalidatePath: (path) => invalidations.push(path) },
    "./order-rules": rules,
    "@/lib/supabase/server": {
      createClient: async () => ({
        from(table) {
          assert.equal(table, "orders");
          const filters = [];
          let patch;
          const matches = () =>
            filters.every(([key, value]) => stored[key] === value);
          return {
            select() {
              return this;
            },
            eq(key, value) {
              filters.push([key, value]);
              return this;
            },
            returns() {
              return this;
            },
            async maybeSingle() {
              events.push(["read", ...filters]);
              return { data: matches() ? { ...stored } : null, error: null };
            },
            update(value) {
              patch = value;
              return this;
            },
            then(resolve) {
              if (!matches()) return resolve({ data: [], error: null });
              updates.push(patch);
              commit(patch);
              return resolve({ data: [{ id }], error: null });
            },
          };
        },
      }),
    },
    "@/lib/supabase/admin": {
      createAdminClient: () => ({
        async rpc(name, args) {
          events.push(["rpc", name, args]);
          const response = save?.() ?? { data: true, error: null };
          if (response.data === true && !response.error)
            commit({
              status: "cancelled",
              kcp_refunded_amount:
                args.p_expected_refunded_amount + args.p_refund_amount,
            });
          return response;
        },
      }),
    },
    "@/lib/payments/kcp": {
      cancelKcpPayment: async (request) => {
        events.push(["kcp", request]);
        return cancel();
      },
    },
  };
  function run(action, formVersion = stored.updated_at) {
    const exports = {};
    new Function("require", "exports", "process", "console", compiled)(
      (name) => {
        assert.ok(Object.hasOwn(adapters, name), name);
        return adapters[name];
      },
      exports,
      { env: { KCP_ENV: env } },
      { error: (...args) => logs.push(args) },
    );
    const form = new FormData();
    form.set("id", id);
    form.set("action", action);
    form.set("version", formVersion);
    form.set("trackingNumber", " TRACK-123 ");
    // 결제 정보가 제출되어도 DB에 저장된 값만 써야 한다.
    form.set("refundAmount", "1");
    form.set("tno", "wrong-transaction");
    return exports.changeOrder({}, form);
  }
  return { run, stored, updates, events, invalidations, logs };
}

test("카드 대기 주문의 입금 확인과 진행 중 카드 주문의 일반 취소를 거절한다", async () => {
  for (const payment_method of ["kcp_test", "kcp_live"]) {
    for (const status of ["pending_payment", "payment_confirmed", "shipping"]) {
      const h = harness({ row: { payment_method, status } });
      if (status === "pending_payment")
        assert.match((await h.run("confirm")).message, /무통장입금 주문만/);
      assert.match((await h.run("cancel")).message, /일반 취소할 수 없습니다/);
      assert.deepEqual(h.updates, []);
      assert.ok(h.events.every(([name]) => ["auth", "read"].includes(name)));
    }
  }
});

for (const status of ["payment_confirmed", "shipping"]) {
  test(`${status} 카드 주문의 전액 취소가 성공하면 남은 금액만 RPC로 반영한다`, async () => {
    const h = harness({
      row: { status, payment_method: "kcp_live", kcp_refunded_amount: 3000 },
      env: "live",
    });
    assert.equal((await h.run("refund_full")).success, true);
    assert.deepEqual(h.events, [
      ["auth"],
      ["read", ["id", id]],
      ["kcp", { tno, reason: "천사샵 주문 전액 환불" }],
      [
        "rpc",
        "record_shop_kcp_refund",
        {
          p_order_no: orderNo,
          p_payment_method: "kcp_live",
          p_tno: tno,
          p_expected_refunded_amount: 3000,
          p_refund_amount: 22000,
          p_cancel_receipt: null,
        },
      ],
    ]);
    assert.equal(h.stored.status, "cancelled");
    assert.equal(h.stored.kcp_refunded_amount, defaultRow.total);
    assert.equal(h.stored.kcp_tno, tno);
    assert.deepEqual(h.updates, []);
    assert.deepEqual(h.invalidations, [
      "/admin/orders",
      `/admin/orders/${id}`,
      "/shop/order/lookup",
    ]);
  });
}

test("KCP에서 거절되거나 응답하지 않으면 DB를 변경하지 않는다", async () => {
  for (const cancel of [
    () => ({ ok: false, code: "8099" }),
    () => ({ ok: false, code: "network" }),
    () => {
      throw new Error("offline");
    },
  ]) {
    const h = harness({ cancel });
    assert.equal((await h.run("refund_full")).success, false);
    assert.deepEqual(
      h.events.map(([name]) => name),
      ["auth", "read", "kcp"],
    );
    assert.deepEqual(h.stored, defaultRow);
    assert.deepEqual(h.updates, []);
    assert.deepEqual(h.invalidations, []);
  }
});

test("KCP의 이미 취소됨(8133)으로 누락된 환불 기록을 반영한다", async () => {
  const h = harness({ cancel: () => ({ ok: false, code: "8133" }) });
  assert.equal((await h.run("refund_full")).success, true);
  assert.deepEqual(
    h.events.map(([name]) => name),
    ["auth", "read", "kcp", "rpc"],
  );
  assert.equal(h.stored.kcp_refunded_amount, defaultRow.total);
});

test("RPC가 false면 충돌을 안내하고 주문 ID와 거래번호만 기록한다", async () => {
  const h = harness({ save: () => ({ data: false, error: null }) });
  const result = await h.run("refund_full");
  assert.equal(result.success, false);
  assert.match(result.message, /이미 처리됐거나 주문 상태가 바뀌었습니다/);
  assert.deepEqual(h.logs, [["KCP 주문 환불 반영 충돌", { id, tno }]]);
  assert.deepEqual(h.stored, defaultRow);
  assert.deepEqual(h.invalidations, []);
});

test("환불 기록 저장 실패 후 재요청하면 KCP 취소 기록으로 복구한다", async () => {
  let attempts = 0;
  const h = harness({
    cancel: () =>
      ++attempts === 1 ? { ok: true } : { ok: false, code: "8133" },
    save: () =>
      attempts === 1
        ? { data: null, error: { message: "DB 내부 메시지" } }
        : { data: true, error: null },
  });
  const first = await h.run("refund_full");
  assert.equal(first.success, false);
  assert.match(first.message, /주문에 반영하지 못했습니다/);
  assert.deepEqual(h.logs, [["KCP 주문 환불 반영 실패", { id, tno }]]);
  assert.equal((await h.run("refund_full")).success, true);
  assert.equal(h.stored.status, "cancelled");
});

test("같은 전액 환불을 두 번 요청해도 성공 후에는 KCP와 RPC를 다시 호출하지 않는다", async () => {
  const h = harness();
  assert.equal((await h.run("refund_full", version)).success, true);
  const repeat = await h.run("refund_full", version);
  assert.equal(repeat.success, true);
  assert.match(repeat.message, /이미 전액 환불/);
  for (const name of ["kcp", "rpc"])
    assert.equal(h.events.filter(([event]) => event === name).length, 1);
});

test("카드 배송·완료와 무통장 입금 확인·배송·완료·취소를 유지한다", async () => {
  for (const payment_method of ["kcp_test", "bank_transfer"]) {
    const h = harness({ row: { payment_method, status: "pending_payment" } });
    if (payment_method === "bank_transfer")
      assert.equal((await h.run("confirm")).success, true);
    else h.stored.status = "payment_confirmed";
    assert.equal((await h.run("ship")).success, true);
    const other = harness({ row: { ...h.stored } });
    assert.equal((await h.run("complete")).success, true);
    assert.equal(h.stored.status, "completed");
    if (payment_method === "bank_transfer") {
      assert.equal((await other.run("cancel")).success, true);
      assert.equal(other.stored.status, "cancelled");
    }
    assert.ok(
      [...h.events, ...other.events].every(([name]) =>
        ["auth", "read"].includes(name),
      ),
    );
  }
});

test("권한·현재 상태·환경·버전·결제 정보를 확인한 뒤에만 KCP를 호출한다", async () => {
  const unauthorized = harness({ admin: null });
  assert.equal((await unauthorized.run("refund_full")).success, false);
  assert.deepEqual(unauthorized.events, [["auth"]]);
  for (const h of [
    harness({ row: { payment_method: "bank_transfer" } }),
    harness({ row: { status: "pending_payment", kcp_tno: null } }),
    harness({ row: { status: "completed" } }),
    harness({ row: { kcp_tno: null } }),
    harness({ row: { kcp_refunded_amount: defaultRow.total } }),
    harness({ row: { updated_at: "2026-12-18T03:10:00.000Z" } }),
    harness({ env: "live" }),
  ]) {
    assert.equal((await h.run("refund_full", version)).success, false);
    assert.deepEqual(h.events, [["auth"], ["read", ["id", id]]]);
  }
  const partial = harness();
  assert.equal((await partial.run("refund_partial")).success, false);
  assert.deepEqual(partial.events, [["auth"]]);
});
