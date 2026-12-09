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
const previousTransition = read("20261125013636_order_lookup_admin");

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

test("주문 함수의 인자·반환 형태와 기존 트리거·권한 선언을 유지한다", () => {
  const declarations = (sql) =>
    [
      ...sql.matchAll(
        /^create (?:or replace )?(function private\.[\s\S]*?^as \$\$)/gm,
      ),
    ].map(([, declaration]) => declaration);
  assert.deepEqual(declarations(migration), [
    ...declarations(previousTransition),
    ...declarations(previous),
  ]);
  assert.doesNotMatch(migration, /create or replace function public\./);
  assert.doesNotMatch(migration, /^(?:create|alter|drop) trigger\b/im);
  assert.doesNotMatch(migration, /\b(?:grant|revoke|policy)\b/i);
  assert.match(
    migration,
    /배송 없는 주문이 하나라도 생긴 뒤에는 되돌릴 수 없다/,
  );
});

test("배송 없는 주문의 완료·배송 전환과 기존 함수 복원 단계를 명시한다", () => {
  const transition = migration.match(
    /^create or replace function private\.enforce_order_transition\(\)[\s\S]*?^\$\$;/m,
  )?.[0];
  assert.ok(transition);
  assert.match(
    transition,
    /if old\.status = 'payment_confirmed'\s+and new\.status = 'completed'\s+and not old\.requires_shipping\s+and not new\.requires_shipping\s+then[\s\S]*?new\.completed_at := pg_catalog\.now\(\)/,
  );
  assert.match(
    transition,
    /if old\.status = 'payment_confirmed'\s+and new\.status = 'shipping'\s+and old\.requires_shipping\s+and new\.requires_shipping\s+then/,
  );
  const rollback = migration.split("-- 되돌리기\n")[1];
  assert.match(
    rollback,
    /20261125013636_order_lookup_admin\.sql의 private\.enforce_order_transition\(\) 정의만\n--\s+CREATE OR REPLACE FUNCTION으로 복원한다/,
  );
});
