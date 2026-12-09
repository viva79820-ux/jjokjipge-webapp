// 빈 로컬 PostgreSQL에서 실행한다. SAJU_PASS_TEST_PG_MODULE은 npm pg 모듈의 절대 경로다.
// SAJU_PASS_TEST_PG_PORT로 임시 DB 포트를 지정한다. node --test tests/saju-chat-pass-use-begin-schema.model.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { setTimeout } from "node:timers/promises";

const modulePath = process.env.SAJU_PASS_TEST_PG_MODULE;
const port = Number(process.env.SAJU_PASS_TEST_PG_PORT);
assert.ok(modulePath && port > 1024, "격리 DB의 모듈 경로와 포트가 필요합니다");
const { Client } = createRequire(import.meta.url)(modulePath);

const migration = (filename) =>
  readFileSync(
    new URL(`../supabase/migrations/${filename}.sql`, import.meta.url),
    "utf8",
  );
const newMigration = migration("20261209140000_saju_chat_pass_use_begin");
const signature = "public.begin_saju_chat_pass_use(uuid,uuid,uuid,timestamptz)";
const clients = [];
let admin;
let server;
let concurrent;
let legacyRpcs;

async function connect() {
  const db = new Client({
    host: "127.0.0.1",
    port,
    database: "postgres",
    user: "postgres",
    statement_timeout: 5000,
  });
  await db.connect();
  clients.push(db);
  return db;
}

async function scalar(db, sql, args = []) {
  return (await db.query(sql, args)).rows[0]?.result;
}

async function existingRpcs() {
  return (
    await admin.query(
      `select proname, pg_get_functiondef(oid) as definition, proacl::text
        from pg_catalog.pg_proc
        where pronamespace = 'public'::regnamespace and proname in (
          'consume_saju_chat_pass_use', 'save_saju_chat_pass_answer',
          'release_saju_chat_pass_use', 'settle_stale_saju_chat_pass_uses'
        )
        order by proname`,
    )
  ).rows;
}

before(async () => {
  admin = await connect();
  // 실제 채팅 마이그레이션의 인증 선행 조건과 기본 권한을 만든다.
  await admin.query(`
    create schema auth;
    create schema private;
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create role unrelated;
    create table auth.users (id uuid primary key);
    create function private.is_admin() returns boolean language sql
      as 'select false';
    create function private.set_updated_at() returns trigger language plpgsql
      as $$ begin new.updated_at = now(); return new; end; $$;
    alter default privileges in schema public
      grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public
      grant execute on functions to anon, authenticated, service_role;
  `);
  for (const filename of [
    "20261204150000_saju_chat",
    "20261204180000_saju_chat_free_limit",
    "20261208120000_saju_chat_pass_orders",
    "20261208130000_saju_chat_full_refund",
    "20261208150000_saju_chat_allow_character_keys",
    "20261209100000_saju_chat_pass_uses",
  ]) {
    await admin.query(migration(filename));
  }
  legacyRpcs = await existingRpcs();
  assert.equal(legacyRpcs.length, 4);
  await admin.query(newMigration);
  server = await connect();
  concurrent = await connect();
  await server.query("set role service_role");
  await concurrent.query("set role service_role");
});

after(async () => {
  await Promise.all(clients.map((db) => db.end()));
});

function addThread(user) {
  return scalar(
    admin,
    `insert into public.saju_chat_threads
      (user_id, character_key, gender, birth_input, chart, chart_version)
      values ($1, 'mago', 'female', '{}', '{}', 'test') returning id as result`,
    [user],
  );
}

function addPass(user, expiry = "1 day", used = 0, status = "paid") {
  return scalar(
    admin,
    `insert into public.saju_chat_passes
      (user_id, amount, questions_total, questions_used, payment_status, paid_at, expires_at)
      values ($1, 1000, 3, $3, $4, now(), now() + $2::interval) returning id as result`,
    [user, expiry, used, status],
  );
}

async function fixture() {
  const user = randomUUID();
  await admin.query("insert into auth.users (id) values ($1)", [user]);
  return { user, thread: await addThread(user), request: randomUUID() };
}

async function beginUse(f, db = server) {
  return (
    await db.query(
      "select * from public.begin_saju_chat_pass_use($1, $2, $3)",
      [f.request, f.user, f.thread],
    )
  ).rows;
}

function used(pass) {
  return scalar(
    admin,
    "select questions_used as result from public.saju_chat_passes where id = $1",
    [pass],
  );
}

test("새 요청은 가장 먼저 만료되는 유효 상담권을 한 번 차감한다", async () => {
  const f = await fixture();
  await addPass(f.user, "-1 day");
  await addPass(f.user, "1 hour", 0, "pending");
  await addPass(f.user, "2 hours", 3);
  const pass = await addPass(f.user);
  const later = await addPass(f.user, "2 days");

  assert.deepEqual(await beginUse(f), [
    { pass_id: pass, remaining: 2, use_state: "started" },
  ]);
  assert.equal(await used(pass), 1);
  assert.equal(await used(later), 0);
  assert.equal(
    await scalar(
      server,
      "select status as result from public.saju_chat_pass_uses where request_id = $1",
      [f.request],
    ),
    "consumed",
  );
});

test("같은 요청의 두 번째 세션은 잠금을 기다린 뒤 현재 상태만 받는다", async () => {
  const f = await fixture();
  const pass = await addPass(f.user);
  await server.query("begin");
  let repeated;
  try {
    assert.deepEqual(await beginUse(f), [
      { pass_id: pass, remaining: 2, use_state: "started" },
    ]);
    repeated = beginUse(f, concurrent).then(
      (rows) => ({ rows }),
      (error) => ({ error }),
    );
    const deadline = Date.now() + 3000;
    let waiting;
    do {
      waiting = await scalar(
        admin,
        `select wait_event = 'advisory' and $1 = any(pg_blocking_pids(pid)) as result
          from pg_stat_activity where pid = $2`,
        [server.processID, concurrent.processID],
      );
      if (waiting) break;
      await setTimeout(10);
    } while (Date.now() < deadline);
    assert.equal(waiting, true, "두 번째 세션이 요청 잠금을 기다려야 합니다");
    await server.query("commit");
    assert.deepEqual(await repeated, {
      rows: [{ pass_id: pass, remaining: 2, use_state: "in_progress" }],
    });
  } finally {
    await server.query("rollback");
    await repeated;
  }
  assert.equal(await used(pass), 1);
});

test("저장·복구가 끝난 요청은 현재 잔여 수와 종료 상태를 돌려준다", async () => {
  const f = await fixture();
  const pass = await addPass(f.user);
  const released = { ...f, request: randomUUID() };
  const inProgress = { ...f, request: randomUUID() };
  await beginUse(f);
  await beginUse(released);
  await server.query(
    `select public.save_saju_chat_pass_answer($1, $2, '질문', '{}', 'test')`,
    [f.request, f.thread],
  );
  await server.query("select public.release_saju_chat_pass_use($1)", [
    released.request,
  ]);
  await beginUse(inProgress);

  assert.deepEqual(await beginUse(f), [
    { pass_id: pass, remaining: 1, use_state: "committed" },
  ]);
  assert.deepEqual(await beginUse(released), [
    { pass_id: pass, remaining: 1, use_state: "released" },
  ]);
  assert.equal(await used(pass), 2);
});

test("기존 차감 요청과 호환되며 사용자나 대화방이 다르면 거절한다", async () => {
  const f = await fixture();
  const other = await fixture();
  const otherThread = await addThread(f.user);
  const pass = await addPass(f.user);
  await server.query("select public.consume_saju_chat_pass_use($1, $2, $3)", [
    f.request,
    f.user,
    f.thread,
  ]);
  assert.deepEqual(await beginUse(f), [
    { pass_id: pass, remaining: 2, use_state: "in_progress" },
  ]);
  for (const mismatch of [
    { ...f, user: other.user },
    { ...f, thread: otherThread },
    { ...f, user: null },
    { ...f, thread: null },
  ]) {
    await assert.rejects(beginUse(mismatch), {
      message: "SAJU_CHAT_PASS_USE_MISMATCH",
    });
  }
  assert.equal(await used(pass), 1);
});

test("쓸 상담권이 없으면 빈 결과를 주고 요청을 기록하지 않는다", async () => {
  const f = await fixture();
  await addPass(f.user, "-1 day");
  await addPass(f.user, "1 day", 3);
  await addPass(f.user, "1 day", 0, "pending");

  assert.deepEqual(await beginUse(f), []);
  assert.equal(
    await scalar(
      server,
      "select exists(select 1 from public.saju_chat_pass_uses where request_id = $1) as result",
      [f.request],
    ),
    false,
  );
});

test("함수 소유자 외에는 서버 역할에만 실행 권한이 있다", async () => {
  const f = await fixture();
  for (const role of ["anon", "authenticated", "unrelated"]) {
    await admin.query(`set role ${role}`);
    try {
      await assert.rejects(beginUse(f, admin), { code: "42501" });
    } finally {
      await admin.query("reset role");
    }
  }
  assert.deepEqual(await beginUse(f), []);
});

test("되돌리기 주석은 새 함수만 제거하며 기존 네 함수의 정의와 권한을 보존한다", async () => {
  assert.deepEqual(await existingRpcs(), legacyRpcs);
  const rollback = newMigration.match(/^-- (drop function .+;)$/m);
  assert.ok(rollback);
  await admin.query(rollback[1]);
  assert.equal(
    await scalar(admin, "select to_regprocedure($1) as result", [signature]),
    null,
  );
  assert.deepEqual(await existingRpcs(), legacyRpcs);
});
