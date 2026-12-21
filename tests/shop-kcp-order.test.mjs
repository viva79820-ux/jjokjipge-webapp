import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";
import { loadTypeScriptModule } from "../scripts/ai-eval/load-ts.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const source = readFileSync(
  new URL("../lib/orders/kcp-order.ts", import.meta.url),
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
const realModule = (path) => loadTypeScriptModule(`${root}${path}`, root);
const rules = realModule("lib/orders/rules.ts");
const products = realModule("lib/products/rules.ts");
const config = realModule("lib/order-config.ts");
const requestKey = "30000000-0000-4000-8000-000000000001";
const productId = "20000000-0000-4000-8000-000000000001";
const userId = "10000000-0000-4000-8000-000000000001";
const orderId = "50000000-0000-4000-8000-000000000001";
const orderNo = "O-20261218-0001";
const kcpOrderNo = `s${orderId.replaceAll("-", "")}`;
const row = {
  order_id: orderId,
  order_number: orderNo,
  kcp_order_no: kcpOrderNo,
  total_amount: "61000.0",
  order_status: "pending_payment",
  replayed: false,
};

function harness(
  t,
  {
    env = "test",
    subject = userId,
    authError = null,
    productName = "테스트 상품",
    rpc,
  } = {},
) {
  const previous = process.env.KCP_ENV;
  if (env === null) delete process.env.KCP_ENV;
  else process.env.KCP_ENV = env;
  t.after(() => {
    if (previous === undefined) delete process.env.KCP_ENV;
    else process.env.KCP_ENV = previous;
  });
  const calls = [];
  const reads = [];
  const cookies = [];
  const modules = {
    "server-only": {},
    "@/lib/order-config": config,
    "@/lib/payments/kcp-checkout-access": {
      setKcpCheckoutCookie: async (kind, id) => cookies.push({ kind, id }),
    },
    "@/lib/products/rules": products,
    "./rules": rules,
    "@/lib/supabase/admin": {
      createAdminClient: () => ({
        async rpc(name, args) {
          calls.push({ name, args });
          return rpc ? rpc(name, args) : { data: [row], error: null };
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
              return { data: { product_name: productName }, error: null };
            },
          };
        },
      }),
    },
    "@/lib/supabase/server": {
      createClient: async () => ({
        auth: {
          getClaims: async () => ({
            data: subject ? { claims: { sub: subject } } : null,
            error: authError,
          }),
        },
      }),
    },
  };
  const exports = {};
  compile((name) => {
    assert.ok(Object.hasOwn(modules, name), name);
    return modules[name];
  }, exports);
  return { ...exports, calls, reads, cookies };
}

function form(patch = {}) {
  const data = new FormData();
  for (const [name, value] of Object.entries({
    requestKey,
    items: JSON.stringify([{ id: productId, quantity: 2 }]),
    name: "테스트 구매자",
    email: " TEST@example.invalid ",
    phone: "01012345678",
    privacyConsent: "on",
    shippingMode: "shipping",
    postalCode: "41911",
    addressLine1: "테스트 주소",
    addressLine2: "",
    ...patch,
  })) {
    data.set(name, value);
  }
  return data;
}

function consultForm(patch = {}) {
  return form({
    shippingMode: "no-shipping",
    calendar: "solar",
    birthYear: "2000",
    birthMonth: "02",
    birthDay: "29",
    birthTimeUnknown: "on",
    gender: "female",
    question: "  진로가 궁금해요. ",
    consultConsent: "on",
    withdrawalAcknowledgment: "true",
    ...patch,
  });
}

test("배송 카드 주문은 서비스 RPC 한 번과 DB 총액을 사용한다", async (t) => {
  const { createShopKcpOrder, calls, reads } = harness(t);
  const result = await createShopKcpOrder(
    form({
      amount: "1",
      total: "1",
      shippingFee: "1",
      paymentMethod: "kcp_live",
      productName: "다른 상품",
      userId: "다른 사용자",
    }),
  );
  assert.deepEqual(result, {
    ok: true,
    orderId,
    orderNumber: orderNo,
    orderNo: kcpOrderNo,
    amount: 61000,
    productName: "테스트 상품",
  });
  assert.deepEqual(calls, [
    {
      name: "create_shop_kcp_order",
      args: {
        p_request_key: requestKey,
        p_user_id: userId,
        p_customer_name: "테스트 구매자",
        p_customer_phone: "010-1234-5678",
        p_customer_email: "test@example.invalid",
        p_postal_code: "41911",
        p_address_line1: "테스트 주소",
        p_address_line2: null,
        p_shipping_fee: 0,
        p_items: [{ product_id: productId, quantity: 2 }],
        p_payment_method: "kcp_test",
      },
    },
  ]);
  assert.deepEqual(reads, [
    {
      table: "order_items",
      columns: "product_name",
      filters: [
        ["order_id", orderId],
        ["line_no", 1],
      ],
    },
  ]);
});

test("비회원 타로 상담 주문은 주소 없이 검증된 상담 정보만 보내며 live 수단을 쓴다", async (t) => {
  const { createShopKcpOrder, calls, cookies } = harness(t, {
    env: "live",
    subject: null,
    authError: { name: "AuthSessionMissingError" },
    productName: "타로 상담",
    rpc: () => ({ data: [{ ...row, total_amount: 39000 }], error: null }),
  });
  const result = await createShopKcpOrder(consultForm());
  assert.deepEqual(result, {
    ok: true,
    orderId,
    orderNumber: orderNo,
    orderNo: kcpOrderNo,
    amount: 39000,
    productName: "타로 상담",
  });
  assert.deepEqual(cookies, [{ kind: "shop", id: orderId }]);
  assert.deepEqual(calls, [
    {
      name: "create_shop_kcp_consult_order",
      args: {
        p_request_key: requestKey,
        p_user_id: null,
        p_customer_name: "테스트 구매자",
        p_customer_phone: "010-1234-5678",
        p_customer_email: "test@example.invalid",
        p_postal_code: null,
        p_address_line1: null,
        p_address_line2: null,
        p_shipping_fee: 0,
        p_items: [{ product_id: productId, quantity: 2 }],
        p_payment_method: "kcp_live",
        p_birth_date: "2000-02-29",
        p_calendar: "solar",
        p_birth_time: null,
        p_gender: "female",
        p_question: "진로가 궁금해요.",
      },
    },
  ]);
});

test("같은 요청 키의 카드 대기는 재사용하고 결제된 주문은 다시 열지 않는다", async (t) => {
  let orderStatus = "pending_payment";
  let replayed = false;
  const { createShopKcpOrder, calls, reads } = harness(t, {
    rpc: () => ({
      data: [{ ...row, order_status: orderStatus, replayed }],
      error: null,
    }),
  });
  const created = await createShopKcpOrder(form());
  assert.equal(created.ok, true);
  replayed = true;
  assert.deepEqual(await createShopKcpOrder(form()), created);
  orderStatus = "payment_confirmed";
  const paid = await createShopKcpOrder(form());
  assert.deepEqual(Object.keys(paid).sort(), ["error", "ok"]);
  assert.equal(paid.ok, false);
  orderStatus = "cancelled";
  assert.equal((await createShopKcpOrder(form())).ok, false);
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(reads.length, 2);
});

test("배송 주소·상담 동의·장바구니 오류는 RPC 전에 멈춘다", async (t) => {
  const { createShopKcpOrder, calls } = harness(t);
  assert.match(
    (await createShopKcpOrder(form({ postalCode: "" }))).error,
    /우편번호/,
  );
  assert.match(
    (await createShopKcpOrder(form({ items: "[]" }))).error,
    /장바구니/,
  );
  assert.match(
    (await createShopKcpOrder(consultForm({ consultConsent: "off" }))).error,
    /상담 정보 수집·이용/,
  );
  assert.match(
    (
      await createShopKcpOrder(
        consultForm({ withdrawalAcknowledgment: "false" }),
      )
    ).error,
    /청약철회 제한/,
  );
  assert.equal(
    (await createShopKcpOrder(form({ shippingMode: "mixed" }))).ok,
    false,
  );
  assert.equal(calls.length, 0);
});

test("KCP 환경이 없으면 주문을 만들지 않는다", async (t) => {
  const disabled = harness(t, { env: null });
  const result = await disabled.createShopKcpOrder(form());
  assert.deepEqual(result, {
    ok: false,
    error: "카드 결제가 아직 준비되지 않았어요.",
  });
  assert.equal(disabled.calls.length, 0);
});

test("회원 인증 검사에 실패하면 비회원으로 주문을 만들지 않는다", async (t) => {
  const authFailed = harness(t, {
    authError: { name: "AuthRetryableFetchError" },
  });
  assert.equal((await authFailed.createShopKcpOrder(form())).ok, false);
  assert.equal(authFailed.calls.length, 0);
});

test("여러 상품의 결제창 이름은 첫 주문 상품의 저장값과 상품 종류 수를 사용한다", async (t) => {
  const { createShopKcpOrder } = harness(t);
  const order = await createShopKcpOrder(
    form({
      items: JSON.stringify([
        { id: productId, quantity: 2 },
        { id: "20000000-0000-4000-8000-000000000002", quantity: 1 },
      ]),
    }),
  );
  assert.equal(order.productName, "테스트 상품 외 1종");
});

test("DB가 거절한 상품이나 중복 주문 정보를 성공으로 반환하지 않는다", async (t) => {
  let message = "ORDER_PRODUCT_SOLD_OUT";
  const { createShopKcpOrder } = harness(t, {
    rpc: () => ({ data: null, error: { code: "P0001", message } }),
  });
  assert.match((await createShopKcpOrder(form())).error, /품절/);
  message = "ORDER_IDEMPOTENCY_CONFLICT";
  assert.match((await createShopKcpOrder(form())).error, /이미 처리한 주문/);
});

test("0원·소수 금액·잘못 연결된 상점 주문번호·빈 응답은 실패한다", async (t) => {
  let data;
  const { createShopKcpOrder } = harness(t, {
    rpc: () => ({ data, error: null }),
  });
  for (data of [
    [{ ...row, total_amount: 0 }],
    [{ ...row, total_amount: "61000.01" }],
    [{ ...row, total_amount: "9007199254740992" }],
    [{ ...row, kcp_order_no: `s${requestKey.replaceAll("-", "")}` }],
    [],
  ]) {
    assert.equal((await createShopKcpOrder(form())).ok, false);
  }
});
