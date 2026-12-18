import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const ts = createRequire(import.meta.url)("typescript");
const source = readFileSync(
  new URL("../lib/reservations/kcp-checkout.ts", import.meta.url),
  "utf8",
);
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;

const reservationId = "40000000-0000-4000-8000-000000000001";
const memberId = "40000000-0000-4000-8000-0000000000aa";
const orderNo = `b${reservationId.replaceAll("-", "")}`;
const checkoutRow = {
  status: "pending_payment",
  payment_method: "kcp_test",
  price: 30000,
  product_name: "모형 상담",
  kcp_order_no: orderNo,
  kcp_hold_until: "2099-01-01T00:00:00.000Z",
  user_id: null,
};
const returnRow = {
  reservation_no: "R-20261218-0001",
  starts_at: "2026-12-20T03:00:00.000Z",
  ends_at: "2026-12-20T03:30:00.000Z",
  payment_method: "kcp_test",
  user_id: memberId,
  counselors: { name: "상담사 A" },
};
const payUrl = "https://test-brpay.kcp.co.kr/mock";
const shown = {
  reservationNumber: returnRow.reservation_no,
  startsAt: returnRow.starts_at,
  endsAt: returnRow.ends_at,
  counselorName: "상담사 A",
};

function read(file) {
  return readFileSync(new URL(file, import.meta.url), "utf8").replace(
    /\r\n/g,
    "\n",
  );
}

function fixture({
  row = checkoutRow,
  result = { ok: true, payUrl, approvalKey: "fixture-approval" },
  mode = "test",
  cookie = null,
  userId = null,
} = {}) {
  const calls = { db: [], registrations: [], cookies: [], abandons: [] };
  const query = {
    select: () => query,
    eq: (column, value) => {
      calls.db.push([column, value]);
      return query;
    },
    maybeSingle: async () => ({ data: row, error: null }),
  };
  const modules = {
    "next/headers": {
      cookies: async () => ({
        get: (name) =>
          name === "booking_kcp_checkout" && cookie
            ? { value: cookie }
            : undefined,
        set: (name, value, options) => {
          calls.cookies.push({ name, value, options });
        },
      }),
    },
    "@/lib/payments/kcp": {
      registerKcpLitePay: async (registration) => {
        calls.registrations.push(registration);
        return result;
      },
    },
    "@/lib/site-origin": {
      publicAbsoluteOrigin: () => null,
      productionOrigin: "https://angelsaju.com",
    },
    "@/lib/supabase/admin": {
      createAdminClient: () => ({
        from: (table) => {
          assert.equal(table, "reservations");
          return query;
        },
      }),
    },
    "@/lib/supabase/server": {
      createClient: async () => ({
        auth: {
          getClaims: async () =>
            userId
              ? { data: { claims: { sub: userId } }, error: null }
              : {
                  data: { claims: null },
                  error: { name: "AuthSessionMissingError" },
                },
        },
      }),
    },
    "@/lib/reservations/kcp-reservation": {
      configuredKcpReservationMethod: () =>
        mode === "test" ? "kcp_test" : mode === "live" ? "kcp_live" : null,
      createKcpReservation: async () => {
        throw new Error("예약 생성은 이 검사에서 호출하지 않습니다.");
      },
      abandonKcpReservation: async (input) => {
        calls.abandons.push(input);
        return true;
      },
    },
    "@/components/ai-saju/pay/payment-id": {
      kcpFailureMessages: {
        cancelled: "결제를 취소했어요.",
        approve_failed:
          "카드 결제를 승인하지 못했어요. 결제 내역을 확인해 주세요.",
        amount_mismatch: "결제 금액이 주문과 달라요. 고객센터에 문의해 주세요.",
        save_failed:
          "결제 결과를 저장하지 못했어요. 다시 결제하기 전에 고객센터에 문의해 주세요.",
        invalid: "결제 정보를 확인하지 못했어요.",
      },
    },
  };
  const exports = {};
  new Function("require", "exports", "process", compiled)(
    (name) => {
      assert.ok(Object.hasOwn(modules, name), name);
      return modules[name];
    },
    exports,
    { env: { KCP_ENV: mode, NODE_ENV: "test" } },
  );
  return { ...exports, calls };
}

for (const [label, row] of [
  ["없는 예약", null],
  ["이미 확정된 예약", { ...checkoutRow, status: "confirmed" }],
  [
    "결제 시간이 지난 예약",
    { ...checkoutRow, kcp_hold_until: "2000-01-01T00:00:00.000Z" },
  ],
]) {
  test(`${label}은 거래등록하지 않고 쿠키를 심지 않는다`, async () => {
    const { startBookingKcpCheckout, calls } = fixture({ row });
    const checkout = await startBookingKcpCheckout({
      reservationId,
      device: "web",
      amount: 1,
    });
    assert.equal(checkout.ok, false);
    assert.deepEqual(calls.registrations, []);
    assert.deepEqual(calls.cookies, []);
  });
}

test("저장된 금액과 상품명으로 등록하고 예약 쿠키를 심는다", async () => {
  const { startBookingKcpCheckout, calls } = fixture();
  assert.deepEqual(
    await startBookingKcpCheckout({
      reservationId,
      device: "mobile",
      amount: 1,
      productName: "손님 입력",
    }),
    {
      ok: true,
      payUrl,
      fields: {
        approval_key: "fixture-approval",
        ordr_idxx: orderNo,
        shop_user_id: orderNo,
      },
    },
  );
  assert.deepEqual(calls.registrations, [
    {
      orderNo,
      amount: checkoutRow.price,
      productName: checkoutRow.product_name,
      payMethod: "CARD",
      regType: "mobile",
      returnUrl: "https://angelsaju.com/api/kcp/return",
      failUrl: `https://angelsaju.com/booking/pay/return?order=${reservationId}&result=failed&code=approve_failed`,
    },
  ]);
  assert.deepEqual(calls.cookies, [
    {
      name: "booking_kcp_checkout",
      value: reservationId,
      options: {
        httpOnly: true,
        sameSite: "lax",
        secure: false,
        path: "/",
        maxAge: 20 * 60,
      },
    },
  ]);
});

test("거래등록에 실패하면 쿠키를 심지 않는다", async () => {
  const { startBookingKcpCheckout, calls } = fixture({
    result: { ok: false, code: "config" },
  });
  assert.deepEqual(
    await startBookingKcpCheckout({ reservationId, device: "web" }),
    {
      ok: false,
      message: "결제창을 열지 못했어요. 잠시 뒤 다시 시도해 주세요.",
    },
  );
  assert.deepEqual(calls.cookies, []);
});

test("KCP 설정이 없으면 예약을 읽지 않는다", async () => {
  const { startBookingKcpCheckout, calls } = fixture({ mode: "" });
  assert.equal(
    (await startBookingKcpCheckout({ reservationId, device: "web" })).ok,
    false,
  );
  assert.deepEqual(calls.db, []);
});

test("복귀 화면은 쿠키가 같은 예약만 자세히 보여주고 실패일 때만 대기를 취소한다", async () => {
  const paid = fixture({ row: returnRow, cookie: reservationId });
  assert.deepEqual(
    await paid.readBookingKcpReturn({
      orderId: reservationId,
      result: "paid",
      code: null,
    }),
    {
      outcome: "paid",
      failureCode: null,
      testPayment: true,
      reservation: shown,
    },
  );
  assert.deepEqual(paid.calls.abandons, []);

  const stranger = fixture({
    row: returnRow,
    cookie: "40000000-0000-4000-8000-000000000099",
  });
  assert.deepEqual(
    await stranger.readBookingKcpReturn({
      orderId: reservationId,
      result: "failed",
      code: "cancelled",
    }),
    {
      outcome: "failed",
      failureCode: "cancelled",
      testPayment: false,
      reservation: null,
    },
  );
  assert.deepEqual(stranger.calls.abandons, []);

  const owner = fixture({
    row: { ...returnRow, payment_method: "kcp_live" },
    userId: memberId,
  });
  assert.deepEqual(
    await owner.readBookingKcpReturn({
      orderId: reservationId.toUpperCase(),
      result: "failed",
      code: "approve_failed",
    }),
    {
      outcome: "failed",
      failureCode: "approve_failed",
      testPayment: false,
      reservation: shown,
    },
  );
  assert.deepEqual(owner.calls.abandons, []);

  const failed = fixture({ row: returnRow, cookie: reservationId });
  assert.equal(
    (
      await failed.readBookingKcpReturn({
        orderId: reservationId,
        result: "failed",
        code: "save_failed",
      })
    ).reservation?.reservationNumber,
    shown.reservationNumber,
  );
  assert.deepEqual(failed.calls.abandons, [{ orderNo }]);

  const missing = fixture({ row: null, cookie: reservationId });
  const hidden = await missing.readBookingKcpReturn({
    orderId: reservationId,
    result: "failed",
    code: "amount_mismatch",
  });
  assert.equal(hidden.reservation, null);
  assert.equal(hidden.testPayment, false);
  assert.deepEqual(missing.calls.abandons, [{ orderNo }]);
});

test("예약 화면은 카드가 꺼져 있으면 무통장 문구를 유지한다", () => {
  const form = read("../components/booking/booking-form.tsx");
  const complete = read("../components/booking/booking-complete.tsx");
  const page = read("../app/(site)/booking/pay/return/page.tsx");
  assert.equal(form.includes("카드결제"), false);
  assert.equal(form.includes("카드 결제"), false);
  assert.match(form, /결제창에서 20분 안에 결제를 끝내 주세요/);
  assert.match(form, /createKcpReservation\(body\)/);
  assert.match(form, /startBookingKcpCheckout\(/);
  assert.match(
    form,
    /예약 후 \{bookingConfig\.depositHours\}시간 안에 입금해 주세요\. 입금\n\s+확인 후 확정돼요\./,
  );
  assert.equal(form.split("createReservation(").length - 1, 1);
  assert.equal(form.includes("requestSubmit"), false);
  assert.match(complete, /account=\{reservation\.bank\}/);
  assert.match(complete, /테스트 결제 · 실제 청구 없음/);
  assert.match(complete, /href="\/booking\/lookup"/);
  assert.match(page, /readBookingKcpReturn/);
});
