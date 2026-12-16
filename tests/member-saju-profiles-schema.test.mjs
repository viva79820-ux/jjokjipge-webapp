// SQL 본문과 권한 범위를 검사한다. 운영 데이터베이스에는 적용하지 않는다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (file) =>
  readFileSync(new URL(file, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const between = (source, start, end) => source.split(start)[1].split(end)[0];
const executableSql = (source) =>
  source
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n");

const migrationFile =
  "../supabase/migrations/20261216160000_member_saju_profiles.sql";
const preflightFile = "../supabase/tests/member_saju_profiles_preflight.sql";
const rollbackFile = "../supabase/tests/member_saju_profiles_rollback_check.sql";

function tableBody(sql) {
  const marker = "create table public.member_saju_profiles (";
  const start = sql.indexOf(marker);
  assert.notEqual(start, -1);
  const rest = sql.slice(start + marker.length);
  const end = rest.indexOf("\n);");
  assert.notEqual(end, -1);
  return rest.slice(0, end);
}

function columnNames(body) {
  return [...body.matchAll(/^  ([a-z_]+) /gm)]
    .map((match) => match[1])
    .filter((name) => name !== "constraint");
}

test("회원 사주 정보는 입력 칸과 동의 시각만 가진다", () => {
  const migration = read(migrationFile);
  const columns = columnNames(tableBody(migration));

  assert.deepEqual(columns, [
    "user_id",
    "gender",
    "calendar",
    "birth_year",
    "birth_month",
    "birth_day",
    "is_leap_month",
    "birth_hour",
    "birth_minute",
    "consent_at",
    "consent_version",
    "created_at",
    "updated_at",
  ]);
  assert.equal((migration.match(/create table /g) ?? []).length, 1);
  assert.match(
    migration,
    /user_id uuid primary key\s+constraint member_saju_profiles_user_id_fkey\s+references auth\.users \(id\)\s+on delete cascade/,
  );
  assert.match(migration, /gender in \('female', 'male'\)/);
  assert.match(migration, /calendar in \('solar', 'lunar'\)/);
  assert.match(
    migration,
    /birth_year between 1930 and 2100/,
  );
  assert.match(migration, /birth_month between 1 and 12/);
  assert.match(migration, /calendar = 'lunar'\s+and birth_day between 1 and 30/);
  assert.match(
    migration,
    /calendar = 'lunar' or is_leap_month = false/,
  );
  assert.match(
    migration,
    /birth_hour is null\s+and birth_minute is null/,
  );
  assert.match(
    migration,
    /birth_hour is not null\s+and birth_minute is not null/,
  );
  assert.match(migration, /birth_hour between 0 and 23/);
  assert.match(migration, /birth_minute between 0 and 59/);
  assert.match(
    migration,
    /char_length\(consent_version\) between 1 and 40/,
  );
  assert.match(migration, /consent_at timestamptz not null/);
  assert.doesNotMatch(migration, /consent_at timestamptz not null default/);
  assert.doesNotMatch(migration, /\b(name|phone|chart|time_unknown)\b/i);
});

test("본인만 읽고 쓰고 지우며 기존 표와 탈퇴 함수는 그대로다", () => {
  const migration = read(migrationFile);

  assert.match(
    migration,
    /create policy member_saju_profiles_select_own[\s\S]*for select\s+to authenticated\s+using \(user_id = \(select auth\.uid\(\)\)\);/,
  );
  assert.match(
    migration,
    /create policy member_saju_profiles_insert_own[\s\S]*for insert\s+to authenticated\s+with check \(user_id = \(select auth\.uid\(\)\)\);/,
  );
  assert.match(
    migration,
    /create policy member_saju_profiles_update_own[\s\S]*for update\s+to authenticated\s+using \(user_id = \(select auth\.uid\(\)\)\)\s+with check \(user_id = \(select auth\.uid\(\)\)\);/,
  );
  assert.match(
    migration,
    /create policy member_saju_profiles_delete_own[\s\S]*for delete\s+to authenticated\s+using \(user_id = \(select auth\.uid\(\)\)\);/,
  );
  assert.equal((migration.match(/\bcreate policy\b/g) ?? []).length, 4);
  assert.doesNotMatch(migration, /is_admin/);
  assert.doesNotMatch(migration, /for select\s+to anon/i);
  assert.match(
    migration,
    /revoke all on public\.member_saju_profiles\s+from public, anon, authenticated, service_role;/,
  );
  assert.match(
    migration,
    /grant select, insert, update, delete\s+on public\.member_saju_profiles\s+to authenticated;/,
  );
  assert.equal((migration.match(/\bgrant\b/gi) ?? []).length, 1);
  assert.match(
    migration,
    /create trigger member_saju_profiles_set_updated_at\nbefore update on public\.member_saju_profiles\nfor each row\nexecute function private\.set_updated_at\(\);/,
  );
  assert.match(
    migration,
    /alter table public\.member_saju_profiles enable row level security;/,
  );
  assert.doesNotMatch(migration, /saju_chat_threads|saju_orders/);
  assert.doesNotMatch(
    migration,
    /\b(?:alter table|insert into|update|delete from)\s+public\.(?:profiles|member_consents)\b/i,
  );
  assert.doesNotMatch(
    migration,
    /(?:create|replace|drop|alter)\s+(?:or replace\s+)?function[\s\S]*delete_own_account/i,
  );
  assert.doesNotMatch(migration, /\bcommit\s*;/i);
});

test("사전 검사는 적용 전 상태를 한 줄로 돌려준다", () => {
  const preflight = read(preflightFile);
  const executable = executableSql(preflight).trim();

  assert.match(executable, /^select jsonb_build_object\(/);
  assert.match(executable, /as result\s+from \(/);
  assert.match(preflight, /MEMBER_SAJU_PROFILES_PREFLIGHT_OK/);
  assert.match(preflight, /MEMBER_SAJU_PROFILES_PREFLIGHT_FAILED/);
  for (const flag of [
    "table_absent",
    "policy_absent",
    "trigger_absent",
    "constraint_absent",
    "auth_users",
    "set_updated_at",
    "role_anon",
    "role_authenticated",
    "role_service_role",
  ]) {
    assert.match(preflight, new RegExp(`'${flag}'`));
    assert.match(preflight, new RegExp(`as ${flag}`));
  }
  assert.doesNotMatch(executable, /\b(create|insert|update|delete|alter|drop|grant|revoke|commit|begin)\b/i);
});

test("롤백 검사는 마이그레이션을 실행한 뒤 예외로 되돌린다", () => {
  const migration = read(migrationFile).trimEnd();
  const rollback = read(rollbackFile);

  assert.equal(
    between(
      rollback,
      "-- BEGIN EXACT MIGRATION\n",
      "\n-- END EXACT MIGRATION",
    ),
    migration,
  );
  assert.match(rollback, /^--[\s\S]*\nbegin;\n/);
  assert.match(rollback, /set local lock_timeout = '2s';/);
  assert.match(rollback, /set local statement_timeout = '10s';/);
  assert.match(rollback, /set local role authenticated;/);
  assert.match(rollback, /set local role anon;/);
  assert.match(rollback, /set local role service_role;/);
  assert.match(rollback, /message = 'MEMBER_SAJU_PROFILES_ROLLBACK_OK'/);
  assert.match(rollback, /member_saju_profiles_gender_check/);
  assert.match(rollback, /member_saju_profiles_birth_year_check/);
  assert.match(rollback, /set birth_year = 2101/);
  assert.match(rollback, /member_saju_profiles_birth_day_check/);
  assert.match(rollback, /member_saju_profiles_leap_month_check/);
  assert.match(rollback, /member_saju_profiles_birth_time_check/);
  assert.match(rollback, /member_saju_profiles_consent_version_check/);
  assert.doesNotMatch(executableSql(rollback), /\bcommit\s*;/i);
});
