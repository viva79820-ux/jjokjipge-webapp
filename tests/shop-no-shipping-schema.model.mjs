// 실행: node --test tests/shop-no-shipping-schema.model.mjs
// PGlite는 ORDERS_PGLITE_MODULE이나 기존 모형과 같은 경로에서 불러온다.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test, { after, before } from "node:test";

const { PGlite } = await import(
  process.env.ORDERS_PGLITE_MODULE ||
    "../node_modules/.cache/notices-pg-runtime/node_modules/@electric-sql/pglite/dist/index.js"
);
const db = new PGlite();
const readMigration = (name) =>
  readFileSync(
    new URL(`../supabase/migrations/${name}.sql`, import.meta.url),
    "utf8",
  );

const productId = randomUUID();
const secondProductId = randomUUID();
const noShippingId = randomUUID();
const secondNoShippingId = randomUUID();
const memberId = randomUUID();
const details = ["12345", "테스트 주소", "테스트 상세"];
const withoutAddress = [null, null, null];
const shippingItems = [
  { product_id: productId, quantity: 2 },
  { product_id: secondProductId, quantity: 1 },
];
const noShippingItems = [
  { product_id: noShippingId, quantity: 1 },
  { product_id: secondNoShippingId, quantity: 2 },
];

async function asRole(role, work) {
  await db.exec(`set role ${role}`);
  try {
    return await work();
  } finally {
    await db.exec("reset role");
  }
}

async function asAdmin(work) {
  await db.exec("set shop_test.admin = 'on'");
  try {
    return await asRole("authenticated", work);
  } finally {
    await db.exec("reset shop_test.admin");
  }
}

async function createOrder({
  requestKey = randomUUID(),
  userId = null,
  address = details,
  fee = 0,
  items = shippingItems,
} = {}) {
  return asRole("service_role", async () => {
    const { rows } = await db.query(
      `select * from public.create_shop_order($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        requestKey,
        userId,
        "테스트 주문자",
        "010-0000-0000",
        "order@example.invalid",
        ...address,
        fee,
        JSON.stringify(items),
      ],
    );
    return rows[0];
  });
}

async function updateOrderStatus(orderNumber, status, trackingNumber) {
  const params = [orderNumber, status];
  const trackingUpdate =
    trackingNumber === undefined ? "" : ", tracking_number = $3";
  if (trackingUpdate) params.push(trackingNumber);
  const { rows } = await db.query(
    `update public.orders
     set status = $2${trackingUpdate}
     where order_no = $1
     returning status, tracking_number,
       payment_confirmed_at is not null as payment_confirmed,
       shipped_at is not null as shipped,
       completed_at is not null as completed`,
    params,
  );
  return rows[0];
}

async function permissions() {
  const { rows: tables } = await db.query(`
    select oid, relname, relacl::text, relrowsecurity
    from pg_class where oid in (
      'public.products'::regclass, 'public.orders'::regclass, 'public.order_items'::regclass
    ) order by oid
  `);
  const { rows: functions } = await db.query(`
    select oid, proname, proowner, proacl::text, prosecdef, proconfig, provolatile,
      pg_get_function_arguments(oid) as arguments, pg_get_function_result(oid) as result
    from pg_proc
    where pronamespace in ('public'::regnamespace, 'private'::regnamespace)
      and proname in ('create_shop_order', 'order_request_matches', 'enforce_order_transition')
    order by oid
  `);
  const { rows: policies } = await db.query(`
    select * from pg_policies where schemaname = 'public'
      and tablename in ('products', 'orders', 'order_items')
    order by tablename, policyname
  `);
  const { rows: columns } = await db.query(`
    select attrelid, attname, attacl::text from pg_attribute
    where attrelid in ('public.products'::regclass, 'public.orders'::regclass, 'public.order_items'::regclass)
      and attacl is not null order by attrelid, attnum
  `);
  const { rows: triggers } = await db.query(`
    select oid, tgfoid, tgenabled, pg_get_triggerdef(oid) as definition
    from pg_trigger where tgrelid = 'public.orders'::regclass
      and tgname = 'orders_enforce_transition'
  `);
  return { tables, functions, policies, columns, triggers };
}

let permissionsBefore;
let existingOrder;

before(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create schema private;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create function private.is_admin() returns boolean
      language sql stable security definer set search_path = ''
      as $$ select current_setting('shop_test.admin', true) is not distinct from 'on' $$;
    create function private.set_updated_at() returns trigger language plpgsql
      as $$ begin new.updated_at := now(); return new; end; $$;
    grant usage on schema auth, public, private to anon, authenticated;
    grant usage on schema public to service_role;
    alter default privileges in schema public
      grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public
      grant all on functions to anon, authenticated, service_role;
  `);
  for (const name of [
    "profiles",
    "stores",
    "counselors",
    "consult_products",
    "reservations",
    "faqs",
    "inquiries",
    "notices",
    "classes",
    "contents",
  ]) {
    await db.exec(
      `create table public.${name} (); alter table public.${name} enable row level security;`,
    );
  }
  for (const name of [
    "20261119010000_shop_products_schema",
    "20261125004138_orders_schema",
    "20261125013636_order_lookup_admin",
    "20261126093000_member_order_select",
    "20261127005622_orders_service_role_select",
    "20261130093400_shop_price_shipping",
  ]) {
    await db.exec(readMigration(name));
  }
  await db.query("insert into auth.users values ($1)", [memberId]);
  await db.query(
    `insert into public.products (id, name, description, price, shipping_fee, is_published)
     values ($1, '배송 상품 1', '설명', 12000, 3000, true),
            ($2, '배송 상품 2', '설명', 8000, 5000, true)`,
    [productId, secondProductId],
  );
  existingOrder = await createOrder();
  permissionsBefore = await permissions();
  await db.exec(readMigration("20261209120000_shop_no_shipping_products"));
  await db.query(
    `insert into public.products (id, name, description, price, shipping_fee, is_published, requires_shipping)
     values ($1, '배송 없는 상품 1', '설명', 20000, 0, true, false),
            ($2, '배송 없는 상품 2', '설명', 15000, 3000, true, false)`,
    [noShippingId, secondNoShippingId],
  );
});

after(() => db.close());

test("기존 행은 배송 대상으로 남고 배송 주문은 상품 배송비 최댓값으로 접수한다", async () => {
  const { rows } = await db.query(
    "select requires_shipping, postal_code from public.orders where order_no = $1",
    [existingOrder.order_number],
  );
  assert.deepEqual(rows, [
    { requires_shipping: true, postal_code: details[0] },
  ]);
  const { rows: products } = await db.query(
    "select requires_shipping from public.products where id in ($1, $2)",
    [productId, secondProductId],
  );
  assert.deepEqual(products, [
    { requires_shipping: true },
    { requires_shipping: true },
  ]);
  const order = await createOrder({ fee: 999 });
  assert.deepEqual(order, {
    ...existingOrder,
    order_number: order.order_number,
  });
  assert.notEqual(order.order_number, existingOrder.order_number);
  assert.equal(order.subtotal_amount, "32000");
  assert.equal(order.shipping_fee_amount, "5000");
  assert.equal(order.total_amount, "37000");
  await assert.rejects(createOrder({ address: withoutAddress }), {
    code: "P0001",
    message: "ORDER_INPUT_INVALID",
  });
});

test("배송 없는 상품만 주문하면 입금 대기와 null 주소, 배송비 0을 저장한다", async () => {
  const order = await createOrder({
    address: withoutAddress,
    items: noShippingItems,
    userId: memberId,
  });
  assert.equal(order.order_status, "pending_payment");
  assert.equal(order.total_amount, "50000");
  assert.equal(order.shipping_fee_amount, "0");
  assert.equal(order.replayed, false);
  const lookup = () =>
    db.query(
      `select requires_shipping, postal_code, address_line1, address_line2, shipping_fee
     from public.orders where order_no = $1`,
      [order.order_number],
    );
  const expected = [
    {
      requires_shipping: false,
      postal_code: null,
      address_line1: null,
      address_line2: null,
      shipping_fee: "0",
    },
  ];
  assert.deepEqual((await asRole("service_role", lookup)).rows, expected);
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [
    memberId,
  ]);
  assert.deepEqual((await asRole("authenticated", lookup)).rows, expected);
  await db.exec("reset request.jwt.claim.sub");
  assert.deepEqual((await asAdmin(lookup)).rows, expected);
});

test("관리자는 배송 없는 주문을 송장 없이 완료할 수 있고 배송 중으로 바꿀 수 없다", async () => {
  const { order_number: orderNumber } = await createOrder({
    address: withoutAddress,
    items: noShippingItems,
  });
  await asAdmin(async () => {
    const update = (status, trackingNumber) =>
      updateOrderStatus(orderNumber, status, trackingNumber);
    const invalidTransition = {
      code: "P0001",
      message: "ORDER_STATUS_TRANSITION_INVALID",
    };
    await assert.rejects(update("completed"), invalidTransition);
    assert.equal((await update("payment_confirmed")).payment_confirmed, true);
    await assert.rejects(update("shipping"), invalidTransition);
    await assert.rejects(update("shipping", "TEST-123"), invalidTransition);
    await assert.rejects(update("completed", "TEST-123"), {
      code: "P0001",
      message: "ORDER_TRACKING_NUMBER_WITHOUT_SHIPPING",
    });
    assert.deepEqual(await update("completed"), {
      status: "completed",
      tracking_number: null,
      payment_confirmed: true,
      shipped: false,
      completed: true,
    });
  });
});

test("배송 주문은 입금 확인 후 송장을 등록해 배송 중으로 바꾼 뒤 완료한다", async () => {
  const { order_number: orderNumber } = existingOrder;
  await asAdmin(async () => {
    const update = (status, trackingNumber) =>
      updateOrderStatus(orderNumber, status, trackingNumber);
    const trackingRequired = {
      code: "P0001",
      message: "ORDER_TRACKING_NUMBER_REQUIRED",
    };
    assert.equal((await update("payment_confirmed")).payment_confirmed, true);
    await assert.rejects(update("completed"), {
      code: "P0001",
      message: "ORDER_STATUS_TRANSITION_INVALID",
    });
    await assert.rejects(update("shipping"), trackingRequired);
    assert.equal((await update("shipping", "TEST-123")).shipped, true);
    await assert.rejects(update("completed", "TEST-456"), trackingRequired);
    assert.deepEqual(await update("completed"), {
      status: "completed",
      tracking_number: "TEST-123",
      payment_confirmed: true,
      shipped: true,
      completed: true,
    });
  });
});

test("배송 여부가 섞인 주문은 지정한 오류로 거절한다", async () => {
  for (const address of [details, withoutAddress]) {
    await assert.rejects(
      createOrder({ address, items: [shippingItems[0], noShippingItems[0]] }),
      { code: "P0001", message: "SHOP_ORDER_MIXED_SHIPPING" },
    );
  }
});

test("주소나 배송비가 있는 배송 없는 주문은 DB에서도 거절한다", async () => {
  const options = { items: noShippingItems, address: withoutAddress };
  for (const fields of [
    { address: details },
    { address: [null, null, "테스트 상세"] },
    { address: ["12345", null, null] },
    { address: [null, "테스트 주소", null] },
    { fee: 3000 },
    { fee: null },
  ]) {
    await assert.rejects(createOrder({ ...options, ...fields }), {
      code: "P0001",
      message: "ORDER_INPUT_INVALID",
    });
  }
  const order = await createOrder(options);
  for (const edit of [
    "postal_code = '12345'",
    "address_line1 = '테스트 주소'",
    "address_line2 = '테스트 상세'",
    "shipping_fee = 1, total = subtotal + 1",
    "requires_shipping = true",
  ]) {
    await assert.rejects(
      db.query(`update public.orders set ${edit} where order_no = $1`, [
        order.order_number,
      ]),
      { code: "23514", constraint: "orders_requires_shipping_check" },
    );
  }
  await assert.rejects(
    db.query(
      "update public.orders set postal_code = 'invalid' where order_no = $1",
      [existingOrder.order_number],
    ),
    { code: "23514", constraint: "orders_postal_code_check" },
  );
});

test("null 주소로 재전송하면 원래 주문을 돌려주고 다른 요청은 거절한다", async () => {
  const options = {
    requestKey: randomUUID(),
    address: withoutAddress,
    items: noShippingItems,
  };
  const order = await createOrder(options);
  assert.deepEqual(await createOrder(options), { ...order, replayed: true });
  await assert.rejects(createOrder({ ...options, address: details }), {
    code: "P0001",
    message: "ORDER_IDEMPOTENCY_CONFLICT",
  });
  await assert.rejects(createOrder({ ...options, fee: 1 }), {
    code: "P0001",
    message: "ORDER_INPUT_INVALID",
  });
});

test("기존 테이블과 주문 함수의 권한, RLS, 함수 시그니처와 트리거가 그대로다", async () => {
  assert.deepEqual(await permissions(), permissionsBefore);
  for (const role of ["anon", "authenticated"]) {
    await assert.rejects(
      asRole(role, () =>
        db.exec(
          "select * from public.create_shop_order(null,null,null,null,null,null,null,null,null,null)",
        ),
      ),
      { code: "42501" },
    );
  }
});
