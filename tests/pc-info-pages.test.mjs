import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("..", import.meta.url);
const read = (path) =>
  readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");

const shellClasses = [
  "desk:mx-auto",
  "desk:box-content",
  "desk:max-w-[1200px]",
  "desk:px-10",
];
const stores = read("components/store/list-skeleton.tsx");
const board = read("components/store/store-board.tsx");
const card = read("components/store/store-card.tsx");
const prices = read("components/store/price-table.tsx");
const contentsPage = read("app/(site)/contents/page.tsx");
const contents = read("components/contents/pages.tsx");
const lookupPage = read("app/(site)/booking/lookup/page.tsx");
const lookup = read("components/booking-lookup/reservation-lookup.tsx");
const support = read("app/(site)/support/page.tsx");
const inquiry = read("app/(site)/support/inquiry/page.tsx");
const inquiryLookup = read("app/(site)/support/lookup/page.tsx");
const nav = read("components/support/support-nav.tsx");
const faq = read("components/support/faq-list.tsx");

test("매장·콘텐츠·예약 조회 최상위에 넓은 화면 표시와 content-box 폭을 둔다", () => {
  for (const source of [stores, contentsPage, lookupPage]) {
    assert.match(source, /data-pc-wide/);
    for (const name of shellClasses) assert.ok(source.includes(name), name);
  }
  assert.match(stores, /px-4 pt-6 @3xl\/app:px-6/);
  assert.match(contentsPage, /space-y-7/);
  assert.match(lookupPage, /px-4 pt-6 @3xl\/app:px-6 @3xl\/app:pt-8/);
  assert.equal(stores.includes("desk:w-full"), false);
});

test("매장 목록은 5열, 사진·가격은 7열, 가격표는 2열이고 전화 연결은 마우스에서 숨긴다", () => {
  assert.match(board, /desk:col-span-5/);
  assert.match(board, /desk:col-span-7/);
  assert.match(board, /desk:grid-cols-1!/);
  assert.match(board, /grid-cols-1 gap-4 @3xl\/app:grid-cols-2/);
  assert.match(board, /desk:top-24/);
  assert.match(prices, /desk:grid-cols-2/);
  assert.match(prices, /사주·작명/);
  assert.match(prices, /타로/);
  assert.match(card, /href=\{storeTelHref\(store\.phone\)\}/);
  assert.match(card, /pc:hidden/);
  assert.match(card, /전화 연결/);
  assert.match(card, /PC에서는 휴대폰으로 위 번호에 전화해 주세요\./);
  assert.match(card, /이 매장 보기/);
  assert.match(card, /data-store-select=\{store\.id\}/);
});

test("콘텐츠 채널은 제목 오른쪽, 목록은 desk에서 2열이다", () => {
  const intro = contentsPage.indexOf("<ContentPageIntro />");
  const channels = contentsPage.indexOf("<ContentOfficialChannels />");
  const list = contentsPage.indexOf("<ContentListPage");
  assert.ok(intro > 0 && channels > intro && list > channels);
  assert.match(contentsPage, /desk:justify-between/);
  assert.match(contents, /aria-label="공식 채널"/);
  assert.match(contents, /desk:grid-cols-2/);
  assert.match(contents, /grid-cols-1 gap-2\.5 @3xl\/app:grid-cols-2/);
  assert.match(contents, /총 \{result\.count\}건/);
});

test("예약 조회는 입력 7열과 안내 5열이고 매장 문의 전화 연결은 마우스에서 숨긴다", () => {
  assert.match(lookup, /desk:col-span-7/);
  assert.match(lookup, /desk:col-span-5/);
  assert.match(lookup, /예약 상태 안내/);
  assert.match(lookup, /예약번호를 잊으셨나요\?/);
  assert.match(lookup, /contact\.href\.startsWith\("tel:"\)/);
  assert.match(lookup, /pc:hidden/);
  assert.match(lookup, /전화 연결/);
  assert.match(lookup, /PC에서는 휴대폰으로 위 번호에 전화해 주세요\./);
  assert.match(lookup, /mt-6 min-w-0 rounded-card/);
  assert.match(lookup, /예약 조회하기/);
});

test("고객센터 탭은 desk에서 왼쪽 메뉴가 되고 질문은 펼치는 목록이다", () => {
  for (const source of [support, inquiry, inquiryLookup]) {
    assert.match(source, /data-pc-wide/);
  }
  assert.match(nav, /aria-label="고객센터 메뉴"/);
  assert.match(nav, /desk:flex-col/);
  assert.match(nav, /href: "\/support"/);
  assert.match(nav, /href: "\/support\/inquiry"/);
  assert.match(nav, /href: "\/support\/lookup"/);
  assert.match(nav, /href="\/notices"/);
  assert.match(nav, /공지사항/);
  assert.match(nav, /grid-cols-3/);
  assert.match(nav, /max-width: 1200px/);
  assert.match(faq, /<details/);
  assert.match(faq, /<summary/);
  assert.match(faq, /찾으시는 답변이 없으신가요\?/);
  assert.match(faq, /1:1 문의 작성/);
});
