// SQL 본문과 서버 전용 권한을 검사한다. 실제 PostgreSQL 실행은 model 파일이 담당한다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (file) =>
  readFileSync(new URL(file, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const between = (source, start, end) => source.split(start)[1].split(end)[0];

const migrationFile = "../supabase/migrations/20261203130200_ai_saju_logs.sql";
const preflightFile = "../supabase/tests/ai_saju_logs_preflight.sql";
const rollbackFile = "../supabase/tests/ai_saju_logs_rollback_check.sql";

const bodyColumns = [
  "content",
  "prompt",
  "answer",
  "message",
  "request",
  "response",
  "body",
  "name",
  "phone",
  "email",
  "birth",
  "contact",
];

function tableBody(sql, name) {
  const marker = `create table public.${name} (`;
  const start = sql.indexOf(marker);
  assert.notEqual(start, -1, name);
  const rest = sql.slice(start + marker.length);
  const end = rest.indexOf("\n);");
  assert.notEqual(end, -1, name);
  return rest.slice(0, end);
}

function columnNames(body) {
  return [...body.matchAll(/^  ([a-z_]+) /gm)]
    .map((match) => match[1])
    .filter((name) => name !== "constraint");
}

test("호출 기록과 재조회 실패 기록은 서버 전용이고 본문 칸이 없다", () => {
  const migration = read(migrationFile);
  const usageColumns = columnNames(tableBody(migration, "ai_usage_log"));
  const attemptColumns = columnNames(
    tableBody(migration, "saju_lookup_attempts"),
  );

  assert.deepEqual(usageColumns, [
    "id",
    "kind",
    "order_id",
    "provider",
    "model",
    "ok",
    "error_code",
    "input_tokens",
    "output_tokens",
    "cost_usd",
    "latency_ms",
    "prompt_version",
    "created_at",
  ]);
  assert.deepEqual(attemptColumns, ["id", "client_key_hash", "created_at"]);
  for (const name of bodyColumns) {
    assert.equal(usageColumns.includes(name), false, name);
    assert.equal(attemptColumns.includes(name), false, name);
  }

  assert.equal(
    (migration.match(/generated always as identity primary key/g) ?? []).length,
    2,
  );
  assert.match(migration, /kind in \('report', 'chat', 'eval'\)/);
  assert.match(migration, /provider in \('gemini', 'openai', 'mock'\)/);
  assert.match(
    migration,
    /order_id uuid null references public\.saju_orders\(id\) on delete set null/,
  );
  assert.match(migration, /char_length\(model\) between 1 and 100/);
  assert.match(
    migration,
    /error_code is null\s+or char_length\(error_code\) between 1 and 40/,
  );
  assert.match(migration, /check \(not ok or error_code is null\)/);
  assert.match(migration, /input_tokens integer not null default 0/);
  assert.match(migration, /check \(input_tokens >= 0\)/);
  assert.match(migration, /output_tokens integer not null default 0/);
  assert.match(migration, /check \(output_tokens >= 0\)/);
  assert.match(migration, /cost_usd numeric\(12,6\) null/);
  assert.match(migration, /check \(cost_usd is null or cost_usd >= 0\)/);
  assert.match(migration, /latency_ms integer not null/);
  assert.match(migration, /check \(latency_ms >= 0\)/);
  assert.match(
    migration,
    /prompt_version is null\s+or char_length\(prompt_version\) between 1 and 40/,
  );
  assert.match(migration, /client_key_hash ~ '\^\[0-9a-f\]\{64\}\$'/);
  assert.match(
    migration,
    /create index ai_usage_log_created_at_idx\non public\.ai_usage_log \(created_at\);/,
  );
  assert.match(
    migration,
    /create index ai_usage_log_order_id_idx\non public\.ai_usage_log \(order_id\);/,
  );
  assert.match(
    migration,
    /create index saju_lookup_attempts_client_key_created_idx\non public\.saju_lookup_attempts \(client_key_hash, created_at\);/,
  );
  assert.match(
    migration,
    /alter table public\.ai_usage_log enable row level security;/,
  );
  assert.match(
    migration,
    /alter table public\.saju_lookup_attempts enable row level security;/,
  );
  assert.equal((migration.match(/create policy /g) ?? []).length, 0);
  assert.match(migration, /message = 'AI_SAJU_LOGS_ALREADY_EXISTS'/);
  assert.match(migration, /AI_SAJU_LOGS_PREREQUISITE_FAILED/);
  assert.match(migration, /public\.saju_orders RLS 비활성/);
  assert.doesNotMatch(migration, /create function/i);
  assert.doesNotMatch(migration, /create trigger/i);
  assert.doesNotMatch(migration, /security definer/i);
  assert.doesNotMatch(migration, /\bjsonb\b/i);
  assert.doesNotMatch(migration, /\bbytea\b/i);
  assert.doesNotMatch(
    migration,
    /\bcreate\s+(?:table|index)\s+if\s+not\s+exists\b/i,
  );

  const grants = migration.match(/\bgrant\b[^;]*;/gi) ?? [];
  assert.deepEqual(grants, [
    "grant select, insert on public.ai_usage_log to service_role;",
    "grant select, insert, delete on public.saju_lookup_attempts to service_role;",
    "grant usage on sequence public.ai_usage_log_id_seq to service_role;",
    "grant usage on sequence public.saju_lookup_attempts_id_seq to service_role;",
  ]);
  for (const grant of grants) {
    assert.doesNotMatch(grant, /\bto anon\b/);
    assert.doesNotMatch(grant, /\bto authenticated\b/);
  }
  assert.match(
    migration,
    /revoke all on public\.ai_usage_log, public\.saju_lookup_attempts\nfrom public, anon, authenticated, service_role;/,
  );
  assert.match(
    migration,
    /revoke all on sequence public\.ai_usage_log_id_seq,\n {2}public\.saju_lookup_attempts_id_seq\nfrom public, anon, authenticated, service_role;/,
  );
});

test("사전 검사는 마이그레이션을 적용하고 권한과 거부를 확인한 뒤 예외로 롤백한다", () => {
  const migration = read(migrationFile).trimEnd();
  const preflight = read(preflightFile);

  assert.equal(
    between(
      preflight,
      "-- BEGIN EXACT MIGRATION\n",
      "\n-- END EXACT MIGRATION",
    ),
    migration,
  );
  assert.match(preflight, /^--[\s\S]*\nrollback;\nbegin;\n/);
  assert.match(preflight, /20261203130000_saju_products\.sql/);
  assert.match(preflight, /20261203130100_saju_orders\.sql/);
  assert.match(preflight, /set local role anon;/);
  assert.match(preflight, /set local role authenticated;/);
  assert.match(preflight, /set local role service_role;/);
  assert.match(preflight, /'42501'/);
  assert.match(preflight, /'23514'/);
  assert.match(preflight, /ok true error_code/);
  assert.match(preflight, /대문자 해시/);
  assert.match(preflight, /service_role insert·select/);
  assert.match(
    preflight,
    /AI_SAJU_LOGS_PREFLIGHT_OK: 제약·권한, anon·authenticated select·insert 거부/,
  );
  assert.doesNotMatch(preflight, /\bcommit\s*;/i);
  assert.doesNotMatch(
    preflight,
    /\b(?:insert\s+into|update|delete\s+from)\s+public\.saju_(?:orders|products)\b/i,
  );
});

test("롤백 확인은 새 테이블과 행이 남지 않았는지 본다", () => {
  const rollback = read(rollbackFile);

  assert.match(rollback, /^--[\s\S]*\nrollback;\n/);
  assert.match(rollback, /AI_SAJU_LOGS_PREFLIGHT_OK\(P0001\)/);
  assert.match(rollback, /saju_products와 saju_orders는 적용된 채 남아 있다/);
  assert.match(rollback, /'public\.ai_usage_log'/);
  assert.match(rollback, /'public\.saju_lookup_attempts'/);
  assert.match(rollback, /to_regclass\(name\) is not null/);
  assert.match(rollback, /to_regclass\('public\.saju_orders'\) is null/);
  assert.match(rollback, /public\.saju_orders RLS 비활성/);
  assert.match(rollback, /AI_SAJU_LOGS_ROLLBACK_FAILED/);
  assert.match(
    rollback,
    /AI_SAJU_LOGS_ROLLBACK_OK: 새 테이블·시퀀스·인덱스·정책·행 없음/,
  );
  assert.match(rollback, /select 'AI_SAJU_LOGS_ROLLBACK_OK' as result;/);
  assert.doesNotMatch(rollback, /\bcommit\s*;/i);
  assert.doesNotMatch(rollback, /create table/i);
});
