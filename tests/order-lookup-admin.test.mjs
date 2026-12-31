import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const { renderToStaticMarkup } = require("react-dom/server");
const jsxRuntime = require("react/jsx-runtime");
const root = new URL("../", import.meta.url);

function load(file, adapters = {}) {
  const exports = {};
  const source = readFileSync(new URL(file, root), "utf8").replace(
    /\r\n/g,
    "\n",
  );
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  new Function("require", "exports", output)((name) => {
    assert.ok(name in adapters, `${file}: ${name}`);
    return adapters[name];
  }, exports);
  return exports;
}

const reservationRules = load("lib/reservations/rules.ts");
const lookupTypes = load("lib/orders/lookup/types.ts");
const lookupValidation = load("lib/orders/lookup/validation.ts", {
  "@/lib/reservations/rules": reservationRules,
  "./types": lookupTypes,
});
const adminRules = load("lib/admin/order-rules.ts");
const orderNo = "O-20261125-0001";
const email = "buyer@example.invalid";
const id = "11111111-1111-4111-8111-111111111111";

function formOf(values) {
  const form = new FormData();
  for (const [key, value] of Object.entries(values)) form.set(key, value);
  return form;
}

function storedOrder(patch = {}) {
  return {
    id,
    request_key: "22222222-2222-4222-8222-222222222222",
    user_id: "33333333-3333-4333-8333-333333333333",
    order_no: orderNo,
    customer_name: "비밀 주문자",
    customer_phone: "010-9999-0000",
    customer_email: email,
    postal_code: "41911",
    address_line1: "대구광역시 중구 테스트로 1",
    address_line2: "테스트 101호",
    subtotal: "24000.00",
    shipping_fee: "3000",
    total: "27000.0",
    status: "shipping",
    payment_method: "bank_transfer",
    tracking_number: "TRACK-1234",
    order_items: [
      {
        id: "44444444-4444-4444-8444-444444444444",
        product_id: "55555555-5555-4555-8555-555555555555",
        line_no: 1,
        product_name: "테스트 카드",
        unit_price: "12000",
        quantity: 2,
        line_total: "24000.00",
      },
    ],
    birth_date: "1994-03-08",
    question: "관리자만 보는 질문",
    ...patch,
  };
}

function lookupHarness({ row = storedOrder(), error = null } = {}) {
  const calls = [];
  let dbCalls = 0;
  let conditions = [];
  const query = {
    select(value) {
      calls.push(["select", value]);
      return this;
    },
    eq(key, value) {
      calls.push(["eq", key, value]);
      conditions.push([key, value]);
      return this;
    },
    async maybeSingle() {
      const current = conditions;
      conditions = [];
      if (error) return { data: null, error };
      const matches =
        current.some(
          ([key, value]) => key === "order_no" && value === row.order_no,
        ) &&
        current.some(
          ([key, value]) =>
            key === "customer_email" && value === row.customer_email,
        );
      return { data: matches ? row : null, error: null };
    },
  };
  const action = load("lib/orders/lookup/actions.ts", {
    "server-only": {},
    "@/lib/lookup-limit": {
      readWithLookupLimit: (_kind, _number, read) => read(),
    },
    "@/lib/supabase/admin": {
      createAdminClient() {
        dbCalls += 1;
        return {
          from(table) {
            calls.push(["from", table]);
            return query;
          },
        };
      },
    },
    "./validation": lookupValidation,
    "./types": lookupTypes,
    "../types": {},
  });
  return { ...action, calls, dbCalls: () => dbCalls };
}

test("주문 조회는 주문번호와 이메일을 모두 일치시켜 필요한 정보만 반환한다", async () => {
  const tool = lookupHarness();
  const state = await tool.lookupOrder(
    formOf({ orderNo: ` ${orderNo.toLowerCase()} `, email: ` ${email} ` }),
  );
  assert.deepEqual(
    tool.calls.filter(([name]) => name === "eq"),
    [
      ["eq", "order_no", orderNo],
      ["eq", "customer_email", email],
    ],
  );
  assert.deepEqual(state.result, {
    orderNo,
    status: "shipping",
    paymentMethod: "bank_transfer",
    items: [
      {
        name: "테스트 카드",
        unitPrice: 12000,
        quantity: 2,
        lineTotal: 24000,
      },
    ],
    subtotal: 24000,
    shippingFee: 3000,
    requiresShipping: true,
    total: 27000,
    postalCode: "41911",
    addressLine1: "대구광역시 중구 테스트로 1",
    addressLine2: "테스트 101호",
    trackingNumber: "TRACK-1234",
  });
  const serialized = JSON.stringify(state);
  for (const secret of [
    id,
    "22222222-2222-4222-8222-222222222222",
    "33333333-3333-4333-8333-333333333333",
    "44444444-4444-4444-8444-444444444444",
    "55555555-5555-4555-8555-555555555555",
    "비밀 주문자",
    "010-9999-0000",
    email,
    "1994-03-08",
    "관리자만 보는 질문",
  ])
    assert.equal(serialized.includes(secret), false, secret);
  assert.doesNotMatch(
    tool.calls.find(([name]) => name === "select")[1],
    /customer_(?:name|phone|email)|request_key|user_id|product_id|birth_date|question|order_consult_requests|kcp_/,
  );
});

test("비회원 조회는 카드 구분만 반환하고 알 수 없는 결제 방식을 거절한다", async () => {
  for (const payment_method of ["kcp_test", "kcp_live"]) {
    const tool = lookupHarness({
      row: storedOrder({
        payment_method,
        kcp_order_no: "fixture-order-reference",
        kcp_tno: "fixture-transaction-reference",
      }),
    });
    const state = await tool.lookupOrder(formOf({ orderNo, email }));
    assert.equal(state.result.paymentMethod, "card");
    assert.doesNotMatch(JSON.stringify(state), /fixture-.*-reference/);
  }
  for (const payment_method of ["card", "unknown", null, undefined]) {
    const tool = lookupHarness({ row: storedOrder({ payment_method }) });
    assert.deepEqual(await tool.lookupOrder(formOf({ orderNo, email })), {
      message: lookupValidation.orderLookupFailure,
    });
  }
});

test("배송 없이 완료된 주문은 주소와 송장번호가 없어도 조회된다", async () => {
  const tool = lookupHarness({
    row: storedOrder({
      status: "completed",
      requires_shipping: false,
      postal_code: null,
      address_line1: null,
      address_line2: null,
      shipping_fee: "0",
      total: "24000",
      tracking_number: null,
    }),
  });
  const { result } = await tool.lookupOrder(formOf({ orderNo, email }));
  assert.equal(result.requiresShipping, false);
  assert.equal(result.postalCode, null);
  assert.equal(result.addressLine1, null);
  assert.equal(result.trackingNumber, undefined);
});

test("타인 이메일과 없는 주문번호는 존재 여부를 감추는 같은 실패 응답이다", async () => {
  const tool = lookupHarness();
  const wrongEmail = await tool.lookupOrder(
    formOf({ orderNo, email: "other@example.invalid" }),
  );
  const missing = await tool.lookupOrder(
    formOf({ orderNo: "O-20261125-0002", email }),
  );
  assert.deepEqual(wrongEmail, missing);
  assert.equal(wrongEmail.message, lookupValidation.orderLookupMismatch);
  assert.equal(wrongEmail.result, undefined);
});

test("잘못된 주문 조회 입력은 DB 접근 전에 거부한다", async () => {
  const tool = lookupHarness();
  for (const form of [
    formOf({ orderNo: "O-20261125-0000", email }),
    formOf({ orderNo, email: "wrong" }),
    formOf({ orderNo: "O-20260229-0001", email }),
  ]) {
    const state = await tool.lookupOrder(form);
    assert.equal(state.result, undefined);
    assert.ok(state.errors);
  }
  assert.equal(tool.dbCalls(), 0);
});

test("주문 상태는 정해진 순서와 진행 중 취소만 허용한다", () => {
  const statuses = Object.keys(adminRules.orderStatusLabels);
  const actions = ["confirm", "ship", "complete", "cancel", "invalid"];
  for (const status of statuses) {
    for (const action of actions) {
      const allowed =
        (status === "pending_payment" &&
          ["confirm", "cancel"].includes(action)) ||
        (status === "payment_confirmed" &&
          ["ship", "cancel"].includes(action)) ||
        (status === "shipping" && ["complete", "cancel"].includes(action));
      const result = adminRules.orderTransitionPatch(
        {
          status,
          payment_method: "bank_transfer",
          tracking_number: status === "shipping" ? "TRACK-1234" : null,
        },
        action,
        " NEW-TRACK ",
      );
      assert.equal(Boolean(result.patch), allowed, `${status}/${action}`);
    }
  }
  assert.equal(
    adminRules.orderTransitionPatch(
      {
        status: "payment_confirmed",
        payment_method: "bank_transfer",
        tracking_number: null,
      },
      "ship",
      " ",
    ).patch,
    undefined,
  );
  assert.equal(
    adminRules.orderTransitionPatch(
      {
        status: "payment_confirmed",
        payment_method: "bank_transfer",
        tracking_number: null,
      },
      "ship",
      " TRACK-NEW ",
    ).patch.tracking_number,
    "TRACK-NEW",
  );
});

test("배송 없는 주문은 입금 확인 후 곧바로 완료할 수 있다", async () => {
  const tool = actionHarness({
    stored: {
      status: "payment_confirmed",
      tracking_number: null,
      requires_shipping: false,
      updated_at: "2026-11-25T01:00:00.000Z",
    },
  });
  const shipping = await tool.run();
  assert.equal(shipping.success, false);
  assert.match(shipping.message, /배송 없는 주문/);
  assert.deepEqual(tool.updates, []);
  tool.form.set("action", "complete");
  tool.form.delete("trackingNumber");
  assert.equal((await tool.run()).success, true);
  assert.deepEqual(tool.updates, [{ status: "completed" }]);
});

function actionHarness({
  admin = {},
  stored = {
    status: "payment_confirmed",
    tracking_number: null,
    updated_at: "2026-11-25T01:00:00.000Z",
  },
  updateRows = [{ id }],
  updateError = null,
} = {}) {
  let clientCalls = 0;
  const updates = [];
  const conditions = [];
  const invalidations = [];
  let updating = false;
  const query = {
    select() {
      return this;
    },
    eq(...args) {
      conditions.push(args);
      return this;
    },
    returns() {
      return this;
    },
    async maybeSingle() {
      return {
        data: { payment_method: "bank_transfer", ...stored },
        error: null,
      };
    },
    update(patch) {
      updating = true;
      updates.push(patch);
      return this;
    },
    then(resolve) {
      return Promise.resolve(
        updating
          ? { data: updateRows, error: updateError }
          : { data: stored, error: null },
      ).then(resolve);
    },
  };
  const actions = load("lib/admin/order-actions.ts", {
    "next/cache": {
      revalidatePath(path) {
        invalidations.push(path);
      },
    },
    "@/lib/supabase/server": {
      async createClient() {
        clientCalls += 1;
        return { from: () => query };
      },
    },
    "@/lib/supabase/admin": {
      createAdminClient: () => assert.fail("Unexpected service-role access"),
    },
    "@/lib/payments/kcp": {
      cancelKcpPayment: () => assert.fail("Unexpected KCP request"),
    },
    "./auth": { requireAdmin: async () => admin },
    "./order-rules": adminRules,
  });
  const form = formOf({
    id,
    action: "ship",
    version: stored.updated_at,
    trackingNumber: " TRACK-NEW ",
  });
  return {
    run: () => actions.changeOrder({}, form),
    form,
    updates,
    conditions,
    invalidations,
    clientCalls: () => clientCalls,
  };
}

test("관리자 아닌 상태 변경 요청은 주문 DB에 접근하지 않는다", async () => {
  const tool = actionHarness({ admin: null });
  const result = await tool.run();
  assert.equal(result.success, false);
  assert.equal(tool.clientCalls(), 0);
});

test("관리자 아닌 목록·상세 조회도 주문 DB에 접근하지 않는다", async () => {
  const orders = load("lib/admin/orders.ts", {
    "server-only": {},
    "@/lib/supabase/server": {
      createClient() {
        throw new Error("must not access DB");
      },
    },
    "./auth": { requireAdmin: async () => null },
    "./order-rules": adminRules,
  });
  assert.equal(
    await orders.getOrderList(adminRules.parseOrderFilters({})),
    null,
  );
  assert.equal(await orders.getOrderDetail(id), null);
});

const consultRequest = {
  birth_date: "1994-03-08",
  calendar: "solar",
  birth_time: "09:05:00",
  gender: "female",
  question: "첫 번째 질문\n두 번째 질문",
};

const { OrderConsultInfo } = load("components/admin/order-consult-info.tsx", {
  "server-only": {},
  "react/jsx-runtime": jsxRuntime,
});

function renderConsultInfo(result) {
  return renderToStaticMarkup(jsxRuntime.jsx(OrderConsultInfo, { result }));
}

function adminDetailHarness({ row, consult = null, consultError = null }) {
  const queries = [];
  const orders = load("lib/admin/orders.ts", {
    "server-only": {},
    "@/lib/supabase/server": {
      createClient: async () => ({
        from(table) {
          const query = { table };
          queries.push(query);
          return {
            select(columns) {
              query.columns = columns;
              return this;
            },
            eq(key, value) {
              query.filter = [key, value];
              return this;
            },
            order() {
              return this;
            },
            returns() {
              return this;
            },
            async maybeSingle() {
              assert.ok(["orders", "order_consult_requests"].includes(table));
              return table === "orders"
                ? { data: row, error: null }
                : { data: consult, error: consultError };
            },
          };
        },
      }),
    },
    "./auth": { requireAdmin: async () => ({}) },
    "./order-rules": adminRules,
  });
  return { read: () => orders.getOrderDetail(id), queries };
}

test("배송 없는 주문 상세만 관리자 세션으로 해당 주문의 상담 정보를 읽는다", async () => {
  const row = storedOrder({ requires_shipping: false });
  const { read, queries } = adminDetailHarness({
    row,
    consult: consultRequest,
  });
  const result = await read();
  assert.deepEqual(result.consultRequest, {
    status: "success",
    data: consultRequest,
  });
  assert.deepEqual(queries[1], {
    table: "order_consult_requests",
    columns: "birth_date,calendar,birth_time,gender,question",
    filter: ["order_id", id],
  });

  const shipping = adminDetailHarness({
    row: { ...row, requires_shipping: true },
  });
  assert.equal((await shipping.read()).consultRequest, null);
  assert.deepEqual(
    shipping.queries.map(({ table }) => table),
    ["orders"],
  );
});

test("상담 정보는 양력 생년월일, 시각, 성별과 줄바꿈을 표시한다", () => {
  const html = renderConsultInfo({ status: "success", data: consultRequest });
  assert.match(html, />1994\.03\.08 \(양력\)<.*>09:05<.*>여성</);
  assert.match(html, /whitespace-pre-wrap[^>]*>첫 번째 질문\n두 번째 질문</);

  const unknown = renderConsultInfo({
    status: "success",
    data: { ...consultRequest, birth_time: null, gender: "male" },
  });
  assert.match(unknown, />모름<.*>남성</);
});

test("관리자 주문 상세는 음력 2월 30일과 윤달 표기를 유지한다", async () => {
  const row = storedOrder({ requires_shipping: false });
  for (const [calendar, label] of [
    ["lunar", "음력"],
    ["lunar_leap", "음력 윤달"],
  ]) {
    const consult = { ...consultRequest, birth_date: "2027-02-30", calendar };
    const { consultRequest: result } = await adminDetailHarness({
      row,
      consult,
    }).read();
    assert.ok(
      renderConsultInfo(result).includes(`>2027.02.30 (${label})</dd>`),
    );
  }
});

test("형식이 잘못된 생년월일은 원문과 확인 안내를 표시한다", () => {
  const birthDate = "2027-2-30";
  const html = renderConsultInfo({
    status: "success",
    data: { ...consultRequest, birth_date: birthDate, calendar: "lunar" },
  });
  assert.ok(html.includes(`>${birthDate} (음력) · 형식 확인 필요</dd>`));
});

test("상담 행 없음과 읽기 실패는 주문 상세를 유지하고 다른 안내를 표시한다", async () => {
  const row = storedOrder({ requires_shipping: false });
  const missing = await adminDetailHarness({ row }).read();
  assert.equal(missing.order_no, orderNo);
  assert.match(renderConsultInfo(missing.consultRequest), /상담 정보 없음/);

  const failed = await adminDetailHarness({
    row,
    consultError: { message: "DB 내부 오류" },
  }).read();
  assert.equal(failed.order_no, orderNo);
  const html = renderConsultInfo(failed.consultRequest);
  assert.match(html, /상담 정보를 불러오지 못했습니다/);
  assert.doesNotMatch(html, /DB 내부 오류/);
});

test("잘못된 상태 전이와 오래된 화면은 변경을 기록하지 않는다", async () => {
  const wrong = actionHarness({
    stored: {
      status: "pending_payment",
      tracking_number: null,
      updated_at: "2026-11-25T01:00:00.000Z",
    },
  });
  assert.equal((await wrong.run()).success, false);
  assert.deepEqual(wrong.updates, []);

  const stale = actionHarness({
    stored: {
      status: "payment_confirmed",
      tracking_number: null,
      updated_at: "2026-11-25T02:00:00.000Z",
    },
  });
  stale.form.set("version", "2026-11-25T01:00:00.000Z");
  assert.equal((await stale.run()).message, adminRules.orderConflictMessage);
  assert.deepEqual(stale.updates, []);
});

test("관리자 배송 처리는 허용 열만 쓰고 목록·상세·고객 조회를 갱신한다", async () => {
  const tool = actionHarness();
  tool.form.set("customer_email", "injected@example.invalid");
  tool.form.set("total", "1");
  const result = await tool.run();
  assert.equal(result.success, true);
  assert.deepEqual(tool.updates, [
    { status: "shipping", tracking_number: "TRACK-NEW" },
  ]);
  assert.ok(
    tool.conditions.some(
      ([key, value]) =>
        key === "updated_at" && value === "2026-11-25T01:00:00.000Z",
    ),
  );
  assert.deepEqual(tool.invalidations, [
    "/admin/orders",
    `/admin/orders/${id}`,
    "/shop/order/lookup",
  ]);
});

test("후속 스키마도 RLS 관리자 정책 아래에서 전이와 송장번호를 제한한다", () => {
  const migration = readFileSync(
    new URL("supabase/migrations/20261125013636_order_lookup_admin.sql", root),
    "utf8",
  ).replace(/\r\n/g, "\n");
  assert.match(migration, /add column tracking_number text/);
  assert.match(migration, /create function private\.enforce_order_transition/);
  assert.match(migration, /ORDER_STATUS_TRANSITION_INVALID/);
  assert.match(migration, /ORDER_TRACKING_NUMBER_REQUIRED/);
  assert.match(
    migration,
    /old\.status = 'pending_payment'[\s\S]*new\.status = 'payment_confirmed'/,
  );
  assert.match(
    migration,
    /old\.status = 'payment_confirmed'[\s\S]*new\.status = 'shipping'/,
  );
  assert.match(
    migration,
    /old\.status = 'shipping'[\s\S]*new\.status = 'completed'/,
  );
  assert.match(
    migration,
    /grant update \(tracking_number\) on public\.orders to authenticated/,
  );
  assert.doesNotMatch(migration, /grant [^;]* to anon/i);
});

test("조회와 관리자 화면은 전용 경로와 모바일 안전 클래스를 사용한다", () => {
  const lookup = readFileSync(
    new URL("components/order-lookup/order-lookup.tsx", root),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const result = readFileSync(
    new URL("components/order-lookup/order-result.tsx", root),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const admin = readFileSync(
    new URL("app/admin/(panel)/orders/page.tsx", root),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const controls = readFileSync(
    new URL("components/admin/order-controls.tsx", root),
    "utf8",
  ).replace(/\r\n/g, "\n");
  for (const text of [
    "주문 정보 입력",
    "주문 상태 안내",
    "주문 조회하기",
    "O-20261125-0001",
    "h-13",
    "min-w-0",
  ])
    assert.ok(lookup.includes(text), text);
  for (const text of ["주문 상품", "배송 정보", "송장번호"])
    assert.ok(result.includes(text), text);
  assert.match(result, /orderTotalLabels\[result\.paymentMethod\]/);
  assert.match(lookup, /<OrderStatusBadge status=\{status\} paymentMethod="card"/);
  assert.match(admin, /name="status"/);
  assert.match(admin, /ORDER_PAGE_SIZE/);
  assert.match(controls, /name="trackingNumber"/);
  assert.match(controls, /입금 확인/);
  assert.match(controls, /배송 중으로 변경/);
  assert.match(controls, /주문 완료/);
  assert.match(controls, /주문 취소/);
  assert.doesNotMatch(
    `${lookup}\n${result}`,
    /localStorage|sessionStorage|document\.cookie|dangerouslySetInnerHTML/,
  );
});

test("관리자 무통장 주문 목록은 입금 대기와 입금 확인을 표시한다", () => {
  const statusBadge = load("components/order-lookup/status-badge.tsx", {
    "react/jsx-runtime": jsxRuntime,
  });
  const { OrderCards } = load("components/admin/order-cards.tsx", {
    "react/jsx-runtime": jsxRuntime,
    "next/link": { default: "a" },
    "@/components/order-lookup/status-badge": statusBadge,
    "@/components/ui/badge": { Badge: "span" },
    "@/components/ui/button": { Button: "a" },
    "@/lib/admin/order-rules": adminRules,
    "@/lib/admin/reservation-rules": { formatTime: () => "주문 시각" },
    "@/lib/products/rules": { formatWon: String },
  });
  const rows = [
    storedOrder({ status: "pending_payment", tracking_number: null }),
    storedOrder({
      id: "confirmed",
      order_no: "O-20261125-0002",
      status: "payment_confirmed",
      tracking_number: null,
    }),
  ];
  const html = renderToStaticMarkup(jsxRuntime.jsx(OrderCards, { rows }));
  assert.equal(
    html.match(/data-order-status="pending_payment"[^>]*>입금 대기</g)?.length,
    2,
  );
  assert.equal(
    html.match(/data-order-status="payment_confirmed"[^>]*>입금 확인</g)?.length,
    2,
  );
  assert.doesNotMatch(html, /결제 대기|결제 완료/);

  for (const [status, bankLabel, cardLabel] of [
    ["pending_payment", "입금 대기", "결제 대기"],
    ["payment_confirmed", "입금 확인", "결제 완료"],
  ]) {
    for (const [paymentMethod, label] of [
      ["bank_transfer", bankLabel],
      ["card", cardLabel],
    ]) {
      const badge = renderToStaticMarkup(
        jsxRuntime.jsx(statusBadge.OrderStatusBadge, { status, paymentMethod }),
      );
      assert.ok(badge.endsWith(`>${label}</span>`));
    }
  }
});
