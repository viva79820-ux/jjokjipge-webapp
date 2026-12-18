import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("..", import.meta.url);
const read = (path) =>
  readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");

const classPage = read("app/(site)/class/page.tsx");
const shopPage = read("app/(site)/shop/page.tsx");
const cartPage = read("app/(site)/shop/cart/page.tsx");
const tabs = read("components/classes/class-tabs.tsx");
const card = read("components/classes/public-card.tsx");
const poster = read("components/classes/poster.tsx");
const classPages = read("components/classes/pages.tsx");
const listSkeleton = read("components/classes/list-skeleton.tsx");
const detailBody = read("components/classes/detail-body.tsx");
const detailFrame = read("components/classes/detail-frame.tsx");
const detailShell = read("components/classes/detail-shell.tsx");
const inquiry = read("components/classes/inquiry-bar.tsx");
const detailHeader = read("components/classes/detail-header.tsx");
const shopPages = read("components/products/pages.tsx");
const cartLink = read("components/products/cart-link.tsx");
const cartView = read("components/products/cart-view.tsx");
const policy = read("components/products/policy-notice.tsx");
const photo = read("components/products/photo.tsx");
const shopSkeleton = read("components/products/shop-skeleton.tsx");

const shellClasses = [
  "desk:mx-auto",
  "desk:box-content",
  "desk:max-w-[1200px]",
  "desk:px-10",
];

function sliceBetween(source, start, end) {
  const from = source.indexOf(start);
  assert.ok(from >= 0, start);
  const to = end ? source.indexOf(end, from) : source.length;
  assert.ok(to > from, end);
  return source.slice(from, to);
}

test("클래스·천사샵·장바구니 최상위에 넓은 화면 표시와 content-box 폭을 둔다", () => {
  for (const source of [classPage, shopPage, cartPage, detailFrame]) {
    assert.match(source, /data-pc-wide/);
    assert.equal(source.includes("desk:w-full"), false);
  }
  for (const source of [classPage, shopPage, detailShell, cartView]) {
    for (const name of shellClasses) assert.ok(source.includes(name), name);
  }
  assert.match(
    classPage,
    /desk:-mx-6 desk:-my-6 desk:w-\[calc\(100%\+3rem\)\]/,
  );
  assert.match(shopPage, /desk:-mx-6 desk:-my-6 desk:w-\[calc\(100%\+3rem\)\]/);
  assert.match(cartPage, /desk:-mx-6 desk:-my-6 desk:w-\[calc\(100%\+3rem\)\]/);
  assert.match(
    detailFrame,
    /desk:-mx-6 desk:-my-6 desk:w-\[calc\(100%\+3rem\)\]/,
  );
  assert.match(shopSkeleton, /data-pc-wide/);
  assert.match(detailHeader, /desk:hidden/);
});

test("클래스 목록은 제목 오른쪽 전환, 2열 카드, 포스터 320px이다", () => {
  assert.match(classPage, /desk:grid-cols-\[minmax\(0,1fr\)_auto\]/);
  assert.match(classPage, /desk:pt-10 desk:pb-16/);
  assert.match(listSkeleton, /desk:text-\[32px\] desk:leading-10/);
  assert.match(tabs, /desk:contents desk:space-y-0!/);
  assert.match(tabs, /수강 과정/);
  assert.match(tabs, /영상 강의/);
  assert.match(
    tabs,
    /desk:col-start-2 desk:row-start-1 desk:w-max[\s\S]*desk:rounded-full desk:border desk:border-border desk:bg-surface desk:p-1/,
  );
  assert.match(tabs, /desk:col-start-1 desk:row-start-2/);
  assert.match(classPages, /과정 \{result\.count\}개/);
  assert.match(classPages, /영상 강의 \{rows\.length\}개/);
  assert.match(classPages, /desk:col-start-2 desk:row-start-2/);
  assert.match(classPages, /desk:justify-self-end/);
  assert.match(
    classPages,
    /space-y-3 desk:col-span-2 desk:grid desk:min-w-0 desk:grid-cols-2 desk:gap-6 desk:space-y-0!/,
  );
  assert.match(
    poster,
    /h-\[210px\] overflow-hidden bg-brand-soft desk:h-\[320px\]/,
  );
  assert.match(poster, /object-cover object-top/);
  assert.match(poster, /object-contain/);
  assert.match(poster, /height: "auto"/);
  assert.match(card, /desk:text-\[22px\] desk:leading-\[30px\]/);
  assert.match(card, /자세히 보기/);
  assert.equal(classPage.includes("29,000"), false);
});

test("클래스 상세는 포스터와 정보를 나누고 desk 문의에는 전화 버튼이 없다", () => {
  assert.match(detailShell, /desk:pt-6 desk:pb-16/);
  assert.match(detailShell, /desk:mx-auto! desk:mt-0!/);
  assert.match(detailBody, /desk:grid-cols-12/);
  assert.match(detailBody, /desk:gap-10/);
  assert.match(detailBody, /desk:sticky desk:top-24 desk:col-span-5/);
  assert.match(detailBody, /desk:col-span-7/);
  assert.match(detailBody, /fit="contain"/);
  assert.match(detailBody, /aria-label="현재 위치"/);
  assert.match(detailBody, /href="\/class"/);
  assert.match(detailBody, />\s*클래스\s*</);
  assert.match(detailBody, /desk:grid-cols-4/);
  assert.match(detailBody, /desk:text-\[22px\] desk:leading-\[30px\]/);
  assert.equal(detailBody.includes("desk:text-[24px]"), false);
  const desk = sliceBetween(
    inquiry,
    "export function ClassInquiryDesk",
    "export function ClassInquiryBar",
  );
  assert.match(desk, /data-class-inquiry-desk/);
  assert.match(desk, /classInquiryLabel/);
  assert.match(desk, /classInquiryPhoneDisplay/);
  assert.match(desk, /PC에서는 휴대폰으로 위 번호에 전화해 주세요\./);
  assert.equal(desk.includes("classInquiryPhoneHref"), false);
  assert.equal(desk.includes("tel:"), false);
  assert.equal(desk.includes("0000-0000-0000"), false);
  const bar = inquiry.slice(inquiry.indexOf("export function ClassInquiryBar"));
  assert.match(bar, /data-class-inquiry/);
  assert.match(bar, /desk:hidden/);
  assert.match(bar, /classInquiryPhoneHref/);
  assert.match(detailFrame, /getClientRects\(\)/);
  assert.match(detailBody, /<ClassInquiryDesk \/>/);
  const flow = detailBody.indexOf('className="space-y-7 desk:space-y-6"');
  const deskNote = detailBody.indexOf("<ClassInquiryDesk />");
  assert.ok(flow >= 0 && deskNote > flow);
  assert.ok(detailBody.indexOf("</div>", flow) < deskNote);
});

test("천사샵 목록은 3열 다음 4열이고 장바구니는 제목 오른쪽 버튼이다", () => {
  const list = sliceBetween(
    shopPages,
    "export async function ProductListPage",
    "export async function ProductDetailPage",
  );
  assert.match(shopPages, /export function ShopListHeading/);
  assert.match(shopPages, /<ShopCartLink wide \/>/);
  assert.match(shopPage, /<ShopListHeading \/>/);
  assert.match(list, /admin\s*\?\s*"grid gap-3"/);
  assert.match(
    list,
    /grid grid-cols-2 gap-3 desk:grid-cols-3 desk:gap-6 desk:min-\[1280px\]:grid-cols-4/,
  );
  assert.match(
    shopSkeleton,
    /desk:grid-cols-3 desk:gap-6 desk:min-\[1280px\]:grid-cols-4/,
  );
  assert.match(cartLink, /wide = false/);
  assert.match(cartLink, /hidden desk:inline">장바구니</);
  assert.match(cartLink, /desk:h-\[22px\] desk:min-w-\[22px\]/);
  assert.match(photo, /desk:aspect-square desk:h-auto/);
  assert.match(policy, /desk:grid desk:grid-cols-2/);
  assert.match(policy, /shopShippingLines/);
  assert.match(policy, /shopPolicyNotice/);
  assert.equal(shopPages.includes("29,000"), false);
  assert.equal(list.includes("ProductCartActions"), false);
});

test("장바구니는 8열 목록과 sticky 합계 카드로 나누고 주문서는 그대로다", () => {
  assert.match(cartView, /desk:pt-6 desk:pb-16/);
  assert.match(cartView, /aria-label="현재 위치"/);
  assert.match(cartView, /href="\/shop"/);
  assert.match(cartView, /천사샵/);
  assert.match(cartView, /desk:hidden">\s*상품 목록/);
  assert.match(cartView, /desk:grid-cols-12/);
  assert.match(cartView, /desk:col-span-8/);
  assert.match(cartView, /data-pc-cart-summary/);
  assert.match(cartView, /className="contents desk:sticky desk:top-24/);
  assert.match(cartView, /desk:row-start-1 desk:\[grid-column:9_\/_span_4\]/);
  assert.match(cartView, /상품 금액/);
  assert.match(cartView, /총 결제 금액/);
  assert.match(cartView, /shopCartDispatchNotice/);
  assert.match(cartView, /href="\/shop\/order"/);
  assert.match(cartView, /주문서 작성/);
  assert.match(cartView, /mt-7 desk:mt-2!/);
  assert.equal(cartView.includes("결제하기"), false);
  assert.equal(cartPage.includes("requireAdmin"), false);
});
