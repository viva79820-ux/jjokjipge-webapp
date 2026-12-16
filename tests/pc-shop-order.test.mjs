import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function read(file) {
  return readFileSync(new URL(file, import.meta.url), "utf8").replace(
    /\r\n/g,
    "\n",
  );
}

const page = read("../app/(site)/shop/order/page.tsx");
const checkout = read("../components/orders/order-checkout.tsx");
const complete = read("../components/orders/order-complete.tsx");

function sliceBetween(source, start, end) {
  const from = source.indexOf(start);
  assert.ok(from >= 0, start);
  const to = end ? source.indexOf(end, from) : source.length;
  assert.ok(to > from, end);
  return source.slice(from, to);
}

test("주문서는 장바구니와 같은 넓은 본문 폭을 쓴다", () => {
  assert.match(page, /data-pc-wide/);
  assert.match(page, /desk:-mx-6 desk:-my-6 desk:w-\[calc\(100%\+3rem\)\]/);
  assert.match(
    page,
    /desk:mx-auto desk:box-content desk:max-w-\[1200px\] desk:px-10 desk:pt-6 desk:pb-16/,
  );
  assert.match(page, /<OrderCheckout \/>/);
  assert.equal(page.includes("requireAdmin"), false);
  assert.equal(page.includes("shop-skeleton"), false);
});

test("desk에서는 입력 8열과 주문 요약 4열이고 주문 버튼은 폼에 남는다", () => {
  const form = sliceBetween(checkout, "<form", "</form>");
  const summary = sliceBetween(
    checkout,
    "function OrderSummary",
    "export function OrderCheckout",
  );
  assert.match(checkout, /desk:grid desk:grid-cols-12/);
  assert.match(checkout, /desk:col-span-8/);
  assert.match(checkout, /desk:col-start-1 desk:row-start-1/);
  assert.match(summary, /data-pc-order-summary/);
  assert.match(summary, /desk:sticky desk:top-\[96px\]/);
  assert.match(summary, /desk:row-start-1/);
  assert.match(summary, /desk:\[grid-column:9_\/_span_4\]/);
  assert.match(summary, /주문 상품/);
  assert.match(summary, /상품 금액/);
  assert.match(summary, /배송비/);
  assert.match(summary, /총 입금액/);
  assert.match(summary, /desk:text-\[24px\] desk:leading-8/);
  assert.equal(summary.includes("무통장입금으로 주문하기"), false);
  assert.equal(summary.includes('type="submit"'), false);
  assert.match(form, /type="submit"/);
  assert.match(form, /무통장입금으로 주문하기/);
  assert.match(form, /desk:h-13 desk:text-base/);
  assert.match(form, /주문자 정보/);
  assert.match(form, /배송지/);
  assert.match(form, /결제 방법/);
  assert.match(form, /개인정보 수집·이용에 동의합니다/);
  assert.match(checkout, /desk:h-13 desk:min-h-13 desk:px-3\.5 desk:text-base/);
  assert.match(checkout, /desk:text-\[32px\] desk:leading-10/);
  assert.match(checkout, /desk:text-\[24px\] desk:leading-8/);
  assert.match(checkout, /desk:grid-cols-3/);
  assert.match(
    checkout,
    /desk:flex desk:min-w-0 desk:flex-col desk:gap-1\.5 desk:space-y-0!/,
  );
  assert.match(checkout, /aria-label="현재 위치"/);
  assert.match(checkout, /천사샵/);
  assert.equal(checkout.split("createOrder(").length - 1, 1);
  assert.match(checkout, /장바구니가 비어 있어요/);
});

test("주문 완료는 요약 열 없이 같은 넓은 본문 안의 한 줄이다", () => {
  assert.equal(complete.includes("desk:grid-cols-12"), false);
  assert.equal(complete.includes("data-pc-order-summary"), false);
  assert.match(complete, /desk:text-\[32px\] desk:leading-10/);
  assert.match(complete, /주문이 접수되었어요/);
  assert.match(complete, /desk:p-6!/);
  assert.match(complete, /입금 안내/);
  assert.match(complete, /account=\{order\.bank\}/);
  assert.match(complete, /aria-label="주문 완료"/);
});

test("모바일 주문서 클래스와 검증 연결은 그대로다", () => {
  assert.match(checkout, /min-h-11 w-full min-w-0 rounded-input/);
  assert.match(checkout, /space-y-7 wrap-anywhere/);
  assert.match(
    checkout,
    /space-y-2 desk:flex desk:min-w-0 desk:flex-col desk:gap-1\.5/,
  );
  assert.match(
    checkout,
    /rounded-card border border-border bg-surface p-3 @3xl\/app:p-4/,
  );
  assert.match(checkout, /const consult = await parseOrderConsult\(formData\)/);
  assert.match(checkout, /name="items"/);
  assert.match(checkout, /name="shippingMode"/);
  assert.doesNotMatch(
    checkout,
    /name=["'](?:price|subtotal|shippingFee|total)["']/,
  );
  assert.match(
    checkout,
    /stored\.state === "pending"[\s\S]*?<h1[^>]*>주문서<\/h1>/,
  );
  assert.match(
    checkout,
    /!catalog && !lookupFailed[\s\S]*?<h1[^>]*>주문서<\/h1>/,
  );
});
