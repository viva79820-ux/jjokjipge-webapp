import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const root = new URL("../", import.meta.url);
const productId = "20000000-0000-4000-8000-000000000001";
const requestKey = "30000000-0000-4000-8000-000000000001";
const userId = "10000000-0000-4000-8000-000000000002";
const orderNo = "O-20261125-0001";
const underageMessage =
  "만 14세 미만은 법정대리인 동의가 필요해 온라인으로 주문할 수 없어요. 매장으로 문의해 주세요.";

function load(file, adapters = {}) {
  const exports = {};
  new Function(
    "require",
    "exports",
    ts.transpileModule(readFileSync(new URL(file, root), "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
  )((name) => {
    assert.ok(name in adapters, `${file}: ${name}`);
    return adapters[name];
  }, exports);
  return exports;
}

const reservationRules = load("lib/reservations/rules.ts");
const productRules = load("lib/products/rules.ts");
const orderConfig = {
  orderConfig: {
    maxLines: 30,
    maxQuantity: 99,
    shippingFee: 0,
  },
};
const types = {};
const lunarLibrary = { "lunar-javascript": require("lunar-javascript") };
const sajuCharacters = load("lib/saju/characters.ts");
const saju = load("lib/saju/calculate.ts", {
  ...lunarLibrary,
  "./characters": sajuCharacters,
  "./pillars": load("lib/saju/pillars.ts", { "./characters": sajuCharacters }),
  "./seoul-time": load("lib/saju/seoul-time.ts"),
  "./solar-terms": load("lib/saju/solar-terms.ts", lunarLibrary),
});
const rules = load("lib/orders/rules.ts", {
  "@/lib/booking-time": load("lib/booking-time.ts", {
    "@/lib/booking-config": load("lib/booking-config.ts"),
  }),
  "@/lib/order-config": orderConfig,
  "@/lib/reservations/rules": reservationRules,
  "@/lib/saju/calculate": saju,
  "./types": types,
});

function validForm(patch = {}) {
  const values = {
    requestKey,
    items: JSON.stringify([{ id: productId, quantity: 2 }]),
    name: "주문자",
    phone: "010-1234-5678",
    email: "BUYER@example.invalid",
    postalCode: "41911",
    addressLine1: "대구광역시 중구 테스트로 1",
    addressLine2: "테스트 101호",
    privacyConsent: "on",
    ...patch,
  };
  const form = new FormData();
  for (const [key, value] of Object.entries(values))
    form.set(key, String(value));
  return form;
}

function consultForm(patch = {}) {
  const form = validForm({
    shippingMode: "no-shipping",
    birthYear: "2000",
    birthMonth: "2",
    birthDay: "29",
    calendar: "solar",
    birthHour: "0",
    birthMinute: "05",
    gender: "female",
    question: "  진로가 궁금해요.\r\n무엇부터 준비할까요?  ",
    consultConsent: "on",
    withdrawalAcknowledgment: "true",
    ...patch,
  });
  for (const name of ["postalCode", "addressLine1", "addressLine2"])
    form.delete(name);
  return form;
}

function harness({
  subject = userId,
  result,
  error = null,
  rpcImpl,
  products,
  existing = () => null,
} = {}) {
  const calls = [];
  const reads = [];
  const defaultResult = [
    {
      order_number: orderNo,
      subtotal_amount: "24000",
      shipping_fee_amount: "0",
      total_amount: "24000",
      order_status: "pending_payment",
      replayed: false,
    },
  ];
  const actions = load("lib/orders/actions.ts", {
    "@/lib/email/notify-admin": { scheduleAdminNotice() {} },
    "@/lib/supabase/admin": {
      createAdminClient() {
        return {
          from(table) {
            assert.equal(table, "orders");
            return {
              select(columns) {
                assert.equal(columns, "requires_shipping");
                return this;
              },
              eq(column, value) {
                assert.equal(column, "request_key");
                assert.equal(value, requestKey);
                return this;
              },
              async maybeSingle() {
                reads.push(table);
                return { data: existing(), error: null };
              },
            };
          },
          async rpc(name, payload) {
            calls.push([name, structuredClone(payload)]);
            if (rpcImpl) return rpcImpl(name, payload);
            return { data: result ?? defaultResult, error };
          },
        };
      },
    },
    "@/lib/supabase/public": {
      createPublicClient: () => ({
        from(table) {
          assert.equal(table, "products");
          return {
            select(columns) {
              assert.equal(columns, "requires_shipping,is_sold_out");
              return this;
            },
            eq(column, value) {
              assert.equal(column, "is_published");
              assert.equal(value, true);
              return this;
            },
            async in(column, ids) {
              assert.equal(column, "id");
              reads.push(table);
              return {
                data: products ?? ids.map(() => ({ requires_shipping: true })),
                error: null,
              };
            },
          };
        },
      }),
    },
    "@/lib/supabase/server": {
      async createClient() {
        return {
          auth: {
            async getClaims() {
              return {
                data: subject ? { claims: { sub: subject } } : null,
                error: null,
              };
            },
          },
        };
      },
    },
    "@/lib/order-config": orderConfig,
    "@/lib/products/rules": productRules,
    "./rules": rules,
    "./types": types,
    "@/lib/payments/bank-account": {
      readBankTransferAccount() {
        return {
          status: "preparing",
          notice: "[입금 계좌 준비 중]",
        };
      },
    },
  });
  return { ...actions, calls, reads };
}

test("주문 입력은 연락처·배송지와 상품 ID·수량만 정규화한다", () => {
  const parsed = rules.parseOrderForm(validForm());
  assert.deepEqual(parsed.errors, {});
  assert.deepEqual(parsed.values, {
    requestKey,
    name: "주문자",
    phone: "010-1234-5678",
    email: "buyer@example.invalid",
    postalCode: "41911",
    addressLine1: "대구광역시 중구 테스트로 1",
    addressLine2: "테스트 101호",
    lines: [{ productId, quantity: 2 }],
  });
});

test("브라우저가 보낸 가격·합계는 무시하고 RPC에는 상품 ID·수량만 보낸다", async () => {
  const tool = harness();
  const form = validForm({
    price: "1",
    productName: "조작한 상품",
    subtotal: "1",
    shippingFee: "-10000",
    total: "1",
  });
  const state = await tool.createOrder({}, form);
  assert.equal(state.success.orderNo, orderNo);
  assert.deepEqual(state.success, {
    orderNo,
    subtotal: 24000,
    shippingFee: 0,
    requiresShipping: true,
    total: 24000,
    status: "pending_payment",
    replayed: false,
    bank: {
      status: "preparing",
      notice: "[입금 계좌 준비 중]",
    },
  });
  assert.equal(tool.calls.length, 1);
  const [name, payload] = tool.calls[0];
  assert.equal(name, "create_shop_order");
  assert.deepEqual(payload.p_items, [{ product_id: productId, quantity: 2 }]);
  assert.equal(payload.p_shipping_fee, 0);
  for (const key of ["price", "product_name", "subtotal", "total"])
    assert.equal(Object.hasOwn(payload, key), false, key);
});

test("판매 중지·비공개 상품 오류는 주문을 성공으로 만들지 않는다", async () => {
  for (const [message, expected] of [
    [
      "ORDER_PRODUCT_SOLD_OUT",
      "품절된 상품이 있어요. 장바구니를 다시 확인해 주세요.",
    ],
    [
      "ORDER_PRODUCT_UNAVAILABLE",
      "판매가 중지되었거나 찾을 수 없는 상품이 있어요. 장바구니를 다시 확인해 주세요.",
    ],
  ]) {
    const tool = harness({
      error: { code: "P0001", message },
      result: [],
    });
    const state = await tool.createOrder({}, validForm());
    assert.equal(state.success, undefined);
    assert.equal(state.message, expected);
  }
});

test("여러 상품 합계가 단일 상품 가격 상한을 넘어도 안전한 정수면 받는다", async () => {
  const tool = harness({
    result: [
      {
        order_number: orderNo,
        subtotal_amount: "6378026431590",
        shipping_fee_amount: "2147483647",
        total_amount: "6380173915237",
        order_status: "pending_payment",
        replayed: false,
      },
    ],
  });
  const state = await tool.createOrder({}, validForm());
  assert.deepEqual(state.success, {
    orderNo,
    subtotal: 6378026431590,
    shippingFee: 2147483647,
    requiresShipping: true,
    total: 6380173915237,
    status: "pending_payment",
    replayed: false,
    bank: {
      status: "preparing",
      notice: "[입금 계좌 준비 중]",
    },
  });
});

test("같은 요청 키 재시도는 같은 주문번호를 받고 저장은 한 번만 일어난다", async () => {
  const orders = new Map();
  let inserts = 0;
  const tool = harness({
    rpcImpl(_name, payload) {
      const existing = orders.get(payload.p_request_key);
      if (existing)
        return {
          data: [{ ...existing, replayed: true }],
          error: null,
        };
      inserts += 1;
      const row = {
        order_number: orderNo,
        subtotal_amount: "24000",
        shipping_fee_amount: "0",
        total_amount: "24000",
        order_status: "pending_payment",
        replayed: false,
      };
      orders.set(payload.p_request_key, row);
      return { data: [row], error: null };
    },
  });
  const first = await tool.createOrder({}, validForm());
  const retried = await tool.createOrder({}, validForm());
  assert.equal(first.success.orderNo, orderNo);
  assert.equal(first.success.replayed, false);
  assert.equal(retried.success.orderNo, orderNo);
  assert.equal(retried.success.replayed, true);
  assert.equal(inserts, 1);
});

test("배송 없는 주문은 주소를 보내지 않고 상품 설정 변경 뒤에도 재시도할 수 있다", async () => {
  const products = [{ requires_shipping: false }];
  let saved = false;
  const tool = harness({
    products,
    existing: () => (saved ? { requires_shipping: false } : null),
    rpcImpl(name, payload) {
      assert.equal(name, "create_shop_consult_order");
      assert.equal(payload.p_postal_code, null);
      assert.equal(payload.p_address_line1, null);
      assert.equal(payload.p_address_line2, null);
      assert.equal(payload.p_shipping_fee, 0);
      assert.equal(payload.p_birth_date, "2000-02-29");
      assert.equal(payload.p_calendar, "solar");
      assert.equal(payload.p_birth_time, "00:05:00");
      assert.equal(payload.p_gender, "female");
      assert.equal(
        payload.p_question,
        "진로가 궁금해요.\n무엇부터 준비할까요?",
      );
      assert.equal(Object.keys(payload).length, 15);
      const replayed = saved;
      saved = true;
      return {
        data: [
          {
            order_number: orderNo,
            subtotal_amount: 24000,
            shipping_fee_amount: 0,
            total_amount: 24000,
            order_status: "pending_payment",
            replayed,
          },
        ],
        error: null,
      };
    },
  });
  const form = consultForm();
  const first = await tool.createOrder({}, form);
  assert.equal(first.success.requiresShipping, false);
  assert.equal(first.success.total, 24000);
  products[0].requires_shipping = true;
  const retry = await tool.createOrder({}, form);
  assert.equal(retry.success.requiresShipping, false);
  assert.equal(retry.success.replayed, true);
  assert.doesNotMatch(JSON.stringify(retry), /2000-02-29|진로가 궁금해요/);
  assert.equal(
    Object.hasOwn(tool.calls[0][1], "withdrawalAcknowledgment"),
    false,
  );
});

test("배송 없는 주문서에서 확인이 누락되거나 잘못되면 DB를 호출하지 않는다", async () => {
  const tool = harness({ products: [{ requires_shipping: false }] });
  for (const values of [
    [],
    ["false"],
    ["true", "false"],
    ["true", "true"],
    [" true"],
  ]) {
    const form = consultForm();
    form.delete("withdrawalAcknowledgment");
    for (const value of values) form.append("withdrawalAcknowledgment", value);
    assert.deepEqual(await tool.createOrder({}, form), {
      errors: {
        withdrawalAcknowledgment: rules.withdrawalAcknowledgmentMessage,
      },
      message: rules.orderInputMessage,
    });
  }
  assert.deepEqual(tool.reads, []);
  assert.deepEqual(tool.calls, []);
});

test("배송 표시를 누락하거나 바꿔도 서버가 배송 없는 주문의 확인을 요구한다", async () => {
  const tool = harness({ products: [{ requires_shipping: false }] });
  const form = consultForm();
  form.delete("shippingMode");
  form.delete("consultConsent");
  form.delete("withdrawalAcknowledgment");
  const result = await tool.createOrder({}, form);
  assert.ok(result.errors.consultConsent);
  assert.equal(
    result.errors.withdrawalAcknowledgment,
    rules.withdrawalAcknowledgmentMessage,
  );
  assert.deepEqual(
    await tool.createOrder({}, validForm({ shippingMode: "shipping" })),
    { message: rules.staleOrderMessage },
  );
  assert.deepEqual(tool.calls, []);

  const retry = harness({ existing: () => ({ requires_shipping: false }) });
  assert.ok((await retry.createOrder({}, form)).errors.consultConsent);
  assert.deepEqual(retry.calls, []);
});

test("배송 상품 주문은 청약철회 제한 확인이 없어도 배송지와 함께 접수한다", async () => {
  const tool = harness();
  const state = await tool.createOrder(
    {},
    validForm({ shippingMode: "shipping", question: "전달하면 안 되는 입력" }),
  );
  assert.equal(state.success.requiresShipping, true);
  assert.equal(tool.calls[0][0], "create_shop_order");
  assert.equal(tool.calls[0][1].p_postal_code, "41911");
  assert.equal(Object.keys(tool.calls[0][1]).length, 10);
});

test("섞인 상품은 RPC 호출 전에 막고 DB의 동시 변경 오류도 같은 안내를 보여 준다", async () => {
  const tool = harness({
    products: [{ requires_shipping: true }, { requires_shipping: false }],
  });
  const form = validForm({
    items: JSON.stringify([
      { id: productId, quantity: 1 },
      { id: "20000000-0000-4000-8000-000000000002", quantity: 1 },
    ]),
  });
  const message = "배송 상품과 배송 없는 상품은 따로 주문해 주세요";
  assert.deepEqual(await tool.createOrder({}, form), { message });
  assert.equal(tool.calls.length, 0);
  const changed = harness({
    error: { code: "P0001", message: "SHOP_ORDER_MIXED_SHIPPING" },
  });
  assert.deepEqual(await changed.createOrder({}, form), { message });
  assert.equal(changed.calls.length, 1);
});

test("상품 배송 설정이 주문서와 달라지면 갱신을 안내한다", async () => {
  const tool = harness();
  assert.deepEqual(await tool.createOrder({}, consultForm()), {
    message: rules.staleOrderMessage,
  });
  assert.equal(tool.calls.length, 0);
});

test("배송 없는 주문은 상담 정보 누락·형식 오류·동의 누락을 DB 조회 전에 막는다", async () => {
  const tool = harness({ products: [{ requires_shipping: false }] });
  const missing = await tool.createOrder(
    {},
    validForm({ shippingMode: "no-shipping" }),
  );
  assert.deepEqual(Object.keys(missing.errors), [
    "birthYear",
    "birthMonth",
    "birthDay",
    "calendar",
    "birthHour",
    "birthMinute",
    "gender",
    "question",
    "consultConsent",
    "withdrawalAcknowledgment",
  ]);
  for (const [field, value] of [
    ["birthYear", "1899"],
    ["birthMonth", "13"],
    ["birthDay", "30"],
    ["birthDay", "00"],
    ["calendar", "leap"],
    ["birthHour", "24"],
    ["birthMinute", "60"],
    ["birthTimeUnknown", "false"],
    ["birthTimeUnknown", "on"],
    ["gender", "unknown"],
    ["question", " \n "],
    ["question", "가".repeat(501)],
    ["question", "질문\u0000"],
    ["question", "질문\t내용"],
    ["question", "질문\r내용"],
    ["consultConsent", ""],
  ]) {
    const result = await tool.createOrder({}, consultForm({ [field]: value }));
    assert.ok(result.errors[field], field);
  }
  const duplicate = consultForm();
  duplicate.append("consultConsent", "on");
  assert.ok((await tool.createOrder({}, duplicate)).errors.consultConsent);
  assert.deepEqual(tool.reads, []);
  assert.deepEqual(tool.calls, []);
});

test("양력은 1900년부터 한국 날짜 기준 어제까지의 실제 날짜만 검증한다", async () => {
  const now = new Date("2026-12-08T15:00:00Z");
  for (const [birthYear, birthMonth, birthDay] of [
    ["1900", "2", "29"],
    ["2001", "2", "29"],
    ["2001", "4", "31"],
    ["2026", "12", "9"],
    ["2026", "12", "10"],
  ]) {
    const form = consultForm({ birthYear, birthMonth, birthDay });
    assert.ok((await rules.parseOrderConsult(form, now)).errors.birthDay);
  }
  for (const [birthYear, birthMonth, birthDay] of [
    ["1900", "1", "1"],
    ["2000", "2", "29"],
  ]) {
    const form = consultForm({ birthYear, birthMonth, birthDay });
    const parsed = await rules.parseOrderConsult(form, now);
    assert.equal(
      parsed.values?.birthDate,
      [birthYear, birthMonth, birthDay]
        .map((part) => part.padStart(2, "0"))
        .join("-"),
    );
  }
});

test("양력 생일 전날에는 만 14세 미만이고 한국 자정부터 주문할 수 있다", async () => {
  const form = consultForm({
    birthYear: "2012",
    birthMonth: "12",
    birthDay: "9",
  });
  const before = await rules.parseOrderConsult(
    form,
    new Date("2026-12-08T14:59:59Z"),
  );
  assert.deepEqual(before, {
    errors: { birthDay: underageMessage },
    values: null,
  });
  const birthday = await rules.parseOrderConsult(
    form,
    new Date("2026-12-08T15:00:00Z"),
  );
  assert.deepEqual(birthday.errors, {});
  assert.equal(birthday.values?.birthDate, "2012-12-09");
});

test("음력과 음력 윤달은 양력으로 환산한 생일부터 주문할 수 있다", async () => {
  for (const [calendar, birthMonth, dayBefore] of [
    ["lunar", "2", "2026-02-21"],
    ["lunar_leap", "4", "2026-05-20"],
  ]) {
    const form = consultForm({
      calendar,
      birthYear: "2012",
      birthMonth,
      birthDay: "1",
    });
    const before = await rules.parseOrderConsult(
      form,
      new Date(`${dayBefore}T14:59:59Z`),
    );
    assert.deepEqual(before, {
      errors: { birthDay: underageMessage },
      values: null,
    });
    const birthday = await rules.parseOrderConsult(
      form,
      new Date(`${dayBefore}T15:00:00Z`),
    );
    assert.deepEqual(birthday.errors, {});
    assert.equal(birthday.values?.birthDate, `2012-0${birthMonth}-01`);
  }
});

test("만 14세 미만 상담 주문은 DB 조회와 주문 함수 호출 전에 거절한다", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date("2026-12-08T15:00:00Z"),
  });
  const tool = harness({ products: [{ requires_shipping: false }] });
  for (const [calendar, birthMonth, birthDay] of [
    ["solar", "12", "10"],
    ["lunar", "11", "1"],
    ["lunar_leap", "2", "1"],
  ]) {
    const form = consultForm({
      calendar,
      birthYear: calendar === "lunar_leap" ? "2023" : "2012",
      birthMonth,
      birthDay,
    });
    assert.deepEqual(await tool.createOrder({}, form), {
      errors: { birthDay: underageMessage },
      message: rules.orderInputMessage,
    });
  }
  assert.deepEqual(tool.reads, []);
  assert.deepEqual(tool.calls, []);

  const missingMode = consultForm({ birthYear: "2016" });
  missingMode.delete("shippingMode");
  assert.deepEqual(await tool.createOrder({}, missingMode), {
    errors: { birthDay: underageMessage },
    message: rules.orderInputMessage,
  });
  assert.deepEqual(tool.reads, ["orders", "products"]);
  assert.deepEqual(tool.calls, []);
});

test("음력 2월 30일이 있는 해에는 입력한 날짜를 문자열로 상담 함수에 보낸다", async () => {
  const tool = harness({ products: [{ requires_shipping: false }] });
  const form = consultForm({
    calendar: "lunar",
    birthYear: "2004",
    birthMonth: "2",
    birthDay: "30",
  });
  assert.ok((await tool.createOrder({}, form)).success);
  const [[name, args]] = tool.calls;
  assert.equal(name, "create_shop_consult_order");
  assert.equal(args.p_calendar, "lunar");
  assert.equal(args.p_birth_date, "2004-02-30");
});

test("없는 음력 날짜와 윤달은 주문 함수 호출 전에 막는다", async () => {
  const tool = harness({ products: [{ requires_shipping: false }] });
  for (const [year, month, day, calendar, field, message] of [
    [
      "2022",
      "2",
      "30",
      "lunar",
      "birthDay",
      "그해에 실제로 있는 음력 날짜를 입력해 주세요.",
    ],
    [
      "2023",
      "2",
      "30",
      "lunar_leap",
      "birthDay",
      "그해에 실제로 있는 음력 날짜를 입력해 주세요.",
    ],
    [
      "2023",
      "2",
      "31",
      "lunar",
      "birthDay",
      "태어난 일을 1~30 사이로 입력해 주세요.",
    ],
    [
      "2022",
      "2",
      "1",
      "lunar_leap",
      "calendar",
      "그해에는 그 달의 윤달이 없어요.",
    ],
    [
      "2023",
      "3",
      "1",
      "lunar_leap",
      "calendar",
      "그해에는 그 달의 윤달이 없어요.",
    ],
  ]) {
    const form = consultForm({
      birthYear: year,
      birthMonth: month,
      birthDay: day,
      calendar,
    });
    const state = await tool.createOrder({}, form);
    assert.deepEqual(state.errors, { [field]: message });
  }
  assert.deepEqual(tool.reads, []);
  assert.deepEqual(tool.calls, []);
});

test("음력은 양력으로 확인한 날짜도 한국 기준 어제까지여야 한다", async () => {
  const form = consultForm({
    calendar: "lunar",
    birthYear: "2024",
    birthMonth: "1",
    birthDay: "1",
  });
  const today = await rules.parseOrderConsult(
    form,
    new Date("2024-02-09T15:00:00Z"),
  );
  assert.equal(
    today.errors.birthDay,
    "생년월일은 어제까지의 날짜로 입력해 주세요.",
  );
  const yesterday = await rules.parseOrderConsult(
    form,
    new Date("2024-02-10T15:00:00Z"),
  );
  assert.deepEqual(yesterday, {
    errors: { birthDay: underageMessage },
    values: null,
  });
});

test("음력 검증 범위를 넘기면 사주 모듈이 지원하는 1900~2099년을 안내한다", async () => {
  const now = new Date("2101-01-01T00:00:00Z");
  for (const [birthYear, birthMonth] of [
    ["1899", "12"],
    ["2099", "12"],
    ["2100", "1"],
  ]) {
    const form = consultForm({
      calendar: "lunar",
      birthYear,
      birthMonth,
      birthDay: "1",
    });
    const parsed = await rules.parseOrderConsult(form, now);
    assert.equal(parsed.values, null);
    assert.match(parsed.errors.birthYear, /1900~2099년/);
  }
});

test("음력 윤달, 모르는 시각, 여러 줄과 500자 질문을 상담 함수로 보낸다", async () => {
  const tool = harness({ products: [{ requires_shipping: false }] });
  const question = "🔮".repeat(498) + "\n끝";
  const form = consultForm({
    calendar: "lunar_leap",
    birthYear: "2004",
    birthDay: "1",
    birthTimeUnknown: "on",
    gender: "male",
    question: `  ${question}  `,
  });
  form.delete("birthHour");
  form.delete("birthMinute");
  assert.ok((await tool.createOrder({}, form)).success);
  const [[name, args]] = tool.calls;
  assert.equal(name, "create_shop_consult_order");
  assert.equal(args.p_calendar, "lunar_leap");
  assert.equal(args.p_birth_date, "2004-02-01");
  assert.equal(args.p_birth_time, null);
  assert.equal(args.p_gender, "male");
  assert.equal(args.p_question, question);
  assert.ok(
    (await rules.parseOrderConsult(consultForm({ calendar: "lunar" }))).values,
  );
});

test("상담 주문 함수 오류는 고객 안내로 바꾸고 원문을 반환하지 않는다", async () => {
  for (const [code, message] of [
    ["SHOP_CONSULT_REQUIRES_NO_SHIPPING", rules.staleOrderMessage],
    ["ORDER_CONSULT_INVALID", "입력한 상담 정보를 다시 확인해 주세요."],
    [
      "ORDER_IDEMPOTENCY_CONFLICT",
      "이미 처리한 주문과 내용이 달라요. 주문서를 새로고침해 주세요.",
    ],
  ]) {
    const tool = harness({
      products: [{ requires_shipping: false }],
      error: { code: "P0001", message: code, details: "개인정보" },
    });
    assert.deepEqual(await tool.createOrder({}, consultForm()), { message });
    assert.equal(tool.calls[0][0], "create_shop_consult_order");
  }
});

test("배송 상품은 배송지 생략을 허용하지 않는다", async () => {
  const tool = harness();
  const form = validForm();
  form.delete("postalCode");
  form.delete("addressLine1");
  const state = await tool.createOrder({}, form);
  assert.ok(state.errors.postalCode);
  assert.ok(state.errors.addressLine1);
  assert.equal(tool.calls.length, 0);
});

test("회원 ID는 세션에서만 가져오고 비회원은 null로 저장한다", async () => {
  const member = harness();
  await member.createOrder({}, validForm());
  assert.equal(member.calls[0][1].p_user_id, userId);

  const guest = harness({ subject: null });
  await guest.createOrder({}, validForm());
  assert.equal(guest.calls[0][1].p_user_id, null);
});

test("잘못되거나 중복된 상품 입력은 DB 호출 전에 거부한다", async () => {
  const cases = [
    validForm({ items: "[]" }),
    validForm({
      items: JSON.stringify([
        { id: productId, quantity: 1 },
        { id: productId, quantity: 1 },
      ]),
    }),
    validForm({
      items: JSON.stringify([{ id: productId, quantity: 1, price: 1 }]),
    }),
    validForm({ items: JSON.stringify([{ id: productId, quantity: 100 }]) }),
  ];
  const tool = harness();
  for (const form of cases) {
    const state = await tool.createOrder({}, form);
    assert.equal(state.success, undefined);
    assert.ok(state.errors.items);
  }
  assert.equal(tool.calls.length, 0);
});

test("고객 직접 조회 정책과 가짜 계좌·화면의 가격 전송이 없다", () => {
  const migration = readFileSync(
    new URL("supabase/migrations/20261125004138_orders_schema.sql", root),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const config = readFileSync(
    new URL("lib/bank-transfer-config.ts", root),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const checkout = readFileSync(
    new URL("components/orders/order-checkout.tsx", root),
    "utf8",
  ).replace(/\r\n/g, "\n");
  assert.doesNotMatch(migration, /user_id = \(select auth\.uid\(\)\)/);
  assert.doesNotMatch(migration, /orders_select_own|order_items_select_own/);
  assert.match(config, /\[입금 계좌 준비 중\]/);
  assert.doesNotMatch(config, /예시은행|000-0000-0000|쪽집게천사\(예시\)/);
  assert.doesNotMatch(
    checkout,
    /name=["'](?:price|subtotal|shippingFee|total)["']/,
  );
  assert.match(checkout, /name="items"/);
});

test("주문서는 공통 상담 검증의 생년월일 오류와 처리방침에 맞춘 질문 안내를 표시한다", () => {
  const checkout = readFileSync(
    new URL("components/orders/order-checkout.tsx", root),
    "utf8",
  );
  assert.match(checkout, /const consult = await parseOrderConsult\(formData\)/);
  assert.match(
    checkout,
    /errors: \{ \.\.\.order\.errors, \.\.\.consult\.errors \}/,
  );
  assert.match(
    checkout,
    /<FieldError id="order-birthDay" error=\{errorFor\("birthDay"\)\} \/>/,
  );
  assert.match(checkout, /다른 사람의 개인정보나 민감한 정보는 적지 마세요/);
});

function memoryStorage(seed = []) {
  const data = new Map(seed);
  return {
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
  };
}

const checkoutDraft = load("lib/orders/checkout-draft.ts");
const savedDraft = {
  name: "테스트주문자",
  phone: "010-1234-5678",
  email: "buyer@example.invalid",
  postalCode: "41911",
  addressLine1: "대구광역시 중구 테스트로 1",
  addressLine2: "테스트 101호",
};

function assertOrderMessagesExclusive(state) {
  const text = JSON.stringify(state);
  const stale = text.includes(rules.staleOrderMessage);
  const input = text.includes(rules.orderInputMessage);
  assert.equal(stale && input, false);
  assert.equal(
    text.includes("주문서를 새로고침한 뒤 다시 시도해 주세요."),
    false,
  );
}

test("오래된 주문서와 입력 오류는 서로 다른 문구만 보여 준다", async () => {
  const staleTool = harness();
  const stale = await staleTool.createOrder(
    {},
    validForm({ requestKey: "old-page", name: "" }),
  );
  assert.deepEqual(stale, { message: rules.staleOrderMessage });
  assert.equal(stale.errors, undefined);
  assertOrderMessagesExclusive(stale);
  assert.equal(staleTool.calls.length, 0);

  const inputTool = harness();
  const input = await inputTool.createOrder({}, validForm({ name: " " }));
  assert.equal(input.message, rules.orderInputMessage);
  assert.match(input.errors.name, /주문자 이름/);
  assert.equal(input.errors.items, undefined);
  assertOrderMessagesExclusive(input);
  assert.equal(inputTool.calls.length, 0);

  const itemsTool = harness();
  const items = await itemsTool.createOrder({}, validForm({ items: "[]" }));
  assert.equal(items.message, undefined);
  assert.match(items.errors.items, /장바구니/);
  assertOrderMessagesExclusive(items);
  assert.equal(itemsTool.calls.length, 0);

  const unrecognized = new Error(
    'Server Action "old" was not found on the server.',
  );
  unrecognized.name = "UnrecognizedActionError";
  assert.deepEqual(rules.unrecognizedOrderState(unrecognized), {
    message: rules.staleOrderMessage,
  });
  assert.deepEqual(
    rules.unrecognizedOrderState(
      new Error('Failed to find Server Action "old".'),
    ),
    { message: rules.staleOrderMessage },
  );
  assert.equal(rules.unrecognizedOrderState(new Error("network")), null);

  const checkout = readFileSync(
    new URL("components/orders/order-checkout.tsx", root),
    "utf8",
  ).replace(/\r\n/g, "\n");
  assert.match(checkout, /unrecognizedOrderState/);
  assert.match(checkout, /unstable_isUnrecognizedActionError/);
  assert.match(checkout, /state\.message === staleOrderMessage/);
  assert.doesNotMatch(checkout, /주문서를 새로고침한 뒤 다시 시도해 주세요/);
});

test("주문서 임시 입력은 저장·복원하고 성공·장바구니·탭 종료 때 지운다", () => {
  const storage = memoryStorage();
  assert.equal(checkoutDraft.writeOrderDraft(storage, savedDraft), true);
  const raw = storage.getItem(checkoutDraft.orderDraftStorageKey);
  assert.equal(raw.includes("privacyConsent"), false);
  assert.deepEqual(JSON.parse(raw), savedDraft);
  assert.deepEqual(checkoutDraft.readOrderDraft(storage), savedDraft);

  const withConsent = memoryStorage([
    [
      checkoutDraft.orderDraftStorageKey,
      JSON.stringify({ ...savedDraft, privacyConsent: "on" }),
    ],
  ]);
  assert.deepEqual(checkoutDraft.readOrderDraft(withConsent), savedDraft);
  assert.equal(
    Object.hasOwn(checkoutDraft.readOrderDraft(withConsent), "privacyConsent"),
    false,
  );

  checkoutDraft.writeOrderDraft(storage, {
    ...savedDraft,
    privacyConsent: "on",
  });
  assert.equal(
    storage
      .getItem(checkoutDraft.orderDraftStorageKey)
      .includes("privacyConsent"),
    false,
  );

  checkoutDraft.clearOrderDraft(storage);
  assert.equal(storage.getItem(checkoutDraft.orderDraftStorageKey), null);
  assert.equal(checkoutDraft.readOrderDraft(storage), null);
  assert.equal(
    checkoutDraft.readOrderDraft(
      memoryStorage([[checkoutDraft.orderDraftStorageKey, "{"]]),
    ),
    null,
  );

  const draftSource = readFileSync(
    new URL("lib/orders/checkout-draft.ts", root),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const checkout = readFileSync(
    new URL("components/orders/order-checkout.tsx", root),
    "utf8",
  ).replace(/\r\n/g, "\n");
  assert.match(draftSource, /window\.sessionStorage/);
  assert.doesNotMatch(draftSource, /localStorage|pagehide|beforeunload/);
  assert.doesNotMatch(draftSource, /privacyConsent/);
  assert.match(checkout, /forgetCheckoutDraft/);
  assert.match(checkout, /publishOrderDraft/);
  assert.match(checkout, /orderDraftSnapshot/);
  assert.equal(checkout.match(/forgetCheckoutDraft/g).length >= 6, true);
});

test("같은 탭 스냅샷은 저장한 입력을 유지하고 지우면 빈다", () => {
  const data = new Map();
  const previous = globalThis.window;
  globalThis.window = {
    sessionStorage: {
      getItem(key) {
        return data.has(key) ? data.get(key) : null;
      },
      setItem(key, value) {
        data.set(key, String(value));
      },
      removeItem(key) {
        data.delete(key);
      },
    },
    dispatchEvent() {
      return true;
    },
  };
  try {
    checkoutDraft.publishOrderDraft(savedDraft);
    const first = checkoutDraft.orderDraftSnapshot();
    assert.equal(checkoutDraft.orderDraftSnapshot(), first);
    assert.deepEqual(first, savedDraft);
    assert.equal(
      data.get(checkoutDraft.orderDraftStorageKey).includes("privacyConsent"),
      false,
    );
    checkoutDraft.clearOrderDraft(checkoutDraft.browserOrderDraftStorage());
    assert.equal(
      checkoutDraft.orderDraftSnapshot(),
      checkoutDraft.emptyOrderDraft,
    );
    assert.equal(data.has(checkoutDraft.orderDraftStorageKey), false);
  } finally {
    checkoutDraft.clearOrderDraft(null);
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
});
