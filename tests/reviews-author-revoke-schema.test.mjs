import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const readSql = (path) =>
  readFileSync(new URL(`../supabase/${path}.sql`, import.meta.url), "utf8")
    .replaceAll("\r\n", "\n")
    .trimEnd();
const migration = readSql("migrations/20261221130000_reviews_author_revoke");
const preflight = readSql("tests/reviews_author_revoke_preflight");
const rollback = readSql("tests/reviews_author_revoke_rollback_check");

test("1단계와 후기 화면 전환이 운영에 들어간 뒤에만 권한을 철회한다", () => {
  assert.match(
    migration,
    /^-- 1단계 마이그레이션과 후기 화면 전환이 모두 운영/,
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
  assert.doesNotMatch(sql, /\b(?:insert|update|delete|policy|service_role)\b/i);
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
  assert.doesNotMatch(preflight, /(?:from|join)\s+public\.reviews\b/i);
  assert.equal(
    rollback
      .split("-- BEGIN EXACT MIGRATION\n")[1]
      ?.split("\n-- END EXACT MIGRATION")[0],
    migration,
  );
  assert.match(rollback, /^begin;/m);
  assert.match(rollback, /^rollback;\n\ndo \$verify_rollback\$/m);
  assert.doesNotMatch(rollback, /^\s*commit\b/im);
});
