import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);

function read(path) {
  return readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");
}

test("천사샵 목록은 제목을 바로 그리고 상품 조회는 Suspense 안에 둔다", () => {
  const page = read("app/(site)/shop/page.tsx");
  const loading = read("app/(site)/shop/loading.tsx");
  const pages = read("components/products/pages.tsx");
  const skeleton = read("components/products/shop-skeleton.tsx");
  const list = pages.slice(
    pages.indexOf("export async function ProductListPage"),
    pages.indexOf("export async function ProductDetailPage"),
  );

  assert.equal(page.includes("export const instant"), false);
  assert.ok(page.indexOf("<ShopListHeading") < page.indexOf("<Suspense"));
  assert.ok(
    page.indexOf("<ShopCategoryFromQuery") <
      page.indexOf("<ShopProductSkeleton"),
  );
  assert.match(page, /<ShopProductSkeleton \/>/);
  assert.match(loading, /<ShopListHeading \/>/);
  assert.match(loading, /<ShopCategoryLinks category="" \/>/);
  assert.match(loading, /<ShopProductSkeleton \/>/);
  assert.match(list, /await connection\(\)/);
  assert.match(list, /requireAdmin\(\)/);
  assert.match(list, /await searchParams/);
  assert.match(list, /publicProductList\(/);
  assert.match(list, /adminProductList\(/);
  assert.equal(list.includes("ShopListHeading"), false);
  assert.equal(list.includes("ShopCategoryLinks"), false);
  assert.match(skeleton, /data-shop-list-skeleton/);
  assert.equal((skeleton.match(/bg-surface-muted/g) || []).length >= 4, true);
  assert.match(skeleton, /\["1", "2", "3", "4"\]/);
  assert.doesNotMatch(skeleton, /formatWon|품절|재고|원/);
});

test("상품 상세 뼈대는 사진 자리와 제목 줄만 두고 메타데이터 조회는 남긴다", () => {
  const page = read("app/(site)/shop/[id]/page.tsx");
  const skeleton = read("components/products/shop-skeleton.tsx");
  const detail = skeleton.slice(
    skeleton.indexOf("export function ShopDetailSkeleton"),
    skeleton.indexOf("export function ShopCartSkeleton"),
  );

  assert.equal(page.includes("export const instant"), false);
  assert.match(page, /<ShopDetailSkeleton \/>/);
  assert.match(page, /await connection\(\)/);
  assert.match(page, /publicProductDetail\(/);
  assert.match(page, /generateMetadata/);
  assert.match(detail, /aspect-square/);
  assert.match(detail, /data-shop-detail-skeleton/);
  assert.equal(
    (detail.match(/rounded-full bg-surface-muted/g) || []).length,
    2,
  );
  assert.doesNotMatch(detail, /formatWon|품절|재고|\d+원/);
});

test("장바구니와 주문서는 서버 대기 없이 제목을 먼저 그린다", () => {
  const cartPage = read("app/(site)/shop/cart/page.tsx");
  const cartLoading = read("app/(site)/shop/cart/loading.tsx");
  const orderPage = read("app/(site)/shop/order/page.tsx");
  const checkout = read("components/orders/order-checkout.tsx");
  const skeleton = read("components/products/shop-skeleton.tsx");
  const cartSkeleton = skeleton.slice(
    skeleton.indexOf("export function ShopCartSkeleton"),
  );

  assert.equal(cartPage.includes("export const instant"), false);
  assert.equal(orderPage.includes("export const instant"), false);
  assert.match(cartLoading, /ShopCartSkeleton/);
  assert.match(cartSkeleton, /장바구니/);
  assert.match(cartSkeleton, /data-shop-cart-skeleton/);
  assert.doesNotMatch(cartSkeleton, /formatWon|품절|재고|\d+원/);
  assert.match(
    checkout,
    /stored\.state === "pending"[\s\S]*?<h1[^>]*>주문서<\/h1>/,
  );
  assert.match(
    checkout,
    /!catalog && !lookupFailed[\s\S]*?<h1[^>]*>주문서<\/h1>/,
  );
});
