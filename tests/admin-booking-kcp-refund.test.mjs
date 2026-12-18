import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as rules from "../lib/admin/reservation-rules.ts";

const source = readFileSync(
  new URL("../lib/admin/reservation-actions.ts", import.meta.url),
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
const defaultRow = {
  id,
  status: "confirmed",
  payment_method: "kcp_test",
  price: 25000,
  starts_at: "2099-01-03T03:00:00Z",
  ends_at: "2099-01-03T03:30:00Z",
  confirmed_at: "2099-01-02T03:00:00Z",
  updated_at: "2099-01-02T03:00:00.000Z",
  cancel_reason: null,
  kcp_tno: tno,
  kcp_refunded_amount: 0,
  kcp_cancel_receipt: null,
};

function harness({
  row,
  admin = { userId: id },
  cancel,
  env = "test",
  rejectSave,
} = {}) {
  const stored = { ...defaultRow, ...row };
  const calls = [];
  const updates = [];
  const events = [];
  let version = Date.parse(stored.updated_at);
  let dbCalls = 0;
  const db = {
    from(table) {
      assert.equal(table, "reservations");
      const filters = [];
      let patch;
      const matches = () => filters.every((filter) => filter());
      return {
        select() {
          return this;
        },
        eq(key, value) {
          filters.push(() => stored[key] === value);
          return this;
        },
        is(key, value) {
          return this.eq(key, value);
        },
        in(key, values) {
          filters.push(() => values.includes(stored[key]));
          return this;
        },
        returns() {
          return this;
        },
        async maybeSingle() {
          return { data: matches() ? { ...stored } : null, error: null };
        },
        update(value) {
          patch = value;
          return this;
        },
        then(resolve) {
          if (!matches()) return resolve({ data: [], error: null });
          if (rejectSave?.(patch))
            return resolve({ data: null, error: { code: "failed" } });
          events.push("db");
          updates.push(patch);
          Object.assign(stored, patch, {
            updated_at: new Date(++version).toISOString(),
          });
          return resolve({ data: [{ id }], error: null });
        },
      };
    },
  };
  const adapters = {
    "./auth": { requireAdmin: async () => admin },
    "next/cache": { revalidatePath: () => {} },
    "@/lib/email/notify-reservation": {
      notifyReservationConfirmed: () => assert.fail("Unexpected mail"),
    },
    "@/lib/supabase/server": {
      createClient: async () => {
        dbCalls++;
        return db;
      },
    },
    "@/lib/payments/kcp": {
      cancelKcpPayment: async (request) => {
        events.push("kcp");
        calls.push(request);
        if (cancel) return cancel(request);
        return { ok: true, canceledAmount: null };
      },
    },
    "./reservation-rules": rules,
  };

  function run(action, { amount, version = stored.updated_at } = {}) {
    // Each call loads a fresh action module; no process memo can deduplicate it.
    const exports = {};
    new Function("require", "exports", "process", compiled)(
      (name) => {
        assert.ok(Object.hasOwn(adapters, name), name);
        return adapters[name];
      },
      exports,
      { env: { KCP_ENV: env } },
    );
    const form = new FormData();
    form.set("id", id);
    form.set("version", version);
    form.set("action", action);
    form.set("reason", " 고객 요청 ");
    if (amount !== undefined) form.set("refundAmount", amount);
    return exports.changeReservation({}, form);
  }
  return { run, stored, calls, updates, events, dbCalls: () => dbCalls };
}

test("pending KCP reservations cannot be deposit-confirmed, but may be cancelled without a card charge", async () => {
  for (const payment_method of ["kcp_test", "kcp_live"]) {
    const h = harness({
      row: {
        status: "pending_payment",
        payment_method,
        confirmed_at: null,
        kcp_tno: null,
        kcp_hold_until: "2099-01-02T03:20:00Z",
      },
    });
    assert.match((await h.run("confirm")).message, /무통장입금 대기/);
    assert.equal(h.updates.length, 0);
    assert.equal((await h.run("cancel")).success, true);
    assert.equal(h.stored.status, "cancelled");
    assert.equal(h.stored.kcp_hold_until, null);
    assert.equal(h.stored.kcp_refunded_amount, 0);
    assert.equal(h.calls.length, 0);
  }
});

test("confirmed KCP reservations cannot bypass the card refund via the plain cancel action", async () => {
  const h = harness();
  assert.equal((await h.run("cancel")).success, false);
  assert.equal(h.updates.length, 0);
  assert.equal(h.calls.length, 0);
});

for (const [label, response] of [
  ["success", { ok: true, canceledAmount: null }],
  ["already cancelled", { ok: false, code: "8133" }],
]) {
  test(`full KCP refund frees the slot only after ${label} and keeps payment history`, async () => {
    const h = harness({
      env: "live",
      row: {
        payment_method: "kcp_live",
        kcp_refunded_amount: 2000,
        kcp_cancel_receipt: "00000000000001",
      },
      cancel: () => response,
    });
    assert.equal((await h.run("refund_full")).success, true);
    assert.deepEqual(h.events, ["kcp", "db"]);
    assert.deepEqual(h.calls, [{ tno, reason: "전화상담 예약 전액 환불" }]);
    assert.equal(h.stored.status, "cancelled");
    assert.equal(h.stored.kcp_refunded_amount, defaultRow.price);
    assert.equal(h.stored.kcp_cancel_receipt, null);
    assert.equal(h.stored.kcp_tno, tno);
    assert.equal(h.stored.confirmed_at, defaultRow.confirmed_at);
    assert.equal(h.stored.cancel_reason, "고객 요청");
    assert.equal((await h.run("refund_full")).success, true);
    assert.equal(h.calls.length, 1);
  });
}

test("full refund rejection or communication failure leaves the row and its slot unchanged", async () => {
  for (const cancel of [
    () => ({ ok: false, code: "8099" }),
    () => ({ ok: false, code: "network" }),
    () => {
      throw new Error("offline");
    },
  ]) {
    const h = harness({ cancel });
    assert.equal((await h.run("refund_full")).success, false);
    assert.deepEqual(h.events, ["kcp"]);
    assert.deepEqual(h.stored, defaultRow);
  }
});

test("full refund can reconcile an earlier successful KCP cancel after a failed DB write", async () => {
  let attempt = 0;
  const h = harness({
    cancel: () =>
      ++attempt === 1 ? { ok: true } : { ok: false, code: "8133" },
    rejectSave: () => attempt === 1,
  });
  assert.equal((await h.run("refund_full")).success, false);
  assert.deepEqual(h.stored, defaultRow);
  assert.equal((await h.run("refund_full")).success, true);
  assert.equal(h.stored.status, "cancelled");
});

test("another KCP environment, bank transfers and non-admins cannot start a card refund", async () => {
  for (const action of ["refund_full", "refund_partial"]) {
    for (const h of [
      harness({ env: "live" }),
      harness({ row: { payment_method: "bank_transfer" } }),
    ]) {
      assert.equal((await h.run(action, { amount: "3000" })).success, false);
      assert.equal(h.calls.length, 0);
      assert.equal(h.updates.length, 0);
    }
    const denied = harness({ admin: null });
    assert.equal((await denied.run(action, { amount: "3000" })).success, false);
    assert.equal(denied.dbCalls(), 0);
    assert.equal(denied.calls.length, 0);
  }
});

const firstReceipt = "24071031943029";
const secondReceipt = "24071031943030";
const partialSuccess = ({ partial }, cancelSeq = firstReceipt) => ({
  ok: true,
  tno,
  cancelSeq,
  canceledAt: "20261218093100",
  canceledAmount: partial.amount,
  remainingAmount: partial.remainingAmount - partial.amount,
  cardCanceledAmount: partial.amount,
  couponCanceledAmount: 0,
});

test("successive KCP partial refunds save each receipt and update the cumulative amount", async () => {
  const receipts = [firstReceipt, secondReceipt];
  const h = harness({
    cancel: (request) => partialSuccess(request, receipts.shift()),
  });
  for (const [amount, refunded, receipt] of [
    ["3000", 3000, firstReceipt],
    ["2000", 5000, secondReceipt],
  ]) {
    assert.equal((await h.run("refund_partial", { amount })).success, true);
    assert.equal(h.stored.kcp_refunded_amount, refunded);
    assert.equal(h.stored.kcp_cancel_receipt, receipt);
    assert.equal(h.stored.cancel_reason, null);
    assert.equal(h.stored.status, "confirmed");
    assert.equal(h.stored.kcp_tno, tno);
    assert.equal(h.stored.confirmed_at, defaultRow.confirmed_at);
  }
  assert.deepEqual(h.calls, [
    {
      tno,
      reason: "전화상담 예약 부분 환불",
      partial: { amount: 3000, remainingAmount: 25000 },
    },
    {
      tno,
      reason: "전화상담 예약 부분 환불",
      partial: { amount: 2000, remainingAmount: 22000 },
    },
  ]);
  assert.deepEqual(h.events, ["db", "kcp", "db", "db", "kcp", "db"]);
});

test("concurrent and repeated requests for the same partial refund call KCP only once", async () => {
  const h = harness({ cancel: partialSuccess });
  const request = { amount: "3000", version: h.stored.updated_at };
  const results = await Promise.all([
    h.run("refund_partial", request),
    h.run("refund_partial", request),
  ]);
  assert.equal(results.filter((result) => result.success).length, 1);
  assert.equal((await h.run("refund_partial", request)).success, false);
  assert.deepEqual(h.events, ["db", "kcp", "db"]);
  assert.equal(h.calls.length, 1);
  assert.equal(h.stored.kcp_refunded_amount, 3000);
  assert.equal(h.stored.kcp_cancel_receipt, firstReceipt);
});

test("partial refund accepts only whole positive won strictly below the remaining balance", async () => {
  const h = harness({
    row: { kcp_refunded_amount: 2000, kcp_cancel_receipt: firstReceipt },
    cancel: partialSuccess,
  });
  for (const amount of [undefined, "0", "-1", "3.5", "1e2", "23000", "23001"]) {
    assert.equal((await h.run("refund_partial", { amount })).success, false);
  }
  assert.deepEqual(h.events, []);
});

test("a definitive KCP rejection releases the claim without changing the saved refund or reservation", async () => {
  const row = { kcp_refunded_amount: 2000, kcp_cancel_receipt: firstReceipt };
  const h = harness({
    row,
    cancel: () => ({ ok: false, code: "8099", message: "취소 거절" }),
  });
  const result = await h.run("refund_partial", { amount: "3000" });
  assert.equal(result.success, false);
  assert.match(result.message, /부분 취소가 거절/);
  assert.deepEqual(h.events, ["db", "kcp", "db"]);
  assert.deepEqual(h.updates, [
    { cancel_reason: rules.kcpPartialClaim },
    { cancel_reason: null },
  ]);
  // Claiming and releasing advance only the optimistic-lock version.
  assert.deepEqual(h.stored, {
    ...defaultRow,
    ...row,
    updated_at: h.stored.updated_at,
  });
});

test("an existing partial-refund claim requires review without calling KCP again", async () => {
  const h = harness({ row: { cancel_reason: rules.kcpPartialClaim } });
  for (const action of ["refund_partial", "refund_full"]) {
    assert.equal(
      (await h.run(action, { amount: "3000" })).message,
      rules.kcpPartialNeedsReview,
    );
  }
  assert.deepEqual(h.events, []);
});

test("uncertain partial refunds are not reissued on a refreshed request", async () => {
  const row = { kcp_refunded_amount: 2000, kcp_cancel_receipt: firstReceipt };
  for (const options of [
    { cancel: () => ({ ok: false, code: "network", message: "연결 오류" }) },
    {
      cancel: (request) => ({
        ...partialSuccess(request),
        cancelSeq: undefined,
      }),
    },
    { cancel: (request) => partialSuccess(request, " ") },
    { cancel: partialSuccess }, // The returned receipt equals the stored one.
    {
      cancel: (request) => partialSuccess(request, secondReceipt),
      rejectSave: (patch) => !!patch.kcp_cancel_receipt,
    },
  ]) {
    const h = harness({ row, ...options });
    for (const version of [
      h.stored.updated_at,
      h.stored.updated_at,
      undefined,
    ]) {
      assert.equal(
        (await h.run("refund_partial", { amount: "3000", version })).message,
        rules.kcpPartialNeedsReview,
      );
    }
    assert.equal(h.calls.length, 1);
    assert.equal(h.stored.status, "confirmed");
    assert.equal(h.stored.kcp_refunded_amount, row.kcp_refunded_amount);
    assert.equal(h.stored.kcp_cancel_receipt, row.kcp_cancel_receipt);
    assert.equal(h.stored.cancel_reason, rules.kcpPartialClaim);
  }
});
