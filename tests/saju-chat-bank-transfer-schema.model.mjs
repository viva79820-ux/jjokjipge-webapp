// 새 로컬 PostgreSQL을 initdb로 시작한 뒤 실행한다.
// SAJU_BANK_TEST_PG_MODULE은 pg 모듈의 절대 경로, SAJU_BANK_TEST_PG_PORT는 격리 포트다.
// node --test tests/saju-chat-bank-transfer-schema.model.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { setTimeout } from "node:timers/promises";

const modulePath = process.env.SAJU_BANK_TEST_PG_MODULE;
const port = Number(process.env.SAJU_BANK_TEST_PG_PORT);
assert.ok(modulePath && port > 1024, "격리 DB의 모듈 경로와 포트가 필요하다.");
const { Client } = createRequire(import.meta.url)(modulePath);
const dbName = "bank_transfer_" + randomUUID().replaceAll("-", "");
const migrationDir = new URL("../supabase/migrations/", import.meta.url);
const filename = "20261209170000_saju_chat_bank_transfer.sql";
const liveMethod = "20261209160000_saju_orders_live_payment_method.sql";
const reportBank = "20261209180000_saju_orders_bank_transfer.sql";
const kcpMethod = "20261218120000_kcp_payment_method.sql";
const adminId = randomUUID();
const clients = [];
let control;
let owner;
let server;
let concurrent;
let dbCreated = false;
let legacyFunctions;
let legacyOrder;
let legacyRefund;

async function connect(database) {
  const client = new Client({
    host: "127.0.0.1",
    port,
    database,
    user: "postgres",
    statement_timeout: 10000,
  });
  await client.connect();
  clients.push(client);
  return client;
}

async function row(client, sql, values = []) {
  return (await client.query(sql, values)).rows[0];
}

function insertPortone() {
  return row(
    owner,
    "insert into public.saju_chat_orders (request_key,payment_id,amount,currency) values ($1,$2,9900,'KRW') returning *",
    [randomUUID(), randomUUID()],
  );
}

async function functionDefinitions() {
  return (
    await owner.query(
      "select oid::regprocedure::text as signature, replace(pg_get_functiondef(oid), chr(13), '') as definition, proacl::text from pg_proc where pronamespace = 'public'::regnamespace and proname ~ 'saju_chat' order by signature",
    )
  ).rows;
}

before(async () => {
  control = await connect("postgres");
  for (const role of ["anon", "authenticated", "service_role"]) {
    if (
      !(await row(control, "select 1 from pg_roles where rolname = $1", [role]))
    ) {
      await control.query(
        "create role " + role + (role === "service_role" ? " bypassrls" : ""),
      );
    }
  }
  await control.query("create database " + dbName);
  dbCreated = true;
  owner = await connect(dbName);
  // Supabase가 제공하는 스키마와 기본 권한만 모형으로 만든다.
  await owner.query(
    "create schema auth; create schema storage; create schema extensions;" +
      "create table auth.users (id uuid primary key, raw_user_meta_data jsonb default '{}');" +
      "create function auth.uid() returns uuid language sql as $$ select null::uuid $$;" +
      "create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);" +
      "create table storage.objects (id uuid primary key, bucket_id text, name text);" +
      "create function storage.foldername(name text) returns text[] language sql as $$ select string_to_array(name, '/') $$;" +
      "alter table storage.objects enable row level security;" +
      "alter default privileges in schema public grant all on tables to anon, authenticated, service_role;" +
      "alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;",
  );
  const migrations = readdirSync(migrationDir).filter(
    (name) => name.endsWith(".sql") && name < filename,
  );
  if (!migrations.includes(liveMethod)) migrations.push(liveMethod);
  for (const name of migrations.sort()) {
    const sql =
      name === liveMethod && !readdirSync(migrationDir).includes(liveMethod)
        ? execFileSync(
            "git",
            [
              "show",
              "origin/db/saju-orders-live-payment-method:supabase/migrations/" +
                liveMethod,
            ],
            {
              encoding: "utf8",
              cwd: new URL("..", import.meta.url),
            },
          )
        : readFileSync(new URL(name, migrationDir), "utf8");
    try {
      await owner.query(sql);
    } catch (cause) {
      throw new Error(name + " 적용 실패: " + cause.message, { cause });
    }
  }
  legacyFunctions = await functionDefinitions();
  legacyOrder = await insertPortone();
  legacyRefund = await row(
    owner,
    "insert into public.saju_chat_partial_refunds (id,order_id,reviewed_by,received_at,eligibility_basis) values ($1,$2,$3,now(),'fixture') returning *",
    [randomUUID(), legacyOrder.id, adminId],
  );
  await owner.query(readFileSync(new URL(filename, migrationDir), "utf8"));
  server = await connect(dbName);
  concurrent = await connect(dbName);
  await server.query("set role service_role");
  await concurrent.query("set role service_role");
});

after(async () => {
  await Promise.all(
    clients.filter((db) => db !== control).map((db) => db.end()),
  );
  try {
    if (dbCreated) await control.query("drop database " + dbName);
  } finally {
    await control?.end();
  }
});

async function bankOrder(overrides = {}) {
  const user = randomUUID();
  await owner.query("insert into auth.users (id) values ($1)", [user]);
  const values = {
    user_id: user,
    request_key: randomUUID(),
    amount: 9900,
    currency: "KRW",
    payment_method: "bank_transfer",
    depositor_name: "테스트 입금자",
    character_key: "mago",
    created_at: "2026-12-01T00:00:00Z",
    deposit_due_at: "2026-12-02T00:00:00Z",
    ...overrides,
  };
  const columns = Object.keys(values);
  const parameters = columns.map((_, index) => "$" + (index + 1));
  return row(
    server,
    "insert into public.saju_chat_orders (" +
      columns.join(",") +
      ") values (" +
      parameters.join(",") +
      ") returning *",
    Object.values(values),
  );
}

function confirm(order, actor = adminId, client = server) {
  return row(
    client,
    "select * from public.confirm_saju_chat_order_deposit($1,$2)",
    [order.id, actor],
  );
}

async function refundFixture() {
  const order = await bankOrder();
  const pass = await confirm(order);
  const thread = await row(
    owner,
    "insert into public.saju_chat_threads (user_id,character_key,gender,birth_input,chart,chart_version) values ($1,'mago','female','{}','{}','fixture') returning id",
    [order.user_id],
  );
  return { order, pass, thread, refundId: randomUUID() };
}

function beginUse(fixture, requestId) {
  return row(
    server,
    "select * from public.begin_saju_chat_pass_use($1,$2,$3)",
    [requestId, fixture.order.user_id, fixture.thread.id],
  );
}

async function saveAnswer(fixture, requestId) {
  await server.query(
    "select public.save_saju_chat_pass_answer($1,$2,'질문','{}','fixture')",
    [requestId, fixture.thread.id],
  );
}

function prepare(fixture, kind, id = fixture.refundId) {
  const sql =
    kind === "full"
      ? "prepare_saju_chat_full_refund"
      : "prepare_saju_chat_partial_refund";
  return row(
    server,
    "select * from public." + sql + "($1,$2,$3,now(),'fixture')",
    [fixture.order.id, id, adminId],
  );
}

function apply(fixture, kind, reference, amount, actor = adminId) {
  const sql =
    kind === "full"
      ? "apply_saju_chat_bank_full_refund"
      : "apply_saju_chat_bank_partial_refund";
  return row(server, "select * from public." + sql + "($1,$2,$3,$4)", [
    fixture.refundId,
    reference,
    amount,
    actor,
  ]);
}

test("무통장 주문 제약과 기존 포트원 주문·환불의 기본값", async () => {
  const oldOrder = await row(
    owner,
    "select * from public.saju_chat_orders where id=$1",
    [legacyOrder.id],
  );
  const oldRefund = await row(
    owner,
    "select * from public.saju_chat_partial_refunds where id=$1",
    [legacyRefund.id],
  );
  assert.deepEqual(oldOrder, {
    ...legacyOrder,
    payment_method: "portone_test",
    depositor_name: null,
    character_key: null,
    deposit_due_at: null,
    deposit_confirmed_by: null,
  });
  assert.deepEqual(oldRefund, {
    ...legacyRefund,
    refund_kind: "partial",
    bank_refund_reference: null,
    applied_by: null,
  });
  assert.equal((await insertPortone()).payment_method, "portone_test");
  assert.equal((await bankOrder()).payment_id, null);
  for (const overrides of [
    { payment_method: "unknown" },
    { payment_method: "portone_test" },
    { payment_id: "not-allowed" },
    { depositor_name: null },
    { depositor_name: " \t" },
    { character_key: null },
    { deposit_due_at: null },
    { deposit_due_at: "infinity" },
    { deposit_due_at: "2026-12-01T00:00:00Z" },
    { deposit_due_at: "2026-12-02T00:00:00.001Z" },
    { deposit_confirmed_by: adminId },
  ]) {
    await assert.rejects(bankOrder(overrides), { code: "23514" });
  }
  await assert.rejects(bankOrder({ character_key: "unknown" }), {
    code: "23503",
  });
  await assert.rejects(
    owner.query(
      "update public.saju_chat_orders set payment_id=$1 where id=$2",
      [oldOrder.payment_id, (await insertPortone()).id],
    ),
    { code: "23505" },
  );
});

test("두 세션이 기한 지난 주문을 확인해도 상담권 하나를 발급한다", async () => {
  const order = await bankOrder();
  await assert.rejects(confirm(order, null), /SAJU_CHAT_ORDER_INVALID_ADMIN/);
  await server.query("begin");
  let second;
  try {
    const first = await confirm(order);
    second = confirm(order, randomUUID(), concurrent).then(
      (result) => ({ result }),
      (error) => ({ error }),
    );
    let blocked;
    for (let attempt = 0; attempt < 100 && !blocked; attempt++) {
      ({ blocked } = await row(
        owner,
        "select $1::integer = any(pg_blocking_pids($2)) as blocked",
        [server.processID, concurrent.processID],
      ));
      if (!blocked) await setTimeout(20);
    }
    assert.ok(blocked, "둘째 확인이 첫째 확인의 주문 잠금을 기다려야 한다.");
    await server.query("commit");
    assert.deepEqual(await second, { result: first });
    assert.deepEqual(await confirm(order), first);
    const stored = await row(
      owner,
      "select * from public.saju_chat_orders where id=$1",
      [order.id],
    );
    assert.equal(stored.deposit_confirmed_by, adminId);
    assert.deepEqual(stored.paid_at, first.paid_at);
    assert.ok(first.paid_at > order.deposit_due_at);
    assert.equal(first.questions_total, 10);
    assert.equal(first.expires_at - first.paid_at, 14 * 24 * 60 * 60 * 1000);
    assert.deepEqual(
      await row(
        owner,
        "select count(*)::int as count from public.saju_chat_passes where order_id=$1",
        [order.id],
      ),
      { count: 1 },
    );
  } finally {
    await server.query("rollback");
    await second;
  }
  for (const overrides of [{ amount: 9999 }, { currency: "USD" }]) {
    const invalid = await bankOrder(overrides);
    await assert.rejects(confirm(invalid), /SAJU_CHAT_ORDER_INVALID_PAYMENT/);
    assert.equal(
      (
        await row(
          owner,
          "select payment_status from public.saju_chat_orders where id=$1",
          [invalid.id],
        )
      ).payment_status,
      "pending",
    );
  }
  await assert.rejects(confirm(legacyOrder), /SAJU_CHAT_ORDER_INVALID_PAYMENT/);
  await assert.rejects(
    confirm(await bankOrder({ user_id: null })),
    /SAJU_CHAT_ORDER_NO_MEMBER/,
  );
});

test("상담권 발급이 실패하면 입금 확인도 함께 취소된다", async () => {
  const order = await bankOrder();
  await owner.query(
    "alter table public.saju_chat_passes add constraint fixture_reject_issuance check (amount <> 9900) not valid",
  );
  try {
    await assert.rejects(confirm(order), {
      code: "23514",
      constraint: "fixture_reject_issuance",
    });
    const stored = await row(
      owner,
      "select payment_status, paid_at, deposit_confirmed_by from public.saju_chat_orders where id=$1",
      [order.id],
    );
    assert.deepEqual(stored, {
      payment_status: "pending",
      paid_at: null,
      deposit_confirmed_by: null,
    });
  } finally {
    await owner.query(
      "alter table public.saju_chat_passes drop constraint fixture_reject_issuance",
    );
  }
  assert.equal((await confirm(order)).order_id, order.id);
});

test("자동 취소는 기한 72시간 경계부터 무통장 대기 주문만 처리한다", async () => {
  const draft = await bankOrder({
    created_at: "2026-12-01T00:00:00.000Z",
    deposit_due_at: "2026-12-01T01:00:00.000Z",
  });
  const expire = async (now) =>
    (
      await row(
        server,
        "select public.expire_saju_chat_unpaid_orders($1) as count",
        [now],
      )
    ).count;
  assert.equal(await expire("2026-12-04T00:59:59.999Z"), 0);
  assert.equal(await expire("2026-12-04T01:00:00.000Z"), 1);
  assert.equal(await expire("2026-12-04T01:00:00.000Z"), 0);
  await assert.rejects(confirm(draft), /SAJU_CHAT_ORDER_NOT_PENDING/);
  assert.equal(
    (
      await row(
        owner,
        "select payment_status from public.saju_chat_orders where id=$1",
        [legacyOrder.id],
      )
    ).payment_status,
    "pending",
  );
});

test("은행 부분 환불은 질문 종료 후 비례 금액을 확정하고 같은 증빙만 재사용한다", async () => {
  const f = await refundFixture();
  assert.equal(
    await row(server, "select * from public.consume_saju_chat_pass($1)", [
      f.order.user_id,
    ]),
    undefined,
  );
  const first = randomUUID();
  assert.equal((await beginUse(f, first)).remaining, 9);
  await saveAnswer(f, first);
  const second = randomUUID();
  assert.equal((await beginUse(f, second)).remaining, 8);
  const waiting = await prepare(f, "partial");
  assert.equal(waiting.expected_amount, null);
  assert.equal((await beginUse(f, second)).use_state, "in_progress");
  assert.equal(await beginUse(f, randomUUID()), undefined);
  await assert.rejects(
    row(server, "select * from public.issue_saju_chat_pass($1)", [f.order.id]),
    /SAJU_CHAT_ORDER_REFUND_LOCKED/,
  );
  await assert.rejects(
    prepare(f, "full", randomUUID()),
    /PARTIAL_REFUND_INVALID_STATE/,
  );
  await assert.rejects(
    apply(f, "partial", "bank-partial", 8910),
    /BANK_REFUND_INVALID_STATE/,
  );
  assert.equal(
    (
      await row(
        server,
        "select public.release_saju_chat_pass_use($1) as remaining",
        [second],
      )
    ).remaining,
    9,
  );
  const ready = await prepare(f, "partial");
  assert.equal(ready.id, waiting.id);
  assert.equal(ready.questions_to_revoke, 9);
  assert.equal(ready.expected_amount, 8910);
  await assert.rejects(
    apply(f, "partial", "bank-partial", 8909),
    /BANK_REFUND_PAYMENT_MISMATCH/,
  );
  await assert.rejects(
    row(
      server,
      "select * from public.apply_saju_chat_partial_refund($1,null,'pg-proof',8910,8910)",
      [f.refundId],
    ),
    /PARTIAL_REFUND_PAYMENT_MISMATCH/,
  );
  const refund = await apply(f, "partial", "bank-partial", 8910);
  assert.equal(refund.applied_by, adminId);
  assert.equal(refund.portone_cancellation_id, null);
  assert.deepEqual(
    await apply(f, "partial", "bank-partial", 8910, randomUUID()),
    refund,
  );
  await assert.rejects(
    apply(f, "partial", "other-proof", 8910),
    /BANK_REFUND_PAYMENT_MISMATCH/,
  );
  assert.equal((await confirm(f.order)).payment_status, "partially_refunded");
  assert.equal(await beginUse(f, randomUUID()), undefined);
  assert.equal(
    (
      await row(
        owner,
        "select payment_status from public.saju_chat_orders where id=$1",
        [f.order.id],
      )
    ).payment_status,
    "paid",
  );
});

test("은행 전액 환불은 질문을 기다리고 준비 취소와 증빙 중복을 처리한다", async () => {
  const f = await refundFixture();
  const request = randomUUID();
  await beginUse(f, request);
  assert.equal((await prepare(f, "full")).expected_amount, null);
  assert.equal(await beginUse(f, randomUUID()), undefined);
  const voided = await row(
    server,
    "select * from public.void_saju_chat_partial_refund($1)",
    [f.refundId],
  );
  assert.ok(voided.voided_at);
  const newRequest = randomUUID();
  assert.equal((await beginUse(f, newRequest)).use_state, "started");
  f.refundId = randomUUID();
  const waiting = await prepare(f, "full");
  assert.equal(waiting.expected_amount, null);
  await saveAnswer(f, request);
  await saveAnswer(f, newRequest);
  const ready = await prepare(f, "full");
  assert.equal(ready.expected_amount, 9900);
  assert.equal(ready.questions_to_revoke, 8);
  await assert.rejects(
    row(server, "select public.apply_saju_chat_full_refund($1,null,9900)", [
      f.order.id,
    ]),
    /SAJU_CHAT_REFUND_PAYMENT_MISMATCH/,
  );
  await assert.rejects(
    apply(f, "full", "bank-partial", 9900),
    /BANK_REFUND_PAYMENT_MISMATCH/,
  );
  const refund = await apply(f, "full", "bank-full", 9900);
  assert.equal(refund.refund_kind, "full");
  assert.deepEqual(await apply(f, "full", "bank-full", 9900), refund);
  await assert.rejects(
    apply(f, "full", "new-full-proof", 9900),
    /BANK_REFUND_PAYMENT_MISMATCH/,
  );
  assert.equal((await confirm(f.order)).payment_status, "refunded");
  assert.equal(
    (
      await row(
        owner,
        "select payment_status from public.saju_chat_orders where id=$1",
        [f.order.id],
      )
    ).payment_status,
    "refunded",
  );
});

test("DB 자체가 결제수단과 다른 환불 증빙을 거절한다", async () => {
  const f = await refundFixture();
  await prepare(f, "full");
  await assert.rejects(
    server.query(
      "update public.saju_chat_partial_refunds set applied_at=now(), portone_cancellation_id='wrong' where id=$1",
      [f.refundId],
    ),
    { code: "23514", constraint: "saju_chat_refund_payment_method_check" },
  );
  await assert.rejects(
    server.query(
      "update public.saju_chat_partial_refunds set applied_at=now(), bank_refund_reference='wrong', applied_by=$2, expected_amount=1, questions_to_revoke=1 where id=$1",
      [legacyRefund.id, adminId],
    ),
    { code: "23514", constraint: "saju_chat_refund_payment_method_check" },
  );
  await assert.rejects(
    server.query(
      "update public.saju_chat_orders set payment_method='portone_test', payment_id='wrong' where id=$1",
      [f.order.id],
    ),
    {
      code: "23514",
      constraint: "saju_chat_order_payment_method_change_check",
    },
  );
});

test("추가 함수의 실행 권한과 빈 search_path를 제한한다", async () => {
  const rows = (
    await owner.query(
      "select proname, proconfig, has_function_privilege('service_role',oid,'execute') as service, has_function_privilege('anon',oid,'execute') as anon, has_function_privilege('authenticated',oid,'execute') as authenticated from pg_proc where proname ~ '^(check_saju_chat_(order_payment_method_change|refund_payment_method)|confirm_saju_chat_order_deposit|expire_saju_chat_unpaid_orders|prepare_saju_chat_(full_)?refund|apply_saju_chat_bank(_full|_partial)?_refund)$'",
    )
  ).rows;
  assert.equal(rows.length, 9);
  for (const rpc of rows) {
    assert.deepEqual(rpc.proconfig, ['search_path=""']);
    assert.equal(rpc.service, true, rpc.proname);
    assert.equal(rpc.anon, false, rpc.proname);
    assert.equal(rpc.authenticated, false, rpc.proname);
  }
});

test("송금 환불은 주문과 5년간 보관하고 되돌리기는 기존 정의를 복원한다", async () => {
  const f = await refundFixture();
  await prepare(f, "full");
  await apply(f, "full", "retention-proof", 9900);
  const refundExists = () =>
    row(owner, "select id from public.saju_chat_partial_refunds where id=$1", [
      f.refundId,
    ]);
  const purge = (offset) =>
    server.query(
      "select public.purge_saju_chat_retention($1::timestamptz + $2::interval)",
      [f.pass.paid_at, offset],
    );
  await purge("5 years - 1 second");
  assert.ok(await refundExists());
  await purge("5 years 1 second");
  assert.equal(await refundExists(), undefined);
  assert.equal(
    await row(owner, "select id from public.saju_chat_orders where id=$1", [
      f.order.id,
    ]),
    undefined,
  );

  await bankOrder();
  const sql = readFileSync(new URL(filename, migrationDir), "utf8").replaceAll(
    "\r\n",
    "\n",
  );
  const rollback = sql
    .split("-- BEGIN ROLLBACK\n")[1]
    .split("-- END ROLLBACK")[0]
    .replace(/^-- ?/gm, "");
  await assert.rejects(
    owner.query(rollback),
    /SAJU_CHAT_BANK_TRANSFER_ROLLBACK_HAS_ORDERS/,
  );
  await owner.query("rollback");
  await owner.query(
    "delete from public.saju_chat_orders where payment_method='bank_transfer'",
  );
  await owner.query(rollback);
  assert.deepEqual(await functionDefinitions(), legacyFunctions);
  assert.equal((await insertPortone()).payment_method, undefined);
  await assert.rejects(
    owner.query(
      "insert into public.saju_chat_orders(request_key,amount,currency) values ('restored',9900,'KRW')",
    ),
    { code: "23502" },
  );
});

test("최종 상담권 제약에서 KCP와 포트원을 쓰고 무통장 증빙은 섞이지 않는다", async () => {
  for (const name of [filename, reportBank, kcpMethod]) {
    await owner.query(readFileSync(new URL(name, migrationDir), "utf8"));
  }
  const bank = await bankOrder();
  assert.equal(bank.kcp_tno, null);
  await assert.rejects(bankOrder({ kcp_tno: randomUUID() }), {
    code: "23514",
    constraint: "saju_chat_orders_kcp_tno_check",
  });
  assert.equal((await insertPortone()).payment_method, "portone_test");

  for (const method of ["portone_live", "kcp_test", "kcp_live"]) {
    const id = randomUUID();
    const shopId = `c${id.replaceAll("-", "")}`;
    const order = await row(
      server,
      `insert into public.saju_chat_orders (id, request_key, payment_id, payment_method, amount, currency)
      values ($1, $2, $3, $4, 9900, 'KRW') returning *`,
      [id, randomUUID(), shopId, method],
    );
    assert.equal(order.payment_id, shopId);
    assert.equal(order.kcp_tno, null);
    await assert.rejects(confirm(order), /SAJU_CHAT_ORDER_INVALID_PAYMENT/);
    if (method === "portone_live") continue;
    await assert.rejects(
      server.query(
        "update public.saju_chat_orders set depositor_name = '검수' where id = $1",
        [id],
      ),
      { code: "23514", constraint: "saju_chat_orders_payment_method_check" },
    );
    await assert.rejects(
      server.query(
        "update public.saju_chat_orders set payment_status = 'paid', paid_at = now() where id = $1",
        [id],
      ),
      { code: "23514", constraint: "saju_chat_orders_kcp_tno_check" },
    );
    const tno = randomUUID();
    const paid = await row(
      server,
      "update public.saju_chat_orders set payment_status = 'paid', paid_at = now(), kcp_tno = $2 where id = $1 returning *",
      [id, tno],
    );
    assert.equal(paid.kcp_tno, tno);
  }
});
