import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const ts = createRequire(import.meta.url)("typescript");
const source = readFileSync(
  new URL("../lib/ai-saju/kcp-checkout-actions.ts", import.meta.url),
  "utf8",
);
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;

const orderId = "40000000-0000-4000-8000-000000000001";
const requestKey = "40000000-0000-4000-8000-000000000002";
const orderNo = `r${orderId.replaceAll("-", "")}`;
const order = {
  payment_method: "kcp_test",
  payment_status: "pending",
  payment_id: orderNo,
  amount: 39800,
  product_name: "모형 결과지",
  user_id: null,
};
const payUrl = "https://test-brpay.kcp.co.kr/mock";
const checkoutFields = {
  site_cd: "T0000",
  ordr_idxx: orderNo,
  good_mny: String(order.amount),
  good_name: order.product_name,
  currency: "410",
  pay_method: "CARD",
  approval_key: "fixture-approval",
  Ret_URL: "https://angelsaju.com/api/kcp/return",
  PayUrl: payUrl,
  shop_name: "쪽집게천사",
};

function fixture({
  row = order,
  result = {
    ok: true,
    payUrl,
    approvalKey: "fixture-approval",
    fields: checkoutFields,
  },
  hasCheckout = true,
  hasAccess = false,
  userId = null,
  mode = "test",
} = {}) {
  const calls = { db: [], registrations: [] };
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
          hasCheckout && name === `saju_kcp_checkout_${orderId}`
            ? { value: requestKey }
            : undefined,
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
          assert.equal(table, "saju_orders");
          return query;
        },
      }),
    },
    "./access": { hasSajuAccess: async () => hasAccess },
    "./feature": { isAiSajuEnabled: () => true },
    "./order-actions": {},
    "./report-view": {
      getSajuSessionUserId: async () => userId,
      canAccessSajuOrder: (data, id, cookie) =>
        cookie || Boolean(id && data.user_id === id),
      readSajuReportPayment: (data) =>
        data.payment_status === "paid"
          ? { ok: true, paymentMethod: data.payment_method }
          : { ok: false },
    },
  };
  const exports = {};
  new Function("require", "exports", "process", compiled)(
    (name) => {
      assert.ok(Object.hasOwn(modules, name), name);
      return modules[name];
    },
    exports,
    { env: { KCP_ENV: mode } },
  );
  return { ...exports, calls };
}

for (const [label, row] of [
  ["없는 주문", null],
  ["결제 완료 주문", { ...order, payment_status: "paid" }],
  ["무통장 주문", { ...order, payment_method: "bank_transfer" }],
  ["다른 환경 카드 주문", { ...order, payment_method: "kcp_live" }],
  ["상점 주문번호가 맞지 않는 주문", { ...order, payment_id: "r123" }],
]) {
  test(`${label}은 거래등록하지 않는다`, async () => {
    const { startSajuKcpCheckout, calls } = fixture({ row });
    const checkout = await startSajuKcpCheckout({ orderId, device: "web" });
    assert.equal(checkout.ok, false);
    assert.deepEqual(calls.registrations, []);
  });
}

test("비어 있거나 잘못된 KCP_ENV는 카드 선택을 열지 않는다", async () => {
  for (const mode of ["", "other"]) {
    const { getSajuKcpCheckoutMethod, startSajuKcpCheckout, calls } = fixture({
      mode,
    });
    assert.equal(await getSajuKcpCheckoutMethod(), null);
    assert.equal(
      (await startSajuKcpCheckout({ orderId, device: "web" })).ok,
      false,
    );
    assert.deepEqual(calls.db, []);
  }
});

test("주문 UUID만으로는 다른 손님의 거래를 등록할 수 없다", async () => {
  const { startSajuKcpCheckout, calls } = fixture({ hasCheckout: false });
  assert.equal(
    (await startSajuKcpCheckout({ orderId, device: "web" })).ok,
    false,
  );
  assert.deepEqual(calls.db, []);
  assert.deepEqual(calls.registrations, []);
});

test("회원 주문은 결제 시작 쿠키가 있어도 본인 세션으로만 거래등록한다", async () => {
  const ownerId = "40000000-0000-4000-8000-000000000003";
  const row = { ...order, user_id: ownerId };
  for (const userId of [null, requestKey, ownerId]) {
    const { startSajuKcpCheckout, calls } = fixture({ row, userId });
    const result = await startSajuKcpCheckout({ orderId, device: "web" });
    assert.equal(result.ok, userId === ownerId);
    assert.equal(calls.registrations.length, userId === ownerId ? 1 : 0);
    if (result.ok) assert.equal(result.fields.shop_user_id, ownerId);
  }
});

test("저장된 금액과 상점 주문번호로 등록하고 결제창 필드만 반환한다", async () => {
  const { startSajuKcpCheckout, calls } = fixture();
  assert.deepEqual(
    await startSajuKcpCheckout({
      orderId,
      device: "mobile",
      amount: 1,
      orderNo: "손님 입력",
    }),
    {
      ok: true,
      payUrl,
      fields: {
        ...checkoutFields,
        shop_user_id: orderNo,
      },
    },
  );
  assert.deepEqual(calls.db, [
    ["id", orderId],
    ["request_key", requestKey],
  ]);
  assert.deepEqual(calls.registrations, [
    {
      orderNo: checkoutFields.ordr_idxx,
      amount: Number(checkoutFields.good_mny),
      productName: checkoutFields.good_name,
      payMethod: checkoutFields.pay_method,
      regType: "mobile",
      returnUrl: checkoutFields.Ret_URL,
      failUrl: `https://angelsaju.com/ai-saju/pay/return?order=${orderId}&result=failed&code=approve_failed`,
    },
  ]);
});

test("거래등록 실패는 결제창이나 결제사 오류 원문을 반환하지 않는다", async () => {
  const { startSajuKcpCheckout, calls } = fixture({
    result: { ok: false, code: "network", message: "내부 오류 원문" },
  });
  assert.deepEqual(await startSajuKcpCheckout({ orderId, device: "web" }), {
    ok: false,
    message: "카드 결제창을 열지 못했어요. 잠시 뒤 다시 시도해 주세요.",
  });
  assert.equal(calls.registrations.length, 1);
});

test("성공 복귀의 결제 방식은 열람 권한이 있는 KCP 결제 완료 주문에서만 반환한다", async () => {
  for (const paymentMethod of ["kcp_test", "kcp_live"]) {
    const row = {
      ...order,
      payment_method: paymentMethod,
      payment_status: "paid",
    };
    const guest = fixture({ row });
    assert.equal(await guest.readSajuKcpPaidMethod(orderId), null);
    assert.deepEqual(guest.calls.db, []);
    assert.equal(
      await fixture({ row, hasAccess: true }).readSajuKcpPaidMethod(orderId),
      paymentMethod,
    );
    assert.equal(
      await fixture({
        row: { ...row, user_id: requestKey },
        userId: requestKey,
      }).readSajuKcpPaidMethod(orderId),
      paymentMethod,
    );
  }
  for (const row of [
    order,
    { ...order, payment_status: "paid", payment_method: "bank_transfer" },
  ]) {
    assert.equal(
      await fixture({ row, hasAccess: true }).readSajuKcpPaidMethod(orderId),
      null,
    );
  }
});
