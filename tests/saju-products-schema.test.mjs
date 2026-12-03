// SQL 본문 동기화와 보안 불변 조건을 검사한다. 실제 PostgreSQL 실행은 사전 검사가 담당한다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (file) =>
  readFileSync(new URL(file, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const between = (source, start, end) => source.split(start)[1].split(end)[0];

const migrationFile = "../supabase/migrations/20261203130000_saju_products.sql";
const preflightFile = "../supabase/tests/saju_products_preflight.sql";
const rollbackFile = "../supabase/tests/saju_products_rollback_check.sql";

const loveToc = [
  "배우자 상과 끌리는 이성",
  "인연이 오는 시기",
  "반복되는 갈등과 해결",
  "결혼 준비",
  "궁합과 관계 흐름",
];
const newyearToc = [
  "달마다의 흐름",
  "재물과 소비",
  "직업·학업·이직",
  "대인관계와 귀인",
  "개운과 분기별 할 일",
];

const productToc = (source, slug) => {
  const match = source.match(
    new RegExp(`'${slug}',[\\s\\S]*?'(\\[[\\s\\S]*?\\])'::jsonb`),
  );
  assert.ok(match, slug);
  return JSON.parse(match[1]);
};

test("사전 검사는 상품 마이그레이션 전체를 그대로 포함한다", () => {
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
  assert.match(migration, /SAJU_PRODUCTS_ALREADY_EXISTS/);
  assert.match(migration, /SAJU_PRODUCTS_PREREQUISITE_FAILED/);
  assert.match(migration, /private\.is_admin\(\)/);
  assert.match(migration, /private\.set_updated_at\(\)/);
  assert.doesNotMatch(migration, /2027/);
  assert.doesNotMatch(
    migration,
    /\bcreate\s+(?:table|index|trigger|policy|function)\s+if\s+not\s+exists\b/i,
  );
  assert.doesNotMatch(migration, /security definer/i);
});

test("RLS·정책 이름·update 열·초기 두 상품이 고정되어 있다", () => {
  const migration = read(migrationFile);

  assert.match(
    migration,
    /alter table public\.saju_products enable row level security/,
  );
  assert.equal((migration.match(/create policy /g) ?? []).length, 2);
  assert.match(
    migration,
    /create policy saju_products_select_visible_or_admin/,
  );
  assert.match(migration, /create policy saju_products_update_admin/);
  assert.match(
    migration,
    /for select\s+to anon, authenticated\s+using \(is_visible or \(select private\.is_admin\(\)\)\)/,
  );
  assert.match(
    migration,
    /for update\s+to authenticated\s+using \(\(select private\.is_admin\(\)\)\)\s+with check \(\(select private\.is_admin\(\)\)\)/,
  );
  assert.doesNotMatch(migration, /for insert\b/i);
  assert.doesNotMatch(migration, /for delete\b/i);
  assert.doesNotMatch(migration, /grant insert\b/i);
  assert.doesNotMatch(migration, /grant delete\b/i);
  assert.match(
    migration,
    /grant update \(\s*name,\s*summary,\s*list_price,\s*price,\s*toc,\s*is_visible,\s*sort_order\s*\)\s*on public\.saju_products to authenticated/,
  );
  assert.match(
    migration,
    /grant select on public\.saju_products\s+to anon, authenticated, service_role/,
  );
  assert.deepEqual(productToc(migration, "love-marriage"), loveToc);
  assert.deepEqual(productToc(migration, "newyear"), newyearToc);
  assert.match(
    migration,
    /'love-marriage',\s*'연애·결혼 사주',\s*'seonnyeo',\s*'',\s*79000,\s*39800,/,
  );
  assert.match(
    migration,
    /'newyear',\s*'신년 종합운',\s*'mago',\s*'',\s*89000,\s*39800,/,
  );
});

test("사전 검사와 롤백 확인이 숨김·권한·임시 사용자를 검사한다", () => {
  const preflight = read(preflightFile);
  const rollback = read(rollbackFile);

  assert.equal(
    between(preflight, "-- BEGIN EXACT SNAPSHOT\n", "\n-- END EXACT SNAPSHOT"),
    between(rollback, "-- BEGIN EXACT SNAPSHOT\n", "\n-- END EXACT SNAPSHOT"),
  );
  assert.match(preflight, /^--[\s\S]*\nrollback;\nbegin;\n/);
  assert.match(rollback, /^--[\s\S]*\nrollback;\n/);
  assert.match(preflight, /set local role anon;/i);
  assert.match(preflight, /set local role authenticated;/i);
  assert.match(preflight, /set local role service_role;/i);
  assert.match(preflight, /익명에게 숨김 상품이 안 보임/);
  assert.match(preflight, /관리자에게는 보임/);
  assert.match(preflight, /일반 회원 update 거부/);
  assert.match(preflight, /잘못된 character_key 거부/);
  assert.match(preflight, /price 0 거부/);
  assert.match(preflight, /insert into auth\.users \(id, email\)/);
  assert.match(preflight, /5a3a0000-0000-4000-8000-000000000001/);
  assert.match(preflight, /saju-products-member@example\.invalid/);
  assert.match(preflight, /SAJU_PRODUCTS_PREFLIGHT_OK/);
  assert.match(preflight, /detail = baseline::text/);
  assert.match(rollback, /baseline jsonb := null;/);
  assert.match(rollback, /5a3a0000-0000-4000-8000-000000000001/);
  assert.match(rollback, /saju-products-member@example\.invalid/);
  assert.match(rollback, /SAJU_PRODUCTS_ROLLBACK_FAILED: 새 객체 잔존/);
  assert.match(
    rollback,
    /SAJU_PRODUCTS_ROLLBACK_FAILED: 임시 사용자·profile 잔존/,
  );
  assert.match(rollback, /<> 0/);
  assert.match(rollback, /임시 사용자·profile 잔존 0/);
  assert.match(rollback, /SAJU_PRODUCTS_ROLLBACK_OK/);
  assert.doesNotMatch(preflight, /\bcommit\s*;/i);
  assert.doesNotMatch(rollback, /\bcommit\s*;/i);
  assert.doesNotMatch(
    preflight,
    /\b(?:update|delete\s+from)\s+public\.profiles\b/i,
  );
});
