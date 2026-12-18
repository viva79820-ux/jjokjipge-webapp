import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const ts = createRequire(import.meta.url)("typescript");
const source = readFileSync(
  new URL("../lib/orders/kcp-checkout.ts", import.meta.url),
  "utf8",
);
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;

const orderId = "40000000-0000-4000-8000-000000000001";
const memberId = "40000000-0000-4000-8000-000000000002";
const orderNo = `s${orderId.replaceAll("-", "")}`;
const pending = {
  payment_method: "kcp_test",
  status: "pending_payment",
  kcp_order_no: orderNo,
  total: "15000.00",
  user_id: null,
};
const paid = {
  order_no: "O-20261218-0001",
  user_id: null,
  status: "payment_confirmed",
  payment_method: "kcp_test",
  total: 15000,
  subtotal: 12000,
  shipping_fee: 3000,
  requires_shipping: true,
};
const items = [{ product_name: "모형 부적" }];
const payUrl = "https://test-brpay.kcp.co.kr/mock";
const failureMessages = {
  cancelled: "결제를 취소했어요.",
  approve_failed: "카드 결제를 승인하지 못했어요. 결제 내역을 확인해 주세요.",
  amount_mismatch: "결제 금액이 주문과 달라요. 고객센터에 문의해 주세요.",
  save_failed:
    "결제 결과를 저장하지 못했어요. 다시 결제하기 전에 고객센터에 문의해 주세요.",
  invalid: "결제 정보를 확인하지 못했어요.",
};

function fixture({
  row = pending,
  itemRows = items,
  result = { ok: true, payUrl, approvalKey: "fixture-approval" },
  userId = null,
  checkoutId = undefined,
  readError = false,
  mode = "test",
} = {}) {
  const calls = {
    db: [],
    selects: [],
    registrations: [],
    sets: [],
    abandon: [],
    created: [],
  };
  function query(table) {
    const builder = {
      select: (columns) => {
        calls.selects.push([table, columns]);
        return builder;
      },
      eq: (column, value) => {
        calls.db.push([table, column, value]);
        return builder;
      },
      order: () => builder,
      maybeSingle: async () =>
        readError
          ? { data: null, error: { message: "db" } }
          : { data: row, error: null },
      then: (resolve, reject) =>
        Promise.resolve(
          readError
            ? { data: null, error: { message: "db" } }
            : { data: itemRows, error: null },
        ).then(resolve, reject),
    };
    return builder;
  }
  const modules = {
    "next/headers": {
      cookies: async () => ({
        get: (name) =>
          name === "shop_kcp_checkout" && checkoutId
            ? { value: checkoutId }
            : undefined,
        set: (name, value, options) =>
          calls.sets.push({ name, value, options }),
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
          assert.ok(table === "orders" || table === "order_items", table);
          return query(table);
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
                  data: null,
                  error: { name: "AuthSessionMissingError" },
                },
        },
      }),
    },
    "./kcp-confirm": {
      abandonShopKcpOrder: async (input) => {
        calls.abandon.push(input);
        return true;
      },
    },
    "./kcp-order": {
      createShopKcpOrder: async (form) => {
        calls.created.push(form);
        return { ok: false, error: "stub" };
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
    { env: { KCP_ENV: mode } },
  );
  return { ...exports, calls };
}

for (const [label, row] of [
  ["없는 주문", null],
  ["이미 결제된 주문", { ...pending, status: "payment_confirmed" }],
  [
    "무통장 주문",
    { ...pending, payment_method: "bank_transfer", kcp_order_no: null },
  ],
]) {
  test(`${label}은 거래등록하지 않고 쿠키를 심지 않는다`, async () => {
    const { startShopKcpCheckout, calls } = fixture({ row });
    const checkout = await startShopKcpCheckout({
      orderId,
      device: "web",
      amount: 1,
    });
    assert.equal(checkout.ok, false);
    assert.deepEqual(calls.registrations, []);
    assert.deepEqual(calls.sets, []);
  });
}

test("KCP_ENV가 없으면 카드 결제창을 열지 않는다", async () => {
  for (const mode of ["", "other"]) {
    const { getShopKcpCheckoutMethod, startShopKcpCheckout, calls } = fixture({
      mode,
    });
    assert.equal(await getShopKcpCheckoutMethod(), null);
    assert.equal(
      (await startShopKcpCheckout({ orderId, device: "web" })).ok,
      false,
    );
    assert.deepEqual(calls.db, []);
    assert.deepEqual(calls.sets, []);
  }
});

test("다른 회원의 대기 주문은 거래등록하지 않는다", async () => {
  const { startShopKcpCheckout, calls } = fixture({
    row: { ...pending, user_id: memberId },
  });
  assert.equal(
    (await startShopKcpCheckout({ orderId, device: "web" })).ok,
    false,
  );
  assert.deepEqual(calls.registrations, []);
  assert.deepEqual(calls.sets, []);
});

test("저장된 금액으로 등록하고 주문 id 쿠키를 심는다", async () => {
  const { startShopKcpCheckout, calls } = fixture();
  assert.deepEqual(
    await startShopKcpCheckout({
      orderId,
      device: "mobile",
      amount: 1,
      orderNo: "손님 입력",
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
      amount: 15000,
      productName: "모형 부적",
      payMethod: "CARD",
      regType: "mobile",
      returnUrl: "https://angelsaju.com/api/kcp/return",
      failUrl: `https://angelsaju.com/shop/order/pay/return?order=${orderId}&result=failed&code=approve_failed`,
    },
  ]);
  assert.deepEqual(calls.sets, [
    {
      name: "shop_kcp_checkout",
      value: orderId,
      options: {
        httpOnly: true,
        sameSite: "lax",
        secure: false,
        path: "/shop",
        maxAge: 15 * 60,
      },
    },
  ]);
  assert.equal(
    calls.selects.some(([, columns]) => String(columns).includes("customer_")),
    false,
  );
});

test("거래등록에 실패하면 쿠키를 심지 않는다", async () => {
  const { startShopKcpCheckout, calls } = fixture({
    result: { ok: false, code: "network", message: "내부 오류 원문" },
  });
  assert.deepEqual(await startShopKcpCheckout({ orderId, device: "web" }), {
    ok: false,
    message: "카드 결제창을 열지 못했어요. 잠시 뒤 다시 시도해 주세요.",
  });
  assert.deepEqual(calls.sets, []);
});

test("카드 주문 생성은 기존 함수로 넘긴다", async () => {
  const form = new FormData();
  const { createShopKcpOrder, calls } = fixture();
  assert.deepEqual(await createShopKcpOrder(form), {
    ok: false,
    error: "stub",
  });
  assert.equal(calls.created[0], form);
});

test("쿠키가 맞은 결제 완료만 주문 내용을 보여주고 포기는 하지 않는다", async () => {
  for (const paymentMethod of ["kcp_test", "kcp_live"]) {
    const { readShopKcpPayReturn, calls } = fixture({
      row: { ...paid, payment_method: paymentMethod },
      checkoutId: orderId,
    });
    const view = await readShopKcpPayReturn({
      order: orderId,
      result: "paid",
    });
    assert.equal(view.result, "paid");
    assert.equal(view.receipt.orderNo, paid.order_no);
    assert.equal(view.receipt.total, 15000);
    assert.equal(view.receipt.testPayment, paymentMethod === "kcp_test");
    assert.equal(JSON.stringify(view).includes("실제 청구 없음"), false);
    assert.deepEqual(calls.abandon, []);
  }
});

test("쿠키가 달라도 회원 본인 주문은 보여주고 실패여도 포기하지 않는다", async () => {
  const { readShopKcpPayReturn, calls } = fixture({
    row: { ...paid, user_id: memberId },
    userId: memberId,
    checkoutId: "40000000-0000-4000-8000-000000000099",
  });
  const view = await readShopKcpPayReturn({
    order: orderId,
    result: "failed",
    code: "cancelled",
  });
  assert.equal(view.receipt.orderNo, paid.order_no);
  assert.equal(view.message, failureMessages.cancelled);
  assert.deepEqual(calls.abandon, []);
});

test("쿠키도 회원도 아니면 주문번호 없이 안내하고 포기하지 않는다", async () => {
  const { readShopKcpPayReturn, calls } = fixture({
    row: { ...paid, user_id: memberId },
    checkoutId: "40000000-0000-4000-8000-000000000099",
  });
  const view = await readShopKcpPayReturn({
    order: orderId,
    result: "paid",
  });
  assert.equal(view.receipt, null);
  assert.equal(view.message.includes(paid.order_no), false);
  assert.equal(view.message, "주문 내용은 이 화면에서 확인할 수 없어요.");
  assert.deepEqual(calls.abandon, []);
});

test("실패이고 쿠키가 맞으면 그 대기 주문만 포기한다", async () => {
  const { readShopKcpPayReturn, calls } = fixture({
    row: { ...paid, status: "pending_payment" },
    checkoutId: orderId,
  });
  const view = await readShopKcpPayReturn({
    order: orderId,
    result: "failed",
    code: "cancelled",
  });
  assert.equal(view.message, failureMessages.cancelled);
  assert.equal(view.receipt.orderNo, paid.order_no);
  assert.equal(view.receipt.testPayment, true);
  assert.deepEqual(calls.abandon, [{ orderNo }]);
  assert.equal(
    calls.selects.some(([, columns]) => String(columns).includes("customer_")),
    false,
  );
});

test("쿠키가 없는 실패 코드는 문구만 바꾸고 포기하지 않는다", async () => {
  for (const [code, message] of Object.entries(failureMessages)) {
    const { readShopKcpPayReturn, calls } = fixture({ row: paid });
    const view = await readShopKcpPayReturn({
      order: orderId,
      result: "failed",
      code,
    });
    assert.equal(view.receipt, null);
    assert.match(
      view.message,
      new RegExp(message.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
    );
    assert.match(view.message, /주문 내용은 이 화면에서 확인할 수 없어요/);
    assert.deepEqual(calls.abandon, []);
  }
  const unknown = fixture({ row: paid });
  const view = await unknown.readShopKcpPayReturn({
    order: orderId,
    result: "failed",
    code: "other",
  });
  assert.match(view.message, /결제 정보를 확인하지 못했어요/);
  assert.deepEqual(unknown.calls.abandon, []);
});

test("주문 id가 없거나 결과값이 아니면 포기하지 않는다", async () => {
  const { readShopKcpPayReturn, calls } = fixture({ checkoutId: orderId });
  assert.equal(
    (await readShopKcpPayReturn({ result: "failed", code: "cancelled" }))
      .result,
    "unknown",
  );
  assert.equal(
    (await readShopKcpPayReturn({ order: orderId, result: "pending" })).result,
    "unknown",
  );
  assert.deepEqual(calls.abandon, []);
  assert.deepEqual(calls.db, []);
});
