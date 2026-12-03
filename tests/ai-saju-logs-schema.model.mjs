// 실행: node tests/ai-saju-logs-schema.model.mjs
// 격리 PGlite에서 사전 검사 롤백, 권한, 제약, 주문 삭제 시 order_id 해제를 검사한다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { PGlite } = await import(
  process.env.AI_SAJU_LOGS_PGLITE_MODULE ||
    "../node_modules/.cache/notices-pg-runtime/node_modules/@electric-sql/pglite/dist/index.js"
);
const read = (file) =>
  readFileSync(new URL(file, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const migration = read(
  "../supabase/migrations/20261203130200_ai_saju_logs.sql",
);
const preflight = read("../supabase/tests/ai_saju_logs_preflight.sql");
const rollback = read("../supabase/tests/ai_saju_logs_rollback_check.sql");
const orderId = "11111111-1111-4111-8111-111111111111";

async function expectError(run, sql, code, pattern) {
  try {
    await run(sql);
  } catch (error) {
    assert.equal(error.code, code, error.message);
    assert.match(error.message, pattern);
    return error;
  }
  throw new Error("예상한 데이터베이스 오류가 발생하지 않았습니다.");
}

const db = new PGlite();
const run = (sql) => db.exec(sql);

try {
  await run(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    grant usage on schema public to anon, authenticated, service_role;
    alter default privileges in schema public
      grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public
      grant all on sequences to anon, authenticated, service_role;
    create table public.saju_orders (
      id uuid primary key
    );
    alter table public.saju_orders enable row level security;
  `);

  const preflightError = await expectError(
    run,
    preflight,
    "P0001",
    /^AI_SAJU_LOGS_PREFLIGHT_OK:/,
  );
  assert.match(preflightError.message, /anon·authenticated select·insert 거부/);
  await run("rollback");

  const rollbackOutput = await run(rollback);
  assert.match(JSON.stringify(rollbackOutput), /AI_SAJU_LOGS_ROLLBACK_OK/);
  const gone = (
    await db.query(`
      select
        to_regclass('public.ai_usage_log') as usage_log,
        to_regclass('public.saju_lookup_attempts') as attempts,
        to_regclass('public.saju_orders') as orders,
        (
          select relrowsecurity
          from pg_class
          where oid = 'public.saju_orders'::regclass
        ) as orders_rls
    `)
  ).rows[0];
  assert.equal(gone.usage_log, null);
  assert.equal(gone.attempts, null);
  assert.ok(gone.orders);
  assert.equal(gone.orders_rls, true);

  await run(migration);
  const catalog = (
    await db.query(`
      select
        (
          select relrowsecurity
          from pg_class
          where oid = 'public.ai_usage_log'::regclass
        ) as usage_rls,
        (
          select relrowsecurity
          from pg_class
          where oid = 'public.saju_lookup_attempts'::regclass
        ) as attempts_rls,
        (
          select count(*)::integer
          from pg_policies
          where schemaname = 'public'
            and tablename in ('ai_usage_log', 'saju_lookup_attempts')
        ) as policies,
        has_table_privilege('anon', 'public.ai_usage_log', 'SELECT')
          as anon_select,
        has_table_privilege('anon', 'public.ai_usage_log', 'INSERT')
          as anon_insert,
        has_table_privilege('authenticated', 'public.saju_lookup_attempts', 'SELECT')
          as authenticated_select,
        has_table_privilege('service_role', 'public.ai_usage_log', 'SELECT')
          as service_select,
        has_table_privilege('service_role', 'public.ai_usage_log', 'INSERT')
          as service_insert,
        has_table_privilege('service_role', 'public.ai_usage_log', 'UPDATE')
          as service_update,
        has_table_privilege('service_role', 'public.ai_usage_log', 'DELETE')
          as service_delete,
        has_table_privilege('service_role', 'public.saju_lookup_attempts', 'DELETE')
          as lookup_delete,
        has_sequence_privilege('service_role', 'public.ai_usage_log_id_seq', 'USAGE')
          as sequence_usage,
        has_sequence_privilege('anon', 'public.ai_usage_log_id_seq', 'USAGE')
          as anon_sequence_usage,
        has_sequence_privilege(
          'service_role',
          'public.saju_lookup_attempts_id_seq',
          'SELECT'
        ) as sequence_select
    `)
  ).rows[0];
  assert.deepEqual(catalog, {
    usage_rls: true,
    attempts_rls: true,
    policies: 0,
    anon_select: false,
    anon_insert: false,
    authenticated_select: false,
    service_select: true,
    service_insert: true,
    service_update: false,
    service_delete: false,
    lookup_delete: true,
    sequence_usage: true,
    anon_sequence_usage: false,
    sequence_select: false,
  });

  await run(`
    insert into public.saju_orders (id) values ('${orderId}');
    set local role service_role;
    insert into public.ai_usage_log (
      kind,
      order_id,
      provider,
      model,
      ok,
      latency_ms
    ) values (
      'chat',
      '${orderId}',
      'gemini',
      'gemini-test',
      true,
      1
    );
    reset role;
    delete from public.saju_orders where id = '${orderId}';
  `);
  const cleared = (
    await db.query(`
      select count(*)::integer as rows, bool_and(order_id is null) as cleared
      from public.ai_usage_log
      where kind = 'chat'
    `)
  ).rows[0];
  assert.equal(cleared.rows, 1);
  assert.equal(cleared.cleared, true);

  await expectError(
    run,
    `
      set local role service_role;
      insert into public.ai_usage_log (
        kind, provider, model, ok, error_code, latency_ms
      ) values ('report', 'mock', 'mock-model', true, 'boom', 0);
    `,
    "23514",
    /check constraint/i,
  );
  await run("rollback");
  await expectError(
    run,
    `
      set local role service_role;
      insert into public.saju_lookup_attempts (client_key_hash)
      values ('abc');
    `,
    "23514",
    /check constraint/i,
  );
  await run("rollback");
  await expectError(
    run,
    `
      set local role anon;
      select id from public.ai_usage_log;
    `,
    "42501",
    /permission denied/i,
  );
  await run("rollback");

  console.log("AI_SAJU_LOGS_MODEL_OK");
} finally {
  await db.close();
}
