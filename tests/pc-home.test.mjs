import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) =>
  readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const page = read("../app/(site)/page.tsx");
const banner = read("../components/home/banner.tsx");
const categories = read("../components/home/categories.tsx");
const storeBand = read("../components/home/store-band.tsx");
const recommend = read("../components/home/recommend.tsx");
const storeMenu = read("../components/home/store-menu.tsx");
const directory = read("../components/home/directory.tsx");
const notice = read("../components/home/notice-line.tsx");
const footer = read("../components/home/footer.tsx");
const skeleton = read("../components/home/skeleton.tsx");

function classOf(source, marker) {
  const at = source.indexOf(marker);
  assert.notEqual(at, -1, marker);
  const classAt = source.indexOf('className="', at);
  assert.notEqual(classAt, -1, marker);
  return source.slice(
    classAt + 'className="'.length,
    source.indexOf('"', classAt + 12),
  );
}

test("홈 넓은 화면은 content-box 1200과 섹션 간격을 desk로만 잡는다", () => {
  const wide = classOf(page, "data-pc-wide");
  for (const token of [
    "min-w-0",
    "px-4",
    "pt-4",
    "@3xl/app:px-6",
    "desk:mx-auto",
    "desk:box-content",
    "desk:max-w-[1200px]",
    "desk:px-10",
    "desk:pt-10",
    "desk:pb-16",
    "desk:gap-12",
  ]) {
    assert.equal(wide.includes(token), true, token);
  }
  assert.equal(wide.includes("desk:w-full"), false);
  assert.equal(page.includes("data-pc-wide"), true);
  assert.equal(page.includes("desk:grid-cols-12"), true);
  assert.equal(page.includes("desk:col-span-8"), true);
  assert.equal(page.includes("desk:col-span-4"), true);
  assert.equal(page.includes("desk:h-[360px]"), true);
  assert.equal(page.includes("desk:gap-6"), true);
  assert.equal(page.includes('className="mt-4 desk:mt-0"'), true);
  assert.equal(page.includes('className="mt-7 desk:mt-0"'), true);
  assert.equal(page.includes("desk:hidden"), true);
  const order = [
    "HomeBannerBlock",
    "HomeCategories",
    "HomeStoreBand",
    "HomeRecommendHeading",
    "HomeStoreMenu",
    "HomeDirectory",
    "HomeNoticeBlock",
    "HomeFooter",
  ];
  let cursor = -1;
  for (const name of order) {
    const next = page.indexOf(name, cursor + 1);
    assert.ok(next > cursor, name);
    cursor = next;
  }
});

test("배너·분야·매장 카드의 모바일 크기 클래스는 남고 desk 크기만 더한다", () => {
  assert.equal(banner.includes("min-h-[228px]"), true);
  assert.equal(banner.includes("w-40"), true);
  assert.equal(banner.includes("max-w-[calc(100%-160px)]"), true);
  assert.equal(banner.includes("desk:h-[360px]"), true);
  assert.equal(banner.includes("desk:w-[300px]"), true);
  assert.equal(banner.includes("desk:max-w-[calc(100%-300px)]"), true);
  assert.equal(banner.includes("desk:text-[32px] desk:leading-10"), true);
  assert.equal(banner.includes("desk:h-12 desk:min-h-12"), true);
  assert.equal(categories.includes("font-bold"), true);
  assert.equal(categories.includes("desk:font-bold"), true);
  assert.equal(banner.includes('aria-label="이전 선생님"'), true);
  assert.equal(banner.includes('aria-label="다음 선생님"'), true);
  assert.equal(banner.includes("hidden size-9"), true);
  assert.equal(categories.includes("grid-cols-4"), true);
  assert.equal(categories.includes("h-[76px]"), true);
  assert.equal(categories.includes("desk:h-[84px]"), true);
  assert.equal(categories.includes("gap-2"), true);
  assert.equal(categories.includes("desk:gap-3"), true);
  assert.equal(storeBand.includes("min-h-[100px]"), true);
  assert.equal(storeBand.includes("size-[76px]"), true);
  assert.equal(storeBand.includes("desk:h-[120px]"), true);
  assert.equal(storeBand.includes("desk:w-24"), true);
});

test("추천 선생님은 1024에서 4열, 1280 이상에서 5열이고 칩은 3개다", () => {
  assert.equal(recommend.includes("desk:grid-cols-4"), true);
  assert.equal(recommend.includes("desk:min-[1280px]:grid-cols-5"), true);
  assert.equal(recommend.includes("desk:gap-6"), true);
  assert.equal(recommend.includes("size-10"), true);
  assert.equal(recommend.includes('aria-label="이전"'), true);
  assert.equal(recommend.includes('aria-label="다음"'), true);
  assert.equal(recommend.includes("size-10"), true);
  assert.equal(recommend.includes("hidden gap-4"), true);
  assert.equal(recommend.includes("desk:text-[24px]"), true);
  assert.equal(recommend.includes("desk:leading-8"), true);
  assert.equal(recommend.includes('href="/consult"'), true);
  assert.equal(recommend.includes("전체 보기"), true);
  assert.equal(recommend.includes("w-[148px]"), true);
  assert.equal(recommend.includes("flex-[0_0_158px]"), true);
  assert.equal(recommend.includes("h-[168px]"), true);
  assert.equal(recommend.includes("desk:aspect-[3/4]"), true);
  assert.equal(
    recommend.includes("compactChips(displayChips(counselor), 3)"),
    true,
  );
  assert.equal(recommend.includes("desk:transform-none!"), true);
});

test("매장 메뉴·선생님 목록·공지·푸터·로딩 자리도 desk 열에 맞춘다", () => {
  assert.equal(storeMenu.includes("grid-cols-2"), true);
  assert.equal(storeMenu.includes("desk:grid-cols-3"), true);
  assert.equal(storeMenu.includes("gap-2.5"), true);
  assert.equal(storeMenu.includes("text-price"), true);
  assert.equal(directory.includes("flex-col"), true);
  assert.equal(directory.includes("gap-2.5"), true);
  assert.equal(directory.includes("desk:grid-cols-2"), true);
  assert.equal(directory.includes("size-[72px]"), true);
  assert.equal(directory.includes("desk:h-24"), true);
  assert.equal(directory.includes("desk:w-20"), true);
  assert.equal(directory.includes("desk:flex-nowrap"), true);
  assert.equal(directory.includes("desk:h-10"), true);
  assert.equal(directory.includes("상담 후기 보기"), true);
  assert.equal(directory.includes('href="/reviews"'), true);
  assert.equal(
    directory.includes("compactChips(displayChips(counselor), 4)"),
    true,
  );
  assert.equal(notice.includes("p-3.5"), true);
  assert.equal(notice.includes("desk:w-full"), true);
  assert.equal(footer.includes("desk:hidden"), true);
  assert.equal(footer.includes("1호점 · 2호점 · 3호점 · 5호점"), true);
  assert.equal(footer.includes("siteConfig.phone"), true);
  assert.equal(footer.includes("min-h-11"), true);
  assert.equal(skeleton.includes("min-h-[228px]"), true);
  assert.equal(skeleton.includes("desk:h-[360px]"), true);
  assert.equal(skeleton.includes("w-[148px]"), true);
  assert.equal(skeleton.includes("desk:grid-cols-4"), true);
  assert.equal(skeleton.includes("desk:min-[1280px]:grid-cols-5"), true);
  assert.equal(
    skeleton.includes('key === "5" ? "desk:max-[1279px]:hidden"'),
    true,
  );
  assert.equal(skeleton.includes("desk:grid-cols-2"), true);
  assert.equal(skeleton.includes("size-[72px]"), true);
});
