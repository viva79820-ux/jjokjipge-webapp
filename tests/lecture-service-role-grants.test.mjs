// SQL 본문이 grant만 하는지, 사전 검사가 그 본문과 적용 전후 차시 쓰기를 나누는지 본다.
// 실제 PostgreSQL 실행 검증을 대체하지 않는다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (file) =>
  readFileSync(new URL(file, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const between = (source, start, end) => source.split(start)[1].split(end)[0];

const migrationFile =
  "../supabase/migrations/20261130125523_lecture_service_role_grants.sql";
const preflightFile =
  "../supabase/tests/lecture_service_role_grants_preflight.sql";
const rollbackFile =
  "../supabase/tests/lecture_service_role_grants_rollback_check.sql";

test("사전 검사는 권한 마이그레이션 전체를 그대로 포함한다", () => {
  const migration = read(migrationFile).trimEnd();
  const preflight = read(preflightFile);
  const statements = migration
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("--"))
    .join("\n");

  assert.equal(
    between(
      preflight,
      "-- BEGIN EXACT MIGRATION\n",
      "\n-- END EXACT MIGRATION",
    ),
    migration,
  );
  assert.equal(
    statements,
    "grant select on public.teachers, public.lecture_upload_consents to service_role;",
  );
  assert.doesNotMatch(statements, /\b(revoke|drop|policy|alter|create)\b/i);
  assert.doesNotMatch(migration, /^\s*(revoke|drop|alter|create)\b/im);
  assert.doesNotMatch(migration, /\bpolicy\b/i);
});

test("사전 검사와 롤백은 적용 전 실패와 적용 후 service_role 차시 쓰기를 고정한다", () => {
  const preflight = read(preflightFile);
  const rollback = read(rollbackFile);
  const migrationAt = preflight.indexOf("-- BEGIN EXACT MIGRATION");
  const migrationEnd = preflight.indexOf("-- END EXACT MIGRATION");
  const beforeRole = preflight.indexOf("set local role service_role;");
  const afterRole = preflight.indexOf(
    "set local role service_role;",
    migrationEnd,
  );

  assert.equal(
    between(preflight, "-- BEGIN EXACT SNAPSHOT\n", "\n-- END EXACT SNAPSHOT"),
    between(rollback, "-- BEGIN EXACT SNAPSHOT\n", "\n-- END EXACT SNAPSHOT"),
  );
  assert.ok(beforeRole !== -1 && beforeRole < migrationAt);
  assert.ok(afterRole !== -1 && afterRole > migrationEnd);
  assert.match(preflight, /적용 전 service_role 차시 추가 실패/);
  assert.match(preflight, /적용 후 service_role 차시 추가와 processing 기록/);
  assert.ok(
    preflight.indexOf("적용 전 service_role 차시 추가 실패") < migrationAt,
  );
  assert.ok(
    preflight.indexOf("적용 후 service_role 차시 추가와 processing 기록") >
      migrationEnd,
  );
  assert.match(
    preflight,
    /provider,\n\s+provider_video_id,\n\s+status\n\) values \([\s\S]*?'\[테스트\]용 임의 값',\n\s+'created'/,
  );
  assert.match(preflight, /status = 'processing'/);
  assert.match(preflight, /lecture-service-role-teacher@example\.invalid/);
  assert.match(preflight, /c3c3c3c3-c3c3-43c3-83c3-c3c3c3c3c3c3/);
  assert.match(preflight, /c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4/);
  assert.match(preflight, /insert into auth\.users \(id, email\)/);
  assert.match(preflight, /LECTURE_SERVICE_ROLE_GRANTS_PREFLIGHT_OK/);
  assert.match(preflight, /detail = baseline::text/);
  assert.match(preflight, /^--[\s\S]*\nrollback;\nbegin;\n/);
  assert.doesNotMatch(preflight, /\bcommit\s*;/i);
  assert.doesNotMatch(preflight, /delete\s+from\s+storage\./i);
  assert.match(rollback, /baseline jsonb := null;/);
  assert.match(rollback, /LECTURE_SERVICE_ROLE_GRANTS_ROLLBACK_OK/);
  assert.match(rollback, /lecture-service-role-teacher@example\.invalid/);
  assert.match(rollback, /c3c3c3c3-c3c3-43c3-83c3-c3c3c3c3c3c3/);
  assert.match(rollback, /<> 0/);
  assert.match(rollback, /임시 사용자·profile·Storage 객체 잔존 0/);
  assert.doesNotMatch(rollback, /\bcommit\s*;/i);
  assert.doesNotMatch(rollback, /delete\s+from\s+storage\./i);
});
