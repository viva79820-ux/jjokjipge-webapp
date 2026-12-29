import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const readSql = (path) =>
  readFileSync(new URL(`../supabase/${path}.sql`, import.meta.url), "utf8")
    .replaceAll("\r\n", "\n")
    .trimEnd();
const migration = readSql("migrations/20261229130000_points_settings");
const preflight = readSql("tests/points_settings_preflight");
const rollback = readSql("tests/points_settings_rollback_check");
const compact = (sql) => sql.replace(/\s+/g, " ").trim();
const tables = "public.point_settings, public.point_setting_changes";
const getter = "public.get_point_settings()";
const setter =
  "public.update_point_settings(integer, integer, integer, integer, integer, integer, uuid)";

test("포인트 설정 키와 지급 전 초기값을 고정한다", () => {
  const seed = migration.match(
    /insert into public\.point_settings \(key, value\) values([\s\S]*?);/,
  )[1];
  assert.deepEqual(
    [...seed.matchAll(/\('([a-z0-9_]+)', (\d+)\)/g)].map(([, key, value]) => [
      key,
      Number(value),
    ]),
    [
      ["signup_points", 0],
      ["review_points", 0],
      ["bonus_percent_10000", 0],
      ["bonus_percent_30000", 3],
      ["bonus_percent_50000", 5],
      ["bonus_percent_100000", 10],
    ],
  );
  assert.doesNotMatch(
    migration,
    /\b(?:point_accounts|point_lots|point_transactions|point_transaction_lots)\b|\breferences\b/i,
  );
});

test("두 표는 RLS를 켜고 서비스 역할에는 조회 및 두 함수 호출만 허용한다", () => {
  assert.deepEqual(
    [...migration.matchAll(/^alter table (.*?) enable row level security;/gm)]
      .map(([, name]) => name)
      .join(", "),
    tables,
  );
  assert.deepEqual(
    [...migration.matchAll(/^(?:revoke|grant) [\s\S]*?;/gm)].map(([acl]) =>
      compact(acl),
    ),
    [
      `revoke all on table ${tables} from public, anon, authenticated, service_role;`,
      `grant select on table ${tables} to service_role;`,
      `revoke all on function ${getter}, ${setter} from public, anon, authenticated, service_role;`,
      `grant execute on function ${getter}, ${setter} to service_role;`,
    ],
  );
  assert.equal(
    [...migration.matchAll(/security definer\nset search_path = ''/g)].length,
    2,
  );
});

test("저장 순서대로 잠금을 얻은 뒤 바뀐 행만 기록한다", () => {
  assert.match(
    migration,
    /POINT_SETTING_INVALID_INPUT[\s\S]+perform 1 from public\.point_settings order by key for update;[\s\S]+previous\.value <> requested\.value[\s\S]+returning s\.key, previous\.value as old_value, s\.value as new_value[\s\S]+insert into public\.point_setting_changes/,
  );
  assert.doesNotMatch(
    migration,
    /(?:update|delete from) public\.point_setting_changes\b/i,
  );
});

test("사전 검사는 읽기 전용이고 롤백 검사는 실제 마이그레이션과 같다", () => {
  assert.doesNotMatch(preflight, /\b(?:insert|update|delete|alter|drop)\b/i);
  assert.match(preflight, /POINT_SETTINGS_PREFLIGHT_OK/);
  assert.equal(
    rollback
      .split("-- BEGIN EXACT MIGRATION\n")[1]
      ?.split("\n-- END EXACT MIGRATION")[0],
    migration,
  );
  assert.doesNotMatch(rollback, /^\s*commit\b/im);
  assert.match(
    rollback,
    /^rollback;\n\ndo \$verify_rollback\$[\s\S]*POINT_SETTINGS_ROLLBACK_OK/m,
  );
});

test("되돌릴 때 쓰기를 막고 기록이 없어야 두 함수와 표를 지운다", () => {
  const down = migration.split("-- BEGIN ROLLBACK SQL\n")[1];
  assert.match(
    down,
    /lock table public\.point_settings, public\.point_setting_changes in access exclusive mode;[\s\S]+if exists \(select 1 from public\.point_setting_changes\) then[\s\S]+raise exception 'POINT_SETTINGS_ROLLBACK_HAS_CHANGES';/,
  );
  assert.ok(down.includes(`-- drop function ${setter};`));
  assert.ok(down.includes(`-- drop function ${getter};`));
  assert.ok(
    down.includes(
      "-- drop table public.point_setting_changes, public.point_settings;",
    ),
  );
  assert.doesNotMatch(down, /\bcascade\b/i);
});
