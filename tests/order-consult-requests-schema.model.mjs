// 실행: node --test tests/order-consult-requests-schema.model.mjs
// ORDERS_PGLITE_MODULE에 격리 실행용 PGlite 모듈의 파일 URL을 지정할 수 있다.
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
  ).replaceAll("\r\n", "\n");

const shipping = { product_id: randomUUID(), quantity: 1 };
const consultation = { product_id: randomUUID(), quantity: 2 };
const memberId = randomUUID();
const adminId = randomUUID();
const question = "질문 첫 줄\n다음 줄";

async function asRole(role, work, member = "") {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [
    member,
  ]);
  await db.exec(`set role ${role}`);
  try {
    return await work();
  } finally {
    await db.exec("reset role; reset request.jwt.claim.sub");
  }
}

function orderArgs({
  requestKey = randomUUID(),
  items = [consultation],
  address,
} = {}) {
  return [
    requestKey,
    memberId,
    "테스트 주문자",
    "010-0000-0000",
    "consult@example.invalid",
    address ? "12345" : null,
    address ?? null,
    null,
    0,
    JSON.stringify(items),
  ];
}

async function createConsult({
  birthDate = "1900-01-01",
  calendar = "solar",
  birthTime = null,
  gender = "female",
  text = question,
  ...order
} = {}) {
  const { rows } = await db.query(
    `select * from public.create_shop_consult_order(
      $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15
    )`,
    [...orderArgs(order), birthDate, calendar, birthTime, gender, text],
  );
  return rows[0];
}

async function requests() {
  const { rows } = await db.query(`
    select birth_date, calendar, birth_time::text, gender, question
    from public.order_consult_requests order by order_id
  `);
  return rows;
}

const p0001 = (message) => ({ code: "P0001", message });
const denied = { code: "42501" };

before(async () => {
  const foundation = readMigration("20261102035714_reservations_schema");
  const adminHelpers = foundation.match(
    /create function private\.set_updated_at\(\)[\s\S]*?(?=create function private\.handle_new_user)/,
  )[0];
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create schema private;
    create table auth.users (id uuid primary key);
    create table public.profiles (id uuid primary key, role text not null);
    alter table public.profiles enable row level security;
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    ${adminHelpers}
    grant usage on schema auth, public, private to anon, authenticated;
    grant usage on schema public to service_role;
    alter default privileges in schema public
      grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public
      grant all on functions to anon, authenticated, service_role;
  `);
  for (const name of [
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
    "20261209120000_shop_no_shipping_products",
    "20261209130000_order_consult_requests",
  ]) {
    await db.exec(readMigration(name));
  }
  await db.query("insert into auth.users values ($1), ($2)", [
    memberId,
    adminId,
  ]);
  await db.query(
    "insert into public.profiles values ($1, 'user'), ($2, 'admin')",
    [memberId, adminId],
  );
  await db.query(
    `insert into public.products
      (id, name, description, price, shipping_fee, is_published, requires_shipping)
    values ($1, '배송 상품', '설명', 12000, 3000, true, true),
           ($2, '상담 상품', '설명', 20000, 0, true, false)`,
    [shipping.product_id, consultation.product_id],
  );
});

after(() => db.close());

test("배송 없는 주문과 상담 정보가 함께 생성되고 시각 모름을 null로 저장한다", async () => {
  const order = await asRole("service_role", () => createConsult());
  assert.match(order.order_number, /^O-\d{8}-\d+$/);
  assert.deepEqual(order, {
    order_number: order.order_number,
    subtotal_amount: "40000",
    shipping_fee_amount: "0",
    total_amount: "40000",
    order_status: "pending_payment",
    replayed: false,
  });
  const { rows } = await db.query(
    `select o.requires_shipping, r.created_at = o.created_at as same_time
     from public.orders o join public.order_consult_requests r on r.order_id = o.id
     where o.order_no = $1`,
    [order.order_number],
  );
  assert.deepEqual(rows, [{ requires_shipping: false, same_time: true }]);
  assert.deepEqual(await requests(), [
    {
      birth_date: "1900-01-01",
      calendar: "solar",
      birth_time: null,
      gender: "female",
      question,
    },
  ]);
});

test("배송 상품만 담거나 배송 없는 상품과 섞으면 주문·항목·상담 정보가 남지 않는다", async () => {
  const count = async () =>
    (
      await db.query(`
    select (select count(*) from public.orders) as orders,
           (select count(*) from public.order_items) as items,
           (select count(*) from public.order_consult_requests) as requests,
           (select sum(last_no) from private.order_counters) as counter
  `)
    ).rows;
  const before = await count();
  await asRole("service_role", async () => {
    for (const options of [
      { items: [shipping, consultation] },
      { items: [shipping] },
      { items: [shipping], address: "테스트 주소" },
    ]) {
      await assert.rejects(
        createConsult(options),
        p0001("SHOP_CONSULT_REQUIRES_NO_SHIPPING"),
      );
    }
  });
  assert.deepEqual(await count(), before);
});

test("음력과 윤달의 30일은 문자열 그대로 저장하고 재전송에서 비교한다", async () => {
  for (const calendar of ["lunar", "lunar_leap"]) {
    const birthDate = "2001-02-30";
    const options = { requestKey: randomUUID(), birthDate, calendar };
    const order = await asRole("service_role", async () => {
      const original = await createConsult(options);
      assert.deepEqual(await createConsult(options), {
        ...original,
        replayed: true,
      });
      await assert.rejects(
        createConsult({ ...options, birthDate: "2001-02-29" }),
        p0001("ORDER_IDEMPOTENCY_CONFLICT"),
      );
      return original;
    });
    const { rows } = await db.query(
      `select r.birth_date, r.calendar from public.order_consult_requests r
       join public.orders o on o.id = r.order_id where o.order_no = $1`,
      [order.order_number],
    );
    assert.deepEqual(rows, [{ birth_date: birthDate, calendar }]);
  }
});

test("유효하지 않은 상담 정보는 거절하고 주문을 되돌린다", async () => {
  const {
    rows: [{ ordered_today, tomorrow, yesterday }],
  } = await db.query(`
    select day::text as ordered_today, (day + 1)::text as tomorrow, (day - 1)::text as yesterday
    from (select (now() at time zone 'Asia/Seoul')::date as day) local_date
  `);
  for (const options of [
    { birthDate: null },
    { birthDate: "1899-12-31" },
    { birthDate: ordered_today },
    { birthDate: tomorrow },
    { birthDate: ordered_today, calendar: "lunar" },
    { birthDate: tomorrow, calendar: "lunar_leap" },
    { birthDate: "infinity" },
    { birthDate: "2001-02-30" },
    { birthDate: "2001-02-29" },
    { birthDate: "2026-1-1" },
    { birthDate: " " },
    { birthDate: "2026-01-01\n" },
    { birthDate: "2001-13-01", calendar: "lunar" },
    { birthDate: "2001-01-00", calendar: "lunar_leap" },
    { birthDate: "2001-01-31", calendar: "lunar" },
    { birthDate: "2001-01-31", calendar: "lunar_leap" },
    { calendar: null },
    { calendar: "gregorian" },
    { gender: null },
    { gender: "unknown" },
    { text: null },
    { text: "" },
    { text: "가".repeat(501) },
    { text: " 질문" },
    { text: "질문\n" },
    { text: "질문\u00a0" },
    { text: "질\t문" },
    { text: "질\r문" },
    { text: "질\u0001문" },
    { text: "질\u007f문" },
    { text: "질\u0085문" },
  ]) {
    const requestKey = randomUUID();
    await asRole("service_role", () =>
      assert.rejects(
        createConsult({ ...options, requestKey }),
        p0001("ORDER_CONSULT_INVALID"),
      ),
    );
    const { rows } = await db.query(
      "select id from public.orders where request_key = $1",
      [requestKey],
    );
    assert.deepEqual(rows, []);
  }
  for (const valid of ["글", "가".repeat(500), "질\r\n문"]) {
    await asRole("service_role", () =>
      createConsult({
        birthDate: yesterday,
        gender: "male",
        text: valid,
      }),
    );
  }
});

test("생년월일은 세션 설정과 무관하게 한국 시간의 주문일과 비교한다", async () => {
  await db.exec("set time zone 'UTC'; set datestyle = 'SQL, DMY'");
  try {
    const { rows } = await db.query(`
      select private.is_valid_order_consult_request(
        '2025-12-31', 'solar', 'female', '질문', timestamptz '2025-12-31 15:00:00+00'
      ) as prior_day, private.is_valid_order_consult_request(
        '2026-01-01', 'lunar', 'female', '질문', timestamptz '2025-12-31 15:00:00+00'
      ) as same_day, private.is_valid_order_consult_request(
        '2000-02-29', 'solar', 'female', '질문', timestamptz '2025-12-31 15:00:00+00'
      ) as leap_day
    `);
    assert.deepEqual(rows, [
      { prior_day: true, same_day: false, leap_day: true },
    ]);
  } finally {
    await db.exec("reset time zone; reset datestyle");
  }
});

test("같은 키로 재전송하면 주문을 재사용하고 상담 정보가 달라지면 충돌한다", async () => {
  const requestKey = randomUUID();
  await asRole("service_role", async () => {
    const original = await createConsult({ requestKey });
    assert.deepEqual(await createConsult({ requestKey }), {
      ...original,
      replayed: true,
    });
    for (const changed of [
      { birthDate: "1990-01-01" },
      { calendar: "lunar" },
      { birthTime: "09:30:00" },
      { gender: "male" },
      { text: "다른 질문" },
      { items: [{ ...consultation, quantity: 1 }] },
    ]) {
      await assert.rejects(
        createConsult({ requestKey, ...changed }),
        p0001("ORDER_IDEMPOTENCY_CONFLICT"),
      );
    }
    const legacyKey = randomUUID();
    await db.query(
      `select * from public.create_shop_order($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      orderArgs({ requestKey: legacyKey }),
    );
    await assert.rejects(
      createConsult({ requestKey: legacyKey }),
      p0001("ORDER_IDEMPOTENCY_CONFLICT"),
    );
  });
  const { rows } = await db.query(
    `select r.question, r.birth_time from public.order_consult_requests r
      join public.orders o on o.id = r.order_id where o.request_key = $1`,
    [requestKey],
  );
  assert.deepEqual(rows, [{ question, birth_time: null }]);
});

test("비회원과 일반 회원은 상담 정보에 접근할 수 없고 관리자는 조회만 한다", async () => {
  for (const [role, member] of [
    ["anon", ""],
    ["authenticated", memberId],
    ["authenticated", adminId],
  ]) {
    await asRole(
      role,
      async () => {
        if (role === "anon") {
          await assert.rejects(requests(), denied);
        } else if (member === adminId) {
          assert.ok(
            (await requests()).some((row) => row.question === question),
          );
        } else {
          assert.deepEqual(await requests(), []);
        }
        await assert.rejects(createConsult(), denied);
        await assert.rejects(
          db.query("select public.purge_order_consult_requests(now())"),
          denied,
        );
        await assert.rejects(
          db.query("delete from public.order_consult_requests"),
          denied,
        );
      },
      member,
    );
  }
  for (const role of ["anon", "authenticated", "service_role"]) {
    await asRole(role, async () => {
      await assert.rejects(
        db.query("insert into public.order_consult_requests default values"),
        denied,
      );
      await assert.rejects(
        db.query("update public.order_consult_requests set question = '변경'"),
        denied,
      );
    });
  }
});

test("기준보다 오래된 상담 정보만 파기하고 주문은 유지하며 재전송으로 복구되지 않는다", async () => {
  const old = randomUUID();
  const boundary = randomUUID();
  await asRole("service_role", async () => {
    await createConsult({ requestKey: old });
    await createConsult({ requestKey: boundary, birthTime: "09:30:00" });
  });
  await db.query(
    `
    update public.order_consult_requests r
    set created_at = case when o.request_key = $1 then timestamptz '2025-01-01 00:00:00+09'
      else timestamptz '2025-01-01 00:00:01+09' end
    from public.orders o where r.order_id = o.id and o.request_key in ($1, $2)
  `,
    [old, boundary],
  );
  await asRole("service_role", async () => {
    const purge = () =>
      db.query("select public.purge_order_consult_requests($1) as deleted", [
        "2025-01-01 00:00:01+09",
      ]);
    assert.deepEqual((await purge()).rows, [{ deleted: 1 }]);
    assert.deepEqual((await purge()).rows, [{ deleted: 0 }]);
    await assert.rejects(
      createConsult({ requestKey: old }),
      p0001("ORDER_IDEMPOTENCY_CONFLICT"),
    );
    assert.equal(
      (await createConsult({ requestKey: boundary, birthTime: "09:30:00" }))
        .replayed,
      true,
    );
  });
  const { rows } = await db.query(
    `
    select o.request_key, r.birth_time::text from public.orders o
    left join public.order_consult_requests r on r.order_id = o.id
    where o.request_key in ($1, $2)
  `,
    [old, boundary],
  );
  assert.deepEqual(
    new Map(rows.map((row) => [row.request_key, row.birth_time])),
    new Map([
      [old, null],
      [boundary, "09:30:00"],
    ]),
  );
  await db.query("delete from public.orders where request_key = $1", [
    boundary,
  ]);
  assert.equal(
    (await requests()).some((row) => row.birth_time === "09:30:00"),
    false,
  );
});
