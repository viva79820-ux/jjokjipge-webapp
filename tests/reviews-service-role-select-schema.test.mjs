import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const readSql = (path) =>
  readFileSync(new URL(`../supabase/${path}.sql`, import.meta.url), "utf8")
    .replaceAll("\r\n", "\n")
    .trimEnd();
const migration = readSql("migrations/20261221125000_reviews_service_role_select");
const preflight = readSql("tests/reviews_service_role_select_preflight");
const rollback = readSql("tests/reviews_service_role_select_rollback_check");
const adminColumns = [
  "id",
  "counselor_id",
  "product_id",
  "rating",
  "body",
  "created_at",
  "author_name",
  "is_published",
  "publish_consent",
  "updated_at",
];

test("관리자 후기 조회에 필요한 열만 서비스 역할에 추가한다", () => {
  const sql = migration.replace(/^--.*$/gm, "").trim();
  const grant = sql.match(
    /^grant select \(([^)]+)\) on public\.reviews to service_role;$/,
  );
  assert.ok(grant);
  assert.deepEqual(grant[1].split(",").map((column) => column.trim()), adminColumns);
});

test("사전 검사는 기존 유효 권한과 직접 부여 권한을 후기 데이터 없이 확인한다", () => {
  assert.match(preflight, /as phase_one_ready/);
  assert.match(preflight, /as anon_raw_select/);
  assert.match(preflight, /as authenticated_raw_select/);
  assert.match(preflight, /as service_role_table_select/);
  assert.match(preflight, /as service_role_column_select/);
  assert.match(preflight, /as service_role_direct_column_select/);
  assert.doesNotMatch(preflight, /(?:from|join)\s+public\.reviews\b/i);
});

test("원본 마이그레이션으로 조회를 검증하고 손님·회원 권한과 롤백을 확인한다", () => {
  assert.equal(
    rollback
      .split("-- BEGIN EXACT MIGRATION\n")[1]
      ?.split("\n-- END EXACT MIGRATION")[0],
    migration,
  );
  assert.match(rollback, /^begin;/m);
  assert.match(rollback, /REVIEWS_SERVICE_ROLE_SELECT_BROWSER_GRANTS_CHANGED/);
  const projection = rollback.match(
    /set local role service_role;\s+select ([^;]+?)\s+into admin_review\s+from public\.reviews/,
  );
  assert.ok(projection);
  assert.deepEqual(
    projection[1].split(",").map((column) => column.trim().replace(/^r\./, "")),
    adminColumns,
  );
  assert.match(rollback, /^rollback to savepoint before_service_role_grant;/m);
  assert.match(rollback, /REVIEWS_SERVICE_ROLE_SELECT_ROLLBACK_ACL_NOT_RESTORED/);
  assert.match(rollback, /^rollback;\n\ndo \$verify_rollback\$/m);
  assert.doesNotMatch(rollback, /^\s*commit\b/im);
});
