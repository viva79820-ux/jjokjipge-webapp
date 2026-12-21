import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const readSql = (path) =>
  readFileSync(new URL(`../supabase/${path}.sql`, import.meta.url), "utf8")
    .replaceAll("\r\n", "\n")
    .trimEnd();
const serviceGrant = readSql(
  "migrations/20261221125000_reviews_service_role_select",
);
const migration = readSql("migrations/20261221130000_reviews_author_revoke");
const preflight = readSql("tests/reviews_author_revoke_preflight");
const rollback = readSql("tests/reviews_author_revoke_rollback_check");

test("1단계, 2a와 후기 화면 전환이 운영에 들어간 뒤에만 권한을 철회한다", () => {
  assert.match(
    migration,
    /^-- 1단계, 2a 서비스 역할 조회 권한, 후기 화면 전환이 모두 운영/,
  );
  const prerequisite = migration.split("\nrevoke select")[0];
  assert.match(prerequisite, /attname = 'author_name_masked'/);
  assert.match(prerequisite, /conname = 'reviews_published_requires_consent'/);
  assert.match(
    prerequisite,
    /raise exception 'REVIEWS_AUTHOR_REVOKE_PHASE_ONE_REQUIRED'/,
  );
});

test("표와 원본 이름의 조회 권한을 철회하고 기존 공개 열 범위만 유지한다", () => {
  const sql = migration.replace(/^--.*$/gm, "");
  const tableRevoke =
    "revoke select on public.reviews from public, anon, authenticated;";
  const columnRevoke =
    "revoke select (author_name) on public.reviews from public, anon, authenticated;";
  const grant = sql.match(
    /grant select \(([^)]+)\) on public\.reviews to anon, authenticated;/,
  );
  assert.ok(grant);
  assert.ok(sql.includes(tableRevoke) && sql.includes(columnRevoke));
  assert.ok(sql.indexOf(tableRevoke) < sql.indexOf(columnRevoke));
  assert.ok(sql.indexOf(columnRevoke) < grant.index);
  assert.deepEqual(
    grant[1].split(",").map((column) => column.trim()),
    [
      "id",
      "counselor_id",
      "product_id",
      "author_name_masked",
      "rating",
      "body",
      "is_published",
      "created_at",
      "updated_at",
    ],
  );
  assert.doesNotMatch(sql, /\b(?:insert|update|delete|policy)\b/i);
});

test("2a의 직접 열 권한을 확인하되 서비스 역할 권한을 변경하지 않는다", () => {
  const sql = migration.replace(/^--.*$/gm, "");
  const required = sql.match(/if not array\[([^\]]+)\] <@ array\(/);
  const granted = serviceGrant.match(
    /grant select \(([^)]+)\) on public\.reviews to service_role;/,
  );
  assert.ok(required && granted);
  assert.deepEqual(
    required[1].split(",").map((column) => column.trim().replaceAll("'", "")),
    granted[1].split(",").map((column) => column.trim()),
  );
  assert.match(sql, /acl.grantee = 'service_role'::regrole/);
  assert.match(
    sql.split("\nrevoke select")[0],
    /raise exception 'REVIEWS_AUTHOR_REVOKE_SERVICE_ROLE_GRANT_REQUIRED'/,
  );
  assert.doesNotMatch(sql, /\b(?:grant|revoke)\b[^;]*\bservice_role\b/i);
});

test("권한 사전 검사는 후기 데이터를 읽지 않고, 원본 마이그레이션을 적용한 뒤 롤백한다", () => {
  assert.match(
    preflight,
    /has_column_privilege\('anon', 'public\.reviews', 'author_name', 'SELECT'\)/,
  );
  assert.match(
    preflight,
    /has_column_privilege\('authenticated', 'public\.reviews', 'author_name', 'SELECT'\)/,
  );
  assert.match(
    preflight,
    /has_column_privilege\('service_role', a\.attrelid, a\.attnum, 'SELECT'\)/,
  );
  assert.match(preflight, /as service_role_column_select/);
  assert.match(preflight, /as service_role_direct_column_select/);
  assert.match(
    preflight,
    /when not service_role_grant_ready then 'REVIEWS_AUTHOR_REVOKE_SERVICE_ROLE_GRANT_REQUIRED'/,
  );
  assert.doesNotMatch(preflight, /(?:from|join)\s+public\.reviews\b/i);
  assert.equal(
    rollback
      .split("-- BEGIN EXACT MIGRATION\n")[1]
      ?.split("\n-- END EXACT MIGRATION")[0],
    migration,
  );
  assert.match(rollback, /^begin;/m);
  assert.match(rollback, /^rollback;\n\ndo \$verify_rollback\$/m);
  assert.match(
    rollback,
    /set local role service_role;\s+select [^;]+into admin_review\s+from public\.reviews/,
  );
  assert.match(rollback, /'select author_name from public\.reviews where id = \$1'/);
  assert.match(rollback, /exception when insufficient_privilege/);
  assert.match(rollback, /restored_acl is distinct from .*before_acl/);
  assert.doesNotMatch(rollback, /^\s*commit\b/im);
});
