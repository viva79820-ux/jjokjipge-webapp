// 빈 로컬 PostgreSQL에서 실행한다. SAJU_PASS_TEST_PG_MODULE은 npm pg 모듈의 절대 경로다.
// SAJU_PASS_TEST_PG_PORT로 임시 DB 포트를 지정한다. node --test tests/saju-chat-pass-uses-schema.model.mjs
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

const clients = [];
async function connect() {
  const client = new Client({
    host: "127.0.0.1",
    port,
    database: "postgres",
    user: "postgres",
    statement_timeout: 5000,
  });
  await client.connect();
  clients.push(client);
  return client;
}

function migration(filename) {
  return readFileSync(
    new URL(`../supabase/migrations/${filename}.sql`, import.meta.url),
    "utf8",
  );
}

const newMigration = migration("20261209100000_saju_chat_pass_uses");
const legacySignatures = [
  "consume_saju_chat_pass(uuid,timestamptz)",
  "release_saju_chat_pass(uuid)",
  "purge_saju_chat_retention(timestamptz)",
];
const newSignatures = [
  "consume_saju_chat_pass_use(uuid,uuid,uuid,timestamptz)",
  "save_saju_chat_pass_answer(uuid,uuid,text,jsonb,text)",
  "release_saju_chat_pass_use(uuid)",
  "settle_stale_saju_chat_pass_uses(uuid,timestamptz)",
];

let admin;
let server;
let concurrent;
let legacyDefinitions;
let legacyThread;

async function scalar(db, sql, args = []) {
  return (await db.query(sql, args)).rows[0]?.result;
}

async function addThread(userId) {
  return scalar(
    admin,
    `insert into public.saju_chat_threads
      (user_id, character_key, gender, birth_input, chart, chart_version)
      values ($1, 'mago', 'female', '{}', '{}', 'test') returning id as result`,
    [userId],
  );
}

async function addPass(userId, expiry = "1 day") {
  return scalar(
    admin,
    `insert into public.saju_chat_passes
      (user_id, amount, questions_total, payment_status, paid_at, expires_at)
      values ($1, 1000, 3, 'paid', now(), now() + $2::interval) returning id as result`,
    [userId, expiry],
  );
}

async function fixture() {
  const user = randomUUID();
  await admin.query("insert into auth.users (id) values ($1)", [user]);
  return {
    user,
    thread: await addThread(user),
    pass: await addPass(user),
    request: randomUUID(),
  };
}

async function consume(f, db = server) {
  return (
    await db.query(
      "select * from public.consume_saju_chat_pass_use($1,$2,$3)",
      [f.request, f.user, f.thread],
    )
  ).rows;
}

function save(
  f,
  db = server,
  question = "테스트 질문",
  answer = '{"text":"테스트 답변"}',
) {
  return scalar(
    db,
    "select public.save_saju_chat_pass_answer($1,$2,$3,$4,'test') as result",
    [f.request, f.thread, question, answer],
  );
}

function release(f, db = server) {
  return scalar(db, "select public.release_saju_chat_pass_use($1) as result", [
    f.request,
  ]);
}

function settle(f, boundary = "infinity") {
  return scalar(
    server,
    "select public.settle_stale_saju_chat_pass_uses($1,$2) as result",
    [f.user, boundary],
  );
}

function used(f) {
  return scalar(
    admin,
    "select questions_used as result from public.saju_chat_passes where id = $1",
    [f.pass],
  );
}

async function messages(f) {
  return (
    await admin.query(
      `select id, role, content, locked, pass_id, pass_request_id, prompt_version
        from public.saju_chat_messages where thread_id = $1 order by created_at`,
      [f.thread],
    )
  ).rows;
}

function definitions() {
  return scalar(
    admin,
    `select array_agg(pg_get_functiondef(('public.' || signature)::regprocedure)
        order by signature) as result from unnest($1::text[]) as signature`,
    [legacySignatures],
  );
}

async function overlap(first, second) {
  await server.query("begin");
  let pending;
  try {
    await first();
    pending = second().then(
      (result) => ({ result }),
      (error) => ({ error }),
    );
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
      const blocked = await scalar(
        admin,
        "select $1::integer = any(pg_blocking_pids($2)) as result",
        [server.processID, concurrent.processID],
      );
      if (blocked) {
        await server.query("commit");
        return await pending;
      }
      await setTimeout(10);
    }
    assert.fail("두 번째 세션이 첫 번째 세션의 잠금을 기다리지 않았습니다");
  } finally {
    await server.query("rollback");
    await pending;
  }
}

before(async () => {
  admin = await connect();
  // 실제 채팅 마이그레이션의 인증 선행 조건만 모형으로 만든다.
  await admin.query(`
    create schema auth;
    create schema private;
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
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
  ]) {
    await admin.query(migration(filename));
  }
  legacyDefinitions = await definitions();
  legacyThread = await fixture();
  await admin.query(
    "insert into public.saju_chat_messages (thread_id, role, content) values ($1, 'user', '{}')",
    [legacyThread.thread],
  );
  await admin.query(newMigration);
  server = await connect();
  concurrent = await connect();
  await server.query("set role service_role");
  await concurrent.query("set role service_role");
});

after(async () => {
  await Promise.all(clients.map((client) => client.end()));
});

test("동일한 요청을 동시에 차감해도 전체 차감은 한 번이고 잔여 수는 최신 값이다", async () => {
  const f = await fixture();
  const expected = [{ pass_id: f.pass, remaining: 2 }];
  assert.deepEqual(
    await overlap(
      async () => assert.deepEqual(await consume(f), expected),
      () => consume(f, concurrent),
    ),
    { result: expected },
  );
  assert.equal(await used(f), 1);
  const other = { ...f, request: randomUUID() };
  assert.deepEqual(await consume(other), [{ pass_id: f.pass, remaining: 1 }]);
  assert.deepEqual(await consume(f), [{ pass_id: f.pass, remaining: 1 }]);
  await assert.rejects(
    consume({ ...f, user: randomUUID() }),
    /SAJU_CHAT_PASS_USE_MISMATCH/,
  );
});

test("한 요청만 복구하고 다른 질문은 유지하며, 늦은 저장과 재차감을 거절한다", async () => {
  const f = await fixture();
  const other = { ...f, request: randomUUID() };
  await consume(f);
  await consume(other);
  const attempt = await overlap(
    async () => assert.equal(await release(f), 2),
    () => save(f, concurrent),
  );
  assert.match(attempt.error?.message ?? "", /^SAJU_CHAT_PASS_USE_SETTLED$/);
  assert.equal(await release(f), null);
  assert.equal(await used(f), 1);
  assert.deepEqual(await messages(f), []);
  await assert.rejects(consume(f), /SAJU_CHAT_PASS_USE_SETTLED/);
  assert.equal(await release(other), 3);
  assert.equal(await used(f), 0);
});

test("저장이 잠금을 먼저 얻으면 두 메시지가 저장되고 기다리던 복구는 null이다", async () => {
  const f = await fixture();
  await consume(f);
  let answerId;
  assert.deepEqual(
    await overlap(
      async () => (answerId = await save(f)),
      () => release(f, concurrent),
    ),
    { result: null },
  );
  assert.equal(await used(f), 1);
  const saved = await messages(f);
  assert.equal(saved.length, 2);
  const [question, answer] = saved;
  assert.deepEqual(question, {
    id: question.id,
    role: "user",
    content: { text: "테스트 질문" },
    locked: false,
    pass_id: null,
    pass_request_id: null,
    prompt_version: null,
  });
  assert.deepEqual(answer, {
    id: answerId,
    role: "assistant",
    content: { text: "테스트 답변" },
    locked: false,
    pass_id: f.pass,
    pass_request_id: f.request,
    prompt_version: "test",
  });
  assert.equal(
    await scalar(
      admin,
      `select (a.created_at - q.created_at) = interval '1 millisecond' as result
        from public.saju_chat_messages a, public.saju_chat_messages q
        where a.id = $1 and q.id = $2`,
      [answerId, question.id],
    ),
    true,
  );
  await assert.rejects(
    admin.query(
      "update public.saju_chat_messages set pass_request_id = $1 where id = $2",
      [f.request, question.id],
    ),
    { code: "23505" },
  );
  await assert.rejects(save(f), /SAJU_CHAT_PASS_USE_SETTLED/);
});

test("지정 회원의 기준 시각 이전 차감만 복구하고 늦은 저장을 거절한다", async () => {
  const f = await fixture();
  const edge = { ...f, request: randomUUID() };
  const other = await fixture();
  const boundary = "2026-01-01T00:00:00Z";
  await consume(f);
  await consume(edge);
  await consume(other);
  await admin.query(
    `update public.saju_chat_pass_uses
      set created_at = $1::timestamptz - interval '1 second'
      where request_id in ($2, $3)`,
    [boundary, f.request, other.request],
  );
  await admin.query(
    "update public.saju_chat_pass_uses set created_at = $1 where request_id = $2",
    [boundary, edge.request],
  );
  const late = await overlap(
    async () => assert.equal(await settle(f, boundary), 1),
    () => save(f, concurrent),
  );
  assert.match(late.error?.message ?? "", /^SAJU_CHAT_PASS_USE_SETTLED$/);
  assert.equal(await settle(f, boundary), 0);
  assert.equal(await used(f), 1);
  assert.equal(await used(other), 1);
  assert.deepEqual(await messages(f), []);
  assert.equal(await release(edge), 3);
});

test("대화방 파기로 메시지가 사라져도 사용 완료 기록은 복구하지 않는다", async () => {
  const f = await fixture();
  await consume(f);
  await save(f);
  await admin.query(
    "update public.saju_chat_threads set last_used_at = now() - interval '2 years' where id = $1",
    [f.thread],
  );
  const purged = await scalar(
    server,
    "select public.purge_saju_chat_retention(now()) as result",
  );
  assert.equal(purged.chat_threads_deleted, 1);
  assert.deepEqual(await messages(f), []);
  assert.deepEqual(
    (
      await server.query(
        "select status, thread_id from public.saju_chat_pass_uses where request_id = $1",
        [f.request],
      )
    ).rows,
    [{ status: "committed", thread_id: null }],
  );
  assert.equal(await settle(f), 0);
  assert.equal(await used(f), 1);
  await admin.query(
    "update public.saju_chat_passes set paid_at = now() - interval '6 years' where id = $1",
    [f.pass],
  );
  assert.equal(
    (
      await scalar(
        server,
        "select public.purge_saju_chat_retention(now()) as result",
      )
    ).old_passes_deleted,
    1,
  );
  assert.equal(
    await scalar(
      server,
      "select count(*)::int as result from public.saju_chat_pass_uses where request_id = $1",
      [f.request],
    ),
    0,
  );
});

test("대화방 파기와 늦은 저장이 겹치면 파기가 끝난 뒤 저장을 거절한다", async () => {
  const f = await fixture();
  await consume(f);
  await admin.query(
    "update public.saju_chat_threads set last_used_at = now() - interval '2 years' where id = $1",
    [f.thread],
  );
  const late = await overlap(
    () => server.query("select public.purge_saju_chat_retention(now())"),
    () => save(f, concurrent),
  );
  assert.match(late.error?.message ?? "", /^SAJU_CHAT_PASS_USE_MISMATCH$/);
  assert.deepEqual(await messages(f), []);
  assert.equal(await settle(f), 1);
  assert.equal(await used(f), 0);
});

test("다른 대화방·없는 요청·잘못된 입력과 중간 저장 실패는 메시지를 남기지 않는다", async () => {
  const f = await fixture();
  const anotherThread = await addThread(f.user);
  await consume(f);
  await assert.rejects(
    save({ ...f, thread: anotherThread }),
    /SAJU_CHAT_PASS_USE_MISMATCH/,
  );
  await assert.rejects(
    save({ ...f, request: randomUUID() }),
    /SAJU_CHAT_PASS_USE_MISMATCH/,
  );
  await assert.rejects(
    save(f, server, " \t\n"),
    /SAJU_CHAT_PASS_ANSWER_INVALID/,
  );
  for (const invalid of ["[]", "null", null]) {
    await assert.rejects(
      save(f, server, "테스트 질문", invalid),
      /SAJU_CHAT_PASS_ANSWER_INVALID/,
    );
  }
  await admin.query(`
    alter table public.saju_chat_messages add constraint test_assistant_insert_failure
      check (role <> 'assistant') not valid
  `);
  try {
    await assert.rejects(save(f), { code: "23514" });
  } finally {
    await admin.query(
      "alter table public.saju_chat_messages drop constraint test_assistant_insert_failure",
    );
  }
  assert.deepEqual(await messages(f), []);
  assert.equal(await release(f), 3);
});

test("만료 전의 가장 빠른 상담권을 고르고 남은 상담권이 없으면 기록을 만들지 않는다", async () => {
  const f = await fixture();
  await addPass(f.user, "-1 day");
  await addPass(f.user, "2 days");
  assert.deepEqual(await consume(f), [{ pass_id: f.pass, remaining: 2 }]);
  const empty = { ...f, user: randomUUID(), request: randomUUID() };
  assert.deepEqual(await consume(empty), []);
  assert.equal(await release(empty), null);
});

test("익명·회원은 직접 조회와 함수 실행이 차단되고 서버도 상태를 직접 쓰지 못한다", async () => {
  for (const role of ["anon", "authenticated"]) {
    await admin.query(`set role ${role}`);
    try {
      await assert.rejects(
        admin.query("select * from public.saju_chat_pass_uses"),
        {
          code: "42501",
        },
      );
      for (const expression of [
        "consume_saju_chat_pass_use(null,null,null)",
        "save_saju_chat_pass_answer(null,null,null,null,null)",
        "release_saju_chat_pass_use(null)",
        "settle_stale_saju_chat_pass_uses(null,null)",
      ]) {
        await assert.rejects(admin.query(`select public.${expression}`), {
          code: "42501",
        });
      }
    } finally {
      await admin.query("reset role");
    }
  }
  await assert.rejects(
    server.query("update public.saju_chat_pass_uses set settled_at = now()"),
    { code: "42501" },
  );
});

test("기존 함수·메시지를 보존하고 주석 순서로 마이그레이션을 되돌린다", async () => {
  assert.deepEqual(await definitions(), legacyDefinitions);
  assert.equal((await messages(legacyThread))[0].pass_request_id, null);
  const rollback = newMigration
    .split("\n")
    .filter((line) => /^-- (drop|alter) /.test(line))
    .map((line) => line.slice(3))
    .join("\n");
  await admin.query(rollback);
  assert.deepEqual(await definitions(), legacyDefinitions);
  assert.equal(
    await scalar(
      admin,
      "select to_regclass('public.saju_chat_pass_uses') as result",
    ),
    null,
  );
  for (const signature of newSignatures) {
    assert.equal(
      await scalar(admin, "select to_regprocedure($1) as result", [
        `public.${signature}`,
      ]),
      null,
    );
  }
  assert.equal(
    await scalar(
      admin,
      "select count(*)::int as result from public.saju_chat_messages where thread_id = $1",
      [legacyThread.thread],
    ),
    1,
  );
});
