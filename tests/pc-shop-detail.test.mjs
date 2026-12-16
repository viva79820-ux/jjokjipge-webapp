import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("..", import.meta.url);
const read = (path) =>
  readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");

function sliceBetween(source, start, end) {
  const from = source.indexOf(start);
  assert.ok(from >= 0, start);
  const to = end ? source.indexOf(end, from) : source.length;
  assert.ok(to > from, end);
  return source.slice(from, to);
}

test("상품 상세만 desk에서 사진 5열과 정보 7열로 넓힌다", () => {
  const page = read("app/(site)/shop/[id]/page.tsx");
  const pages = read("components/products/pages.tsx");
  const skeleton = read("components/products/shop-skeleton.tsx");
  const detail = sliceBetween(
    pages,
    "export async function ProductDetailPage",
    "",
  );
  const list = sliceBetween(
    pages,
    "export async function ProductListPage",
    "export async function ProductDetailPage",
  );
  const detailSkeleton = sliceBetween(
    skeleton,
    "export function ShopDetailSkeleton",
    "export function ShopCartSkeleton",
  );
  const actions = detail.slice(detail.indexOf('className="desk:order-6"'));

  assert.match(page, /data-pc-wide/);
  assert.equal(page.includes("desk:w-full"), false);
  assert.match(page, /desk:-mx-6 desk:-my-6 desk:w-\[calc\(100%\+3rem\)\]/);
  assert.match(
    page,
    /desk:mx-auto desk:box-content desk:max-w-\[1200px\] desk:px-10 desk:pt-6 desk:pb-16/,
  );
  assert.match(detail, /desk:grid-cols-12/);
  assert.match(detail, /desk:gap-x-10 desk:gap-y-5/);
  assert.match(detail, /desk:sticky desk:top-24 desk:col-span-5/);
  assert.match(detail, /desk:col-span-7/);
  assert.match(detail, /desk:flex desk:min-w-0 desk:flex-col desk:gap-6/);
  assert.match(detail, /desk:text-\[32px\] desk:leading-10/);
  assert.match(detail, /desk:text-\[17px\] desk:leading-\[26px\]/);
  assert.match(detail, /desk:order-2/);
  assert.match(detail, /desk:order-3/);
  assert.match(detail, /desk:order-4/);
  assert.match(detail, /desk:order-5/);
  assert.match(detail, /한정판매/);
  assert.match(detail, /배송비/);
  assert.match(detail, /aria-label="현재 위치"/);
  assert.match(detail, /href="\/shop"/);
  assert.match(detail, /천사샵/);
  assert.match(detail, /desk:hidden">\s*상품 목록/);
  assert.match(detail, /<ProductCartActions/);
  assert.match(detail, /soldOut=\{row\.is_sold_out\}/);
  assert.match(detail, /<ShopPolicyNotice/);
  assert.equal(actions.includes("rounded-card"), false);
  assert.equal(detail.includes("구매하기"), false);
  assert.equal(detail.includes("결제하기"), false);
  assert.equal(list.includes("desk:col-span-5"), false);
  assert.equal(list.includes("desk:col-span-7"), false);
  assert.match(detailSkeleton, /desk:grid-cols-12/);
  assert.match(detailSkeleton, /desk:gap-x-10 desk:gap-y-5/);
  assert.match(
    detailSkeleton,
    /desk:sticky desk:top-24 desk:col-span-5 desk:self-start/,
  );
  assert.match(detailSkeleton, /desk:col-span-7/);
  assert.match(read("app/(site)/shop/page.tsx"), /data-pc-wide/);
  assert.equal(
    read("app/(site)/shop/page.tsx").includes("desk:col-span-5"),
    false,
  );
  assert.equal(
    read("components/products/cart-view.tsx").includes("desk:col-span-5"),
    false,
  );
});

test("천사샵 로딩 화면은 목록과 같은 넓은 본문을 쓴다", () => {
  const loading = read("app/(site)/shop/loading.tsx");
  const page = read("app/(site)/shop/page.tsx");
  const shell =
    "space-y-7 wrap-anywhere desk:mx-auto desk:box-content desk:max-w-[1200px] desk:space-y-6! desk:px-10 desk:pt-10 desk:pb-16";

  assert.match(loading, /data-pc-wide/);
  assert.equal(loading.includes("desk:w-full"), false);
  assert.match(loading, /desk:-mx-6 desk:-my-6 desk:w-\[calc\(100%\+3rem\)\]/);
  assert.ok(loading.includes(shell));
  assert.ok(page.includes(shell));
  assert.match(loading, /<ShopListHeading \/>/);
  assert.match(loading, /<ShopCategoryLinks category="" \/>/);
  assert.match(loading, /<ShopProductSkeleton \/>/);
  assert.equal(loading.includes("desk:col-span-5"), false);
});
