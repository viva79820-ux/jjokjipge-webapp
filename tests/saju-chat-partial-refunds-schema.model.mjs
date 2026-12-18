// 빈 로컬 PostgreSQL에서 실행한다. 프로젝트·운영 DB 연결 정보는 쓰지 않는다.
// SAJU_PARTIAL_REFUND_PG_MODULE은 pg 모듈 경로, SAJU_PARTIAL_REFUND_PG_PORT는 임시 포트다.
// node --test tests/saju-chat-partial-refunds-schema.model.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { supabaseBootstrap } from "./saju-isolated-postgres.mjs";

const modulePath = process.env.SAJU_PARTIAL_REFUND_PG_MODULE;
const port = Number(process.env.SAJU_PARTIAL_REFUND_PG_PORT);
assert.ok(modulePath && port > 1024, "격리 DB의 모듈 경로와 포트가 필요합니다");
const { Client } = createRequire(import.meta.url)(modulePath);
const clients = [];
const migrationDir = new URL("../supabase/migrations/", import.meta.url);
const kcpMigration = "20261218120000_kcp_payment_method.sql";

async function connect() {
  const db = new Client({
    host: "127.0.0.1",
    port,
    database: "partial_refund_test",
    user: "postgres",
    statement_timeout: 7000,
  });
  await db.connect();
  clients.push(db);
  return db;
}

let admin;
let server;
let concurrent;
const reviewerId = randomUUID();
const receivedAt = "2026-12-09T10:00:00+09:00";
const eligibilityBasis = "테스트 승인 근거";
const invalidState = /PARTIAL_REFUND_INVALID_STATE/;
const paymentMismatch = /PARTIAL_REFUND_PAYMENT_MISMATCH/;

async function row(db, sql, params = []) {
  return (await db.query(sql, params)).rows[0];
}

before(async () => {
  admin = await connect();
  await admin.query(supabaseBootstrap);
  await admin.query(`
    alter default privileges in schema public
      grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public
      grant execute on functions to anon, authenticated, service_role;
  `);
  const migrations = readdirSync(migrationDir)
    .filter((name) => name.endsWith(".sql") && name <= kcpMigration)
    .sort();
  for (const name of migrations) {
    try {
      await admin.query(readFileSync(new URL(name, migrationDir), "utf8"));
    } catch (cause) {
      throw new Error(`${name} 적용 실패`, { cause });
    }
  }
  server = await connect();
  concurrent = await connect();
  await server.query("set role service_role");
  await concurrent.query("set role service_role");
});

after(async () => {
  await Promise.all(clients.map((db) => db.end()));
});

async function fixture({
  legacyUsed = 0,
  issue = true,
  method = "portone_test",
} = {}) {
  const user = randomUUID();
  await admin.query("insert into auth.users (id) values ($1)", [user]);
  const { id: thread } = await row(
    admin,
    `
    insert into public.saju_chat_threads
      (user_id, character_key, gender, birth_input, chart, chart_version)
    values ($1, 'mago', 'female', '{}', '{}', 'test') returning id`,
    [user],
  );
  const order = randomUUID();
  const kcp = method.startsWith("kcp_");
  const payment = kcp ? `c${order.replaceAll("-", "")}` : `saju-chat-${order}`;
  const tno = kcp ? randomUUID() : null;
  await server.query(
    `
    insert into public.saju_chat_orders
      (id, user_id, request_key, payment_id, amount, currency, payment_status, paid_at, payment_method, kcp_tno)
    values ($1, $2, $3, $4, 9900, 'KRW', 'paid', now(), $5, $6)`,
    [order, user, randomUUID(), payment, method, tno],
  );

  if (issue) {
    await server.query("select * from public.issue_saju_chat_pass($1)", [
      order,
    ]);
  }
  if (legacyUsed) {
    await admin.query(
      "update public.saju_chat_passes set questions_used = $1 where order_id = $2",
      [legacyUsed, order],
    );
  }

  return {
    user,
    thread,
    payment,
    order,
    tno,
    refund: randomUUID(),
    cancellation: `cancel-${randomUUID()}`,
  };
}

function prepare(f, db = server) {
  return row(
    db,
    "select * from public.prepare_saju_chat_partial_refund($1,$2,$3,$4,$5)",
    [f.order, f.refund, reviewerId, receivedAt, eligibilityBasis],
  );
}

function apply(
  f,
  {
    payment = f.payment,
    cancellation = f.cancellation,
    amount = 6930,
    total = 6930,
  } = {},
) {
  return row(
    server,
    "select * from public.apply_saju_chat_partial_refund($1,$2,$3,$4,$5)",
    [f.refund, payment, cancellation, amount, total],
  );
}

function voidRefund(f) {
  return row(server, "select * from public.void_saju_chat_partial_refund($1)", [
    f.refund,
  ]);
}

function fullRefund(f) {
  return server.query("select public.apply_saju_chat_full_refund($1,$2,9900)", [
    f.order,
    f.payment,
  ]);
}

function pass(f) {
  return row(
    server,
    "select * from public.saju_chat_passes where order_id = $1",
    [f.order],
  );
}

async function consume(f, request = randomUUID()) {
  return row(
    server,
    "select * from public.consume_saju_chat_pass_use($1,$2,$3)",
    [request, f.user, f.thread],
  );
}

async function assertBlocked(f) {
  assert.equal(
    await row(server, "select * from public.consume_saju_chat_pass($1)", [
      f.user,
    ]),
    undefined,
  );
  assert.equal(await consume(f), undefined);
}

test("답변 3개 뒤 7개에 대해 6,930원을 확정하고 두 차감 함수에서 상담권을 제외한다", async () => {
  const f = await fixture();
  for (let i = 0; i < 3; i++) {
    const request = randomUUID();
    assert.equal((await consume(f, request)).remaining, 9 - i);
    await server.query(
      "select public.save_saju_chat_pass_answer($1,$2,'질문','{}','test')",
      [request, f.thread],
    );
  }

  const prepared = await prepare(f);
  assert.equal(prepared.questions_to_revoke, 7);
  assert.equal(prepared.expected_amount, 6930);
  assert.equal(prepared.reviewed_by, reviewerId);
  assert.equal(
    prepared.received_at.toISOString(),
    new Date(receivedAt).toISOString(),
  );
  assert.equal(prepared.eligibility_basis, eligibilityBasis);
  assert.equal((await pass(f)).payment_status, "refund_pending");
  await assertBlocked(f);
  assert.deepEqual(await prepare(f), prepared);
  await assert.rejects(fullRefund(f), /SAJU_CHAT_REFUND_PASS_MISMATCH/);

  for (const args of [
    { payment: "wrong" },
    { amount: 6929 },
    { total: 9900 },
    { cancellation: " " },
    { total: null },
  ]) {
    await assert.rejects(apply(f, args), paymentMismatch);
  }
  assert.deepEqual(await prepare(f), prepared);

  const applied = await apply(f);
  assert.ok(applied.applied_at);
  assert.equal(applied.portone_cancellation_id, f.cancellation);
  assert.deepEqual(await apply(f), applied);
  assert.deepEqual(await prepare(f), applied);
  await assert.rejects(
    apply(f, { cancellation: "different" }),
    paymentMismatch,
  );
  await assert.rejects(voidRefund(f), invalidState);
  await assert.rejects(fullRefund(f), /SAJU_CHAT_REFUND_PASS_MISMATCH/);
  await assert.rejects(prepare({ ...f, refund: randomUUID() }), invalidState);
  const changedPass = await pass(f);
  assert.equal(changedPass.payment_status, "partially_refunded");
  assert.equal(changedPass.questions_used, 3);
  assert.equal(changedPass.questions_total, 10);
  await assertBlocked(f);
  assert.equal(
    (
      await row(
        server,
        "select payment_status from public.saju_chat_orders where id = $1",
        [f.order],
      )
    ).payment_status,
    "paid",
  );

  const other = await fixture({ legacyUsed: 3 });
  await prepare(other);
  await assert.rejects(
    apply(other, { cancellation: f.cancellation }),
    paymentMismatch,
  );
  assert.equal((await pass(other)).payment_status, "refund_pending");
  assert.equal((await prepare(other)).applied_at, null);
});

test("차감 중인 질문이 있으면 금액을 보류하고 횟수 복구 뒤 같은 행에서 확정한다", async () => {
  const f = await fixture({ legacyUsed: 3 });
  const request = randomUUID();
  assert.equal((await consume(f, request)).remaining, 6);
  const waiting = await prepare(f);
  assert.equal(waiting.expected_amount, null);
  assert.equal(waiting.questions_to_revoke, null);
  assert.deepEqual(await prepare(f), waiting);
  await assert.rejects(apply(f), invalidState);
  await assertBlocked(f);
  assert.equal(
    (
      await row(
        server,
        "select public.release_saju_chat_pass_use($1) as remaining",
        [request],
      )
    ).remaining,
    7,
  );
  const ready = await prepare(f);
  assert.equal(ready.id, waiting.id);
  assert.equal(ready.expected_amount, 6930);
  assert.equal(ready.questions_to_revoke, 7);
});

test("미사용·전부 사용은 무효화하고 이미 진행 중인 마지막 답변도 기다린다", async () => {
  const unused = await fixture();
  const last = await fixture({ legacyUsed: 9 });
  const request = randomUUID();
  assert.equal((await consume(last, request)).remaining, 0);
  assert.equal((await prepare(last)).voided_at, null);
  await server.query(
    "select public.save_saju_chat_pass_answer($1,$2,'질문','{}','test')",
    [request, last.thread],
  );

  for (const f of [unused, last]) {
    const voided = await prepare(f);
    assert.ok(voided.voided_at);
    assert.equal(voided.expected_amount, null);
    assert.equal(voided.questions_to_revoke, null);
    assert.equal((await pass(f)).payment_status, "paid");
    assert.deepEqual(await prepare(f), voided);
    assert.deepEqual(await voidRefund(f), voided);
    await assert.rejects(apply(f), invalidState);
  }
  // 부분 환불 대상이 아닌 미사용 상담권은 기존 전액 환불이 된다.
  await fullRefund(unused);
  await fullRefund(unused);
  assert.equal((await pass(unused)).payment_status, "refunded");
});

test("반영 전 무효화하면 새 질문과 새 환불 요청이 가능하고 주문당 유효 건은 하나다", async () => {
  const f = await fixture({ legacyUsed: 3 });
  const original = await prepare(f);
  const next = { ...f, refund: randomUUID() };
  await assert.rejects(prepare(next), invalidState);
  await assert.rejects(
    server.query(
      `
    insert into public.saju_chat_partial_refunds (id, order_id, reviewed_by, received_at, eligibility_basis)
    values ($1,$2,$3,now(),'테스트')`,
      [next.refund, f.order, reviewerId],
    ),
    { code: "23505" },
  );

  const voided = await voidRefund(f);
  assert.ok(voided.voided_at);
  assert.equal(voided.expected_amount, original.expected_amount);
  assert.deepEqual(await voidRefund(f), voided);
  assert.equal((await pass(f)).payment_status, "paid");
  assert.equal(
    (
      await row(server, "select * from public.consume_saju_chat_pass($1)", [
        f.user,
      ])
    ).remaining,
    6,
  );
  assert.equal((await prepare(next)).expected_amount, 5940);
  assert.deepEqual(await voidRefund(f), voided);
  assert.equal((await pass(f)).payment_status, "refund_pending");
  await assert.rejects(apply(f), invalidState);
  await assert.rejects(
    prepare({ ...f, order: (await fixture()).order }),
    invalidState,
  );
  await assert.rejects(prepare(await fixture({ issue: false })), invalidState);
});

test("동시 재호출은 주문 잠금을 기다리고 같은 기록을 받는다", async () => {
  const f = await fixture({ legacyUsed: 3 });
  await server.query("begin");
  let pending;
  try {
    const prepared = await prepare(f);
    pending = prepare(f, concurrent).then(
      (result) => ({ result }),
      (error) => ({ error }),
    );
    const deadline = Date.now() + 3000;
    let blocked = false;
    while (!blocked && Date.now() < deadline) {
      ({ blocked } = await row(
        admin,
        "select $1::integer = any(pg_blocking_pids($2)) as blocked",
        [server.processID, concurrent.processID],
      ));
      if (!blocked) await setTimeout(15);
    }
    assert.ok(blocked);
    await server.query("commit");
    assert.deepEqual(await pending, { result: prepared });
  } finally {
    await server.query("rollback");
    await pending;
  }
});

test("두 새 상태는 결제·만료 시각이 필요하고 결제 후 5년간 보관된다", async () => {
  const waiting = await fixture({ legacyUsed: 3 });
  const applied = await fixture({ legacyUsed: 3 });
  await prepare(waiting);
  await prepare(applied);
  await apply(applied);
  for (const f of [waiting, applied]) {
    for (const column of ["paid_at", "expires_at"]) {
      await assert.rejects(
        admin.query(
          `update public.saju_chat_passes set ${column} = null where order_id = $1`,
          [f.order],
        ),
        { code: "23514" },
      );
    }
  }
  await admin.query(
    "insert into public.saju_chat_passes (amount) values (9900)",
  );
  const after40Days = await row(
    server,
    "select public.purge_saju_chat_retention(now() + interval '40 days') as counts",
  );
  assert.equal(after40Days.counts.unpaid_passes_deleted, 1);
  assert.equal(after40Days.counts.old_passes_deleted, 0);
  assert.equal((await pass(waiting)).payment_status, "refund_pending");
  assert.equal((await pass(applied)).payment_status, "partially_refunded");

  await server.query(
    "select public.purge_saju_chat_retention(now() + interval '5 years 1 day')",
  );
  for (const f of [waiting, applied]) {
    assert.equal(await pass(f), undefined);
    assert.equal(
      await row(
        server,
        "select id from public.saju_chat_partial_refunds where id = $1",
        [f.refund],
      ),
      undefined,
    );
  }
});

test("anon·authenticated는 환불 표와 RPC에 접근할 수 없다", async () => {
  const f = await fixture({ legacyUsed: 3 });
  const { relrowsecurity } = await row(
    admin,
    "select relrowsecurity from pg_class where oid = 'public.saju_chat_partial_refunds'::regclass",
  );
  assert.equal(relrowsecurity, true);
  await assert.rejects(
    server.query("delete from public.saju_chat_partial_refunds"),
    { code: "42501" },
  );

  for (const role of ["anon", "authenticated"]) {
    await admin.query(`set role ${role}`);
    try {
      for (const sql of [
        "select * from public.saju_chat_partial_refunds",
        "insert into public.saju_chat_partial_refunds default values",
        "update public.saju_chat_partial_refunds set voided_at = now()",
        "select * from public.apply_saju_chat_partial_refund(null,null,null,null,null)",
        "select * from public.void_saju_chat_partial_refund(null)",
        "select public.apply_saju_chat_full_refund(null,null,null)",
      ]) {
        await assert.rejects(admin.query(sql), { code: "42501" });
      }
      await assert.rejects(prepare(f, admin), { code: "42501" });
    } finally {
      await admin.query("reset role");
    }
  }
});

test("KCP 두 수단의 전액·부분 환불은 거래번호와 영수증을 각각 보존한다", async () => {
  for (const method of ["kcp_test", "kcp_live"]) {
    const full = await fixture({ method });
    await fullRefund(full);
    await fullRefund(full);
    assert.equal((await pass(full)).payment_status, "refunded");
    assert.deepEqual(
      await row(
        server,
        "select payment_status, kcp_tno from public.saju_chat_orders where id = $1",
        [full.order],
      ),
      { payment_status: "refunded", kcp_tno: full.tno },
    );

    const partial = await fixture({ method, legacyUsed: 3 });
    assert.equal((await prepare(partial)).expected_amount, 6930);
    await assert.rejects(
      apply(partial, { payment: partial.tno }),
      paymentMismatch,
    );
    await assert.rejects(
      server.query(
        "update public.saju_chat_partial_refunds set applied_at = now(), bank_refund_reference = '검수', applied_by = $2 where id = $1",
        [partial.refund, reviewerId],
      ),
      { code: "23514", constraint: "saju_chat_refund_payment_method_check" },
    );
    const applied = await apply(partial);
    assert.equal(applied.portone_cancellation_id, partial.cancellation);
    assert.equal(applied.bank_refund_reference, null);
    assert.deepEqual(await apply(partial), applied);
    assert.equal((await pass(partial)).payment_status, "partially_refunded");
  }
});
