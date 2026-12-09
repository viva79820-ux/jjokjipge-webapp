import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const ts = createRequire(import.meta.url)("typescript");
const root = new URL("../", import.meta.url);
const read = (file) =>
  readFileSync(new URL(file, root), "utf8").replaceAll("\r\n", "\n");
const between = (source, start, end) => source.split(start)[1].split(end)[0];

function load(file) {
  const exports = {};
  new Function(
    "require",
    "exports",
    ts.transpileModule(read(file), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
  )(() => {
    throw new Error("unexpected import");
  }, exports);
  return exports;
}

const rules = load("lib/products/rules.ts");

test("배송비는 담긴 상품 중 가장 큰 값이고 브라우저 합계는 쓰지 않는다", () => {
  const onlyZero = rules.resolveOrderAmounts({
    lines: [
      { unitPrice: 5000, quantity: 2, shippingFee: 0 },
      { unitPrice: 29000, quantity: 1, shippingFee: 0 },
    ],
    clientTotal: 99999,
  });
  assert.equal(onlyZero.shippingFee, 0);
  assert.equal(onlyZero.subtotal, 39000);
  assert.equal(onlyZero.total, 39000);
  assert.notEqual(onlyZero.total, onlyZero.clientTotal);

  const mixed = rules.resolveOrderAmounts({
    lines: [
      { unitPrice: 29000, quantity: 1, shippingFee: 3000 },
      { unitPrice: 5000, quantity: 1, shippingFee: 0 },
    ],
    clientTotal: 1,
  });
  assert.equal(mixed.shippingFee, 3000);
  assert.equal(mixed.subtotal, 34000);
  assert.equal(mixed.total, 37000);
  assert.notEqual(mixed.total, mixed.clientTotal);

  const repeated = rules.resolveOrderAmounts({
    lines: [
      { unitPrice: 29000, quantity: 1, shippingFee: 3000 },
      { unitPrice: 1000, quantity: 3, shippingFee: 3000 },
    ],
    clientTotal: 6000,
  });
  assert.equal(repeated.shippingFee, 3000);
  assert.equal(repeated.subtotal, 32000);
  assert.equal(repeated.total, 35000);
  assert.notEqual(repeated.total, repeated.clientTotal);
});

test("할인 전 가격은 판매가보다 클 때만 보인다", () => {
  assert.equal(rules.visibleCompareAtPrice(null, 29000), null);
  assert.equal(rules.visibleCompareAtPrice(undefined, 29000), null);
  assert.equal(rules.visibleCompareAtPrice(29000, 29000), null);
  assert.equal(rules.visibleCompareAtPrice(10000, 29000), null);
  assert.equal(rules.visibleCompareAtPrice(100000, 29000), 100000);
});

test("관리자 입력은 할인 전 가격을 비울 수 있고 배송비 기본은 0원이다", () => {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    name: "테스트 한정 부적",
    description: "테스트 설명",
    price: "29000",
    compare_at_price: "100000",
    shipping_fee: "3000",
    image_path: "",
    image_alt: "",
    is_published: "false",
    is_sold_out: "false",
    is_limited: "true",
    sort_order: "0",
  }))
    data.append(key, value);
  const parsed = rules.parseProduct(data);
  assert.deepEqual(parsed.errors, {});
  assert.equal(parsed.patch.price, 29000);
  assert.equal(parsed.patch.compare_at_price, 100000);
  assert.equal(parsed.patch.shipping_fee, 3000);
  assert.equal(parsed.patch.is_limited, true);

  const empty = new FormData();
  for (const [key, value] of data.entries())
    empty.append(
      key,
      key === "compare_at_price" ? "" : key === "shipping_fee" ? "0" : value,
    );
  const cleared = rules.parseProduct(empty);
  assert.deepEqual(cleared.errors, {});
  assert.equal(cleared.patch.compare_at_price, null);
  assert.equal(cleared.patch.shipping_fee, 0);

  const low = new FormData();
  for (const [key, value] of data.entries())
    low.append(key, key === "compare_at_price" ? "5000" : value);
  assert.equal(rules.parseProduct(low).patch.compare_at_price, 5000);
  assert.equal(
    rules.visibleCompareAtPrice(
      rules.parseProduct(low).patch.compare_at_price,
      29000,
    ),
    null,
  );
});

test("주문 저장 SQL은 호출 배송비 대신 상품 배송비의 최댓값을 남긴다", () => {
  const migration = read(
    "supabase/migrations/20261130093400_shop_price_shipping.sql",
  );
  const preflight = read("supabase/tests/shop_price_shipping_preflight.sql");
  const rollback = read(
    "supabase/tests/shop_price_shipping_rollback_check.sql",
  );
  assert.equal(
    between(
      preflight,
      "-- BEGIN EXACT MIGRATION\n",
      "\n-- END EXACT MIGRATION",
    ),
    migration.trimEnd(),
  );
  assert.match(migration, /compare_at_price numeric/);
  assert.match(migration, /shipping_fee numeric not null default 0/);
  assert.match(migration, /is_limited boolean not null default false/);
  assert.match(
    migration,
    /public\.create_shop_order\(uuid,uuid,text,text,text,text,text,text,numeric,jsonb\)/,
  );
  assert.doesNotMatch(
    migration,
    /create or replace function public\.create_shop_order/,
  );
  assert.match(migration, /max\(p\.shipping_fee\)/);
  assert.match(migration, /v_shipping_fee/);
  assert.doesNotMatch(migration, /v_subtotal \+ p_shipping_fee/);
  assert.match(
    migration,
    /grant select on public\.orders, public\.order_items to service_role;/,
  );
  assert.match(
    migration,
    /revoke all on public\.products\s+from public, anon, authenticated, service_role;/,
  );
  assert.doesNotMatch(migration, /\b(?:stock|inventory)\b/i);
  assert.match(preflight, /example\.invalid/);
  assert.match(preflight, /a11ce000-0000-4000-8000-000000000001/);
  assert.match(preflight, /SHOP_PRICE_SHIPPING_PREFLIGHT_OK/);
  assert.doesNotMatch(preflight, /\bcommit\s*;/i);
  assert.doesNotMatch(preflight, /delete\s+from\s+storage\./i);
  assert.match(rollback, /baseline jsonb := null;/);
  assert.match(rollback, /SHOP_PRICE_SHIPPING_ROLLBACK_OK/);
  assert.doesNotMatch(rollback, /\bcommit\s*;/i);
  assert.doesNotMatch(rollback, /delete\s+from\s+storage\./i);

  const pages = read("components/products/pages.tsx");
  const shopPolicy = read("lib/shop-policy-config.ts");
  const editor = read("components/products/editor.tsx");
  assert.doesNotMatch(pages, /타로샵/);
  assert.match(pages, /천사샵/);
  assert.match(pages, /한정판매/);
  assert.match(pages, /배송비/);
  assert.match(editor, /name="is_limited"/);
  assert.match(editor, /한정판매/);
  assert.match(shopPolicy, /받은 날부터 7일/);
  assert.match(shopPolicy, /택배로 보내요/);
  assert.match(shopPolicy, /그중 가장 큰 금액/);
  assert.doesNotMatch(shopPolicy, /3,000|3000/);
  assert.match(
    read("components/products/policy-notice.tsx"),
    /\/refund-policy/,
  );
  assert.match(preflight, /is_limited boolean not null default false/);
  assert.match(preflight, /not is_limited/);
  assert.match(rollback, /products\.is_limited/);
  assert.match(
    read("lib/orders/actions.ts"),
    /p_shipping_fee: requiresShipping \? orderConfig\.shippingFee : 0/,
  );
  assert.doesNotMatch(
    read("components/orders/order-checkout.tsx"),
    /name=["'](?:price|subtotal|shippingFee|total)["']/,
  );
});
