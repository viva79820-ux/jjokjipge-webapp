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
const supportLayout = read("app/(site)/support/layout.tsx");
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
  assert.match(lookup, /desk:text-\[17px\]/);
  assert.match(lookup, /contact\.href\.startsWith\("tel:"\)/);
  assert.match(lookup, /pc:hidden/);
  assert.match(lookup, /전화 연결/);
  assert.match(lookup, /PC에서는 휴대폰으로 위 번호에 전화해 주세요\./);
  assert.match(lookup, /mt-6 min-w-0 rounded-card/);
  assert.match(lookup, /예약 조회하기/);
});

test("가격표 줄은 묶음 순서대로 반으로 나뉘고, 선택이 없으면 desk는 목록 첫 매장이다", async () => {
  const { defaultDeskStore, splitStorePriceColumns } =
    await import("../components/store/present.ts");
  const { storePriceConfig, store5PriceConfig } =
    await import("../lib/store-price-config.ts");
  const board = read("components/store/store-board.tsx");
  const card = read("components/store/store-card.tsx");
  const prices = read("components/store/price-table.tsx");
  assert.match(board, /defaultDeskStore/);
  assert.match(board, /hidden desk:block/);
  assert.match(board, /desk:hidden/);
  assert.match(card, /deskPreview/);
  assert.match(card, /desk:hidden/);
  assert.match(prices, /desk:hidden/);
  assert.match(prices, /hidden desk:grid/);
  assert.equal(prices.includes("쪽집게천사"), false);

  const stores = [{ id: "second" }, { id: "first" }];
  assert.equal(defaultDeskStore(stores, [], "").id, "second");
  assert.equal(defaultDeskStore(stores, [], "#store-prices").id, "second");
  assert.equal(defaultDeskStore(stores, ["first"], ""), null);
  assert.equal(defaultDeskStore(stores, [], "#store-first"), null);
  assert.equal(defaultDeskStore(stores, ["missing"], ""), null);
  assert.equal(defaultDeskStore([], [], ""), null);

  const diff = (columns) => Math.abs(columns[0].length - columns[1].length);
  const orphan = (column) =>
    column.length > 0 && column[column.length - 1].type === "heading";
  const keys = (columns) =>
    columns
      .flat()
      .filter((line) => line.type === "item")
      .map((line) => line.item.key ?? line.item);
  const check = (columns) => {
    assert.ok(diff(columns) <= 1, JSON.stringify(columns.map((c) => c.length)));
    assert.equal(orphan(columns[0]), false);
    assert.equal(orphan(columns[1]), false);
  };
  const rows = (count, prefix) =>
    Array.from({ length: count }, (_, index) => ({
      key: `${prefix}${index}`,
    }));

  const current = splitStorePriceColumns([
    { title: "사주·작명", items: rows(13, "s") },
    { title: "타로", items: rows(6, "t") },
  ]);
  check(current);
  assert.equal(current[1][0].title, "사주·작명(이어서)");
  assert.deepEqual(
    keys(current),
    [...rows(13, "s"), ...rows(6, "t")].map((item) => item.key),
  );

  const odd = splitStorePriceColumns([
    { title: "사주·작명", items: rows(4, "s") },
    { title: "타로", items: rows(3, "t") },
  ]);
  check(odd);
  assert.deepEqual(
    keys(odd),
    [...rows(4, "s"), ...rows(3, "t")].map((item) => item.key),
  );

  const even = splitStorePriceColumns([
    { title: "사주·작명", items: rows(4, "s") },
    { title: "타로", items: rows(4, "t") },
  ]);
  check(even);
  assert.equal(
    even[0].some((line) => line.type === "heading" && line.title === "타로"),
    false,
  );
  assert.equal(even[1][0].title, "타로");

  const single = splitStorePriceColumns([
    { title: "사주·작명", items: rows(5, "s") },
  ]);
  check(single);
  assert.equal(single[1][0].title, "사주·작명(이어서)");
  assert.deepEqual(
    keys(single),
    rows(5, "s").map((item) => item.key),
  );

  const fromBoard = (config) =>
    splitStorePriceColumns(
      [
        { id: "saju", title: "사주·작명" },
        { id: "tarot", title: "타로" },
      ].flatMap((group) => {
        const items = config.items.filter((item) => item.group === group.id);
        return items.length ? [{ title: group.title, items }] : [];
      }),
    );
  check(fromBoard(storePriceConfig));
  check(fromBoard(store5PriceConfig));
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
  assert.match(faq, /desk:h-10 desk:min-h-10/);
  assert.match(
    supportLayout,
    /desk:text-\[32px\] desk:leading-10 desk:font-extrabold desk:text-foreground/,
  );
  assert.match(supportLayout, /text-2xl font-bold text-brand/);
  assert.match(
    nav,
    /desk:text-\[32px\] desk:leading-10 desk:font-extrabold desk:text-foreground/,
  );
});
