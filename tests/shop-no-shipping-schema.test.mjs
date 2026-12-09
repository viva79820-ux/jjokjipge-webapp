import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (name) =>
  readFileSync(
    new URL(`../supabase/migrations/${name}.sql`, import.meta.url),
    "utf8",
  ).replaceAll("\r\n", "\n");
const migration = read("20261209120000_shop_no_shipping_products");
const previous = read("20261130093400_shop_price_shipping");

test("상품과 주문은 기본 배송 대상으로 두고 주소 형식 제약은 유지한다", () => {
  assert.match(
    migration,
    /alter table public\.products\s+add column requires_shipping boolean not null default true;/,
  );
  assert.match(
    migration,
    /alter table public\.orders\s+add column requires_shipping boolean not null default true,\s+alter column postal_code drop not null,\s+alter column address_line1 drop not null,/,
  );
  assert.match(migration, /add constraint orders_requires_shipping_check/);
  assert.doesNotMatch(migration, /drop constraint/);
});

test("주문 함수의 인자·반환 형태와 기존 권한 선언을 유지한다", () => {
  const declarations = (sql) =>
    [
      ...sql.matchAll(/create or replace function private\.[\s\S]*?^as \$\$/gm),
    ].map(([declaration]) => declaration);
  assert.equal(declarations(migration).length, 2);
  assert.deepEqual(declarations(migration), declarations(previous));
  assert.doesNotMatch(migration, /create or replace function public\./);
  assert.doesNotMatch(migration, /\b(?:grant|revoke|policy)\b/i);
  assert.match(
    migration,
    /배송 없는 주문이 하나라도 생긴 뒤에는 되돌릴 수 없다/,
  );
});
