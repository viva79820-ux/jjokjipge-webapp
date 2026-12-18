import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const now = "2026-12-18T03:00:00.000Z";
const startsAt = "2026-12-19T03:00:00.000Z";
const id = "10000000-0000-4000-8000-0000000000aa";
const orderNo = `b${id.replaceAll("-", "")}`;
const tno = "12345678901234";
const amount = 30000;
const approved = { orderNo, tno, amount };

function fixture(
  t,
  {
    patch = {},
    beforeSave,
    saveError = false,
    loseResponse = false,
    mailFails = false,
  } = {},
) {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(now) });
  const row = {
    id,
    kcp_order_no: orderNo,
    payment_method: "kcp_test",
    status: "pending_payment",
    price: amount,
    starts_at: startsAt,
    kcp_hold_until: "2026-12-18T03:10:00.000Z",
    kcp_approval_started_at: null,
    kcp_tno: null,
    confirmed_at: null,
    reservation_no: "R-20261218-0001",
    product_name: "테스트 상담",
    customer_email: "guest@example.invalid",
    counselors: { name: "상담사 A" },
    ...patch,
  };
  const notices = [];
  const saved = [];
  const db = {
    from(table) {
      assert.equal(table, "reservations");
      let update;
      const filters = [];
      const query = {
        update(value) {
          update = value;
          return query;
        },
        select() {
          return query;
        },
        async maybeSingle() {
          if (update?.status === "confirmed") {
            beforeSave?.(row);
            if (saveError) return { data: null, error: { code: "XX000" } };
          }
          if (!filters.every((filter) => filter(row)))
            return { data: null, error: null };
          if (update) {
            saved.push(update);
            Object.assign(row, update);
            if (update.status === "confirmed") {
              assert.equal(row.kcp_hold_until, null);
              assert.ok(row.kcp_tno);
              if (loseResponse)
                return { data: null, error: { code: "NETWORK" } };
            }
          }
          return { data: structuredClone(row), error: null };
        },
      };
      for (const [op, compare] of Object.entries({
        eq: (a, b) => a === b,
        is: (a, b) => a === b,
        in: (a, b) => b.includes(a),
        gt: (a, b) => a !== null && Date.parse(a) > Date.parse(b),
      }))
        query[op] = (key, value) => {
          filters.push((testRow) => compare(testRow[key], value));
          return query;
        };
      return query;
    },
  };
  const adapters = {
    "server-only": {},
    "@/lib/supabase/admin": { createAdminClient: () => db },
    "@/lib/email/notify-reservation": {
      async notifyReservationConfirmed(notice) {
        notices.push(notice);
        if (mailFails) throw new Error("mail error");
        return "sent";
      },
    },
    "./deposit-expiry": { kcpReservationMethods: ["kcp_test", "kcp_live"] },
    "./kcp-reservation": {
      configuredKcpReservationMethod: () => "kcp_test",
      kcpReservationOrderNoPattern: /^b[0-9a-f]{32}$/,
    },
  };
  const file = new URL("../lib/reservations/kcp-confirm.ts", import.meta.url);
  const js = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const commonjs = { exports: {} };
  new Function("require", "module", "exports", js)(
    (key) => {
      assert.ok(key in adapters, `Unexpected module: ${key}`);
      return adapters[key];
    },
    commonjs,
    commonjs.exports,
  );
  return { ...commonjs.exports, row, saved, notices };
}

test("승인은 활성 결제 환경의 유효한 대기 예약에 한 번만 선점한다", async (t) => {
  const f = fixture(t);
  assert.equal(
    await f.claimKcpReservationApproval({ orderNo: `b${"0".repeat(32)}` }),
    false,
  );
  const attempts = await Promise.all([
    f.claimKcpReservationApproval({ orderNo }),
    f.claimKcpReservationApproval({ orderNo }),
  ]);
  assert.deepEqual(attempts.sort(), [false, true]);
  assert.deepEqual(f.saved, [{ kcp_approval_started_at: now }]);
  assert.equal(f.row.status, "pending_payment");
  assert.equal(f.row.kcp_tno, null);
  assert.equal(f.row.kcp_approval_started_at, now);
});

for (const patch of [
  { payment_method: "kcp_live" },
  { status: "cancelled", kcp_hold_until: null },
  { kcp_hold_until: now },
  { starts_at: now },
])
  test(`잘못된 환경·취소·기한 경과는 선점하지 않는다: ${JSON.stringify(patch)}`, async (t) => {
    const f = fixture(t, { patch });
    assert.equal(await f.claimKcpReservationApproval({ orderNo }), false);
    assert.equal(f.saved.length, 0);
  });

test("동시 콜백과 재호출에도 한 번만 확정하고 확정 메일을 한 번 보낸다", async (t) => {
  const f = fixture(t);
  await f.claimKcpReservationApproval({ orderNo });
  const success = { ok: true, reservationId: id };
  const attempts = await Promise.all([
    f.confirmKcpReservation(approved),
    f.confirmKcpReservation(approved),
  ]);
  assert.deepEqual(attempts, [success, success]);
  assert.deepEqual(await f.confirmKcpReservation(approved), success);
  assert.deepEqual(f.saved.slice(1), [
    {
      status: "confirmed",
      confirmed_at: now,
      kcp_tno: tno,
      kcp_hold_until: null,
    },
  ]);
  assert.deepEqual(f.notices, [
    {
      id,
      reservationNo: f.row.reservation_no,
      counselors: f.row.counselors,
      productName: f.row.product_name,
      startsAt,
      confirmedAt: now,
      email: f.row.customer_email,
    },
  ]);
  f.row.status = "completed";
  assert.deepEqual(await f.confirmKcpReservation(approved), success);
  assert.equal(f.notices.length, 1);
});

for (const [reason, patch] of [
  ["not_found", { kcp_order_no: `b${"0".repeat(32)}` }],
  ["not_found", { payment_method: "bank_transfer" }],
  ["amount_mismatch", { price: amount - 1 }],
  [
    "already_paid_other",
    { status: "confirmed", kcp_tno: "23456789012345", kcp_hold_until: null },
  ],
  ["cancelled", { status: "cancelled", kcp_hold_until: null }],
  ["expired", { starts_at: now }],
  ["expired", { kcp_hold_until: now }],
])
  test(`확정할 수 없는 거래는 갱신 없이 거절한다: ${reason} ${JSON.stringify(patch)}`, async (t) => {
    const f = fixture(t, { patch });
    assert.deepEqual(await f.confirmKcpReservation(approved), {
      ok: false,
      reason,
    });
    assert.equal(f.saved.length, 0);
    assert.equal(f.notices.length, 0);
  });

test("조회 직후 점유가 취소되면 늦은 승인을 확정하지 않는다", async (t) => {
  const f = fixture(t, {
    beforeSave(row) {
      row.status = "cancelled";
      row.kcp_hold_until = null;
    },
  });
  assert.deepEqual(await f.confirmKcpReservation(approved), {
    ok: false,
    reason: "cancelled",
  });
  assert.equal(f.saved.length, 0);
  assert.equal(f.notices.length, 0);
});

test("조건부 저장이 반영되지 않고 행이 그대로면 저장 실패를 반환한다", async (t) => {
  const f = fixture(t, { saveError: true });
  assert.deepEqual(await f.confirmKcpReservation(approved), {
    ok: false,
    reason: "failed",
  });
  assert.equal(f.saved.length, 0);
  assert.equal(f.notices.length, 0);
});

test("저장 응답이 유실돼도 같은 거래번호가 확정돼 있으면 성공으로 돌려준다", async (t) => {
  const f = fixture(t, { loseResponse: true });
  assert.deepEqual(await f.confirmKcpReservation(approved), {
    ok: true,
    reservationId: id,
  });
  assert.equal(f.row.kcp_tno, tno);
  assert.equal(f.saved.length, 1);
  assert.equal(f.notices.length, 0);
});

test("확정 메일에 실패해도 결제를 확정하고 재호출 때 다시 보내지 않는다", async (t) => {
  const f = fixture(t, { mailFails: true });
  const success = { ok: true, reservationId: id };
  assert.deepEqual(await f.confirmKcpReservation(approved), success);
  assert.deepEqual(await f.confirmKcpReservation(approved), success);
  assert.equal(f.saved.length, 1);
  assert.equal(f.notices.length, 1);
});
