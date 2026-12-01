import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (file) =>
  readFileSync(new URL(file, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const between = (source, start, end) => source.split(start)[1].split(end)[0];

const migrationFile =
  "../supabase/migrations/20261201092644_lecture_provider_railway.sql";
const preflightFile =
  "../supabase/tests/20261201092644_lecture_provider_railway_preflight.sql";
const rollbackFile =
  "../supabase/tests/20261201092644_lecture_provider_railway_rollback_check.sql";

test("사전 검사는 provider 마이그레이션 전체를 그대로 포함한다", () => {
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
  assert.match(
    migration,
    /check \(provider in \('mock', '[a-z]+', 'railway'\)\)/,
  );
  assert.match(migration, /drop constraint lecture_lessons_provider_check/);
  assert.match(migration, /20261130125523_lecture_service_role_grants\.sql/);
  assert.doesNotMatch(migration, /create policy/i);
  assert.doesNotMatch(migration, /\bgrant\b/i);
  assert.doesNotMatch(migration, /revoke/i);
  assert.doesNotMatch(migration, /create function/i);
  assert.doesNotMatch(migration, /create trigger/i);
  assert.doesNotMatch(migration, /security definer/i);
});

test("사전 검사와 롤백은 railway 차시 저장과 원본 제한을 고정한다", () => {
  const preflight = read(preflightFile);
  const rollback = read(rollbackFile);
  assert.equal(
    between(preflight, "-- BEGIN EXACT SNAPSHOT\n", "\n-- END EXACT SNAPSHOT"),
    between(rollback, "-- BEGIN EXACT SNAPSHOT\n", "\n-- END EXACT SNAPSHOT"),
  );
  assert.match(preflight, /20261130125523 service_role/);
  assert.match(preflight, /service_role provider=railway 차시 저장/);
  assert.match(preflight, /provider nope 거부/);
  assert.match(preflight, /authenticated provider 칸 저장 거부/);
  assert.match(preflight, /lecture-provider-railway@example\.invalid/);
  assert.match(preflight, /c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4/);
  assert.match(preflight, /LECTURE_PROVIDER_RAILWAY_PREFLIGHT_OK/);
  assert.match(preflight, /detail = baseline::text/);
  assert.match(rollback, /baseline jsonb := null;/);
  assert.match(rollback, /LECTURE_PROVIDER_RAILWAY_ROLLBACK_OK/);
  assert.match(rollback, /provider 제한이 railway 추가 전으로 돌아오지 않음/);
  assert.match(rollback, /임시 사용자·profile·railway 차시 잔존/);
  assert.doesNotMatch(preflight, /\bcommit\s*;/i);
  assert.doesNotMatch(rollback, /\bcommit\s*;/i);
});
