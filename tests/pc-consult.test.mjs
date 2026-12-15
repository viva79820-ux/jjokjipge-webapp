import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("..", import.meta.url);
const read = (path) =>
  readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");

const listPage = read("app/(site)/consult/page.tsx");
const detailPage = read("app/(site)/consult/[id]/page.tsx");
const steps = read("components/counselor/consult-steps.tsx");
const filter = read("components/counselor/consult-field-filter.tsx");
const card = read("components/counselor/consult-list-card.tsx");
const frame = read("components/counselor/counselor-detail-frame.tsx");
const header = read("components/counselor/detail-header.tsx");
const menu = read("components/counselor/counselor-menu.tsx");
const call = read("components/counselor/direct-call.tsx");
const shellClasses = [
  "desk:mx-auto",
  "desk:box-content",
  "desk:max-w-[1200px]",
  "desk:px-10",
];

test("목록과 상세 최상위에 넓은 화면 표시와 content-box 폭을 둔다", () => {
  for (const source of [listPage, frame]) {
    assert.match(source, /data-pc-wide/);
    for (const name of shellClasses) assert.ok(source.includes(name), name);
  }
  assert.match(header, /data-pc-wide/);
  assert.equal(listPage.includes("desk:w-full"), false);
  assert.equal(frame.includes("desk:w-full"), false);
  assert.equal(listPage.includes("승인 번호는 아직 없어요"), false);
  assert.equal(detailPage.includes("승인 번호는 아직 없어요"), false);
});

test("목록은 desk에서 제목, 3열 단계, 분야 줄, 2열 카드로 두고 모바일 클래스는 남긴다", () => {
  assert.match(listPage, /gap-4 px-4 pt-6 @3xl\/app:px-6/);
  assert.match(listPage, /text-display font-extrabold/);
  assert.match(listPage, /desk:text-\[32px\] desk:leading-10/);
  assert.match(listPage, /text-body text-muted/);
  assert.match(steps, /gap-3 rounded-card border border-border bg-surface p-4/);
  assert.match(steps, /flex list-none flex-col gap-2\.5 p-0/);
  assert.match(steps, /size-6\.5/);
  assert.match(steps, /desk:grid desk:grid-cols-3/);
  assert.match(filter, /min-h-11/);
  assert.match(filter, /@3xl\/app:grid-cols-2/);
  assert.match(filter, /desk:grid-cols-2/);
  assert.match(filter, /선생님 \{filtered\.length\}명/);
  assert.match(card, /size-28 rounded-xl/);
  assert.match(card, /p-3\.5/);
  assert.match(card, /sizes="\(min-resolution: 3dppx\) 85px, 112px"/);
  assert.match(card, /desk:h-40 desk:w-32/);
  assert.match(card, /desk:line-clamp-3/);
  assert.match(card, /compactChips\(displayChips\(counselor\), 4\)/);
  assert.match(card, /전화상담 예약/);
});

test("상세는 8열과 4열 sticky 카드로 나누고 하단 막대는 desk에서 흐름 안으로 들인다", () => {
  const intro = detailPage.indexOf(">소개</h2>");
  const career = detailPage.indexOf(">경력</h2>");
  const menuAt = detailPage.indexOf("<CounselorMenu");
  assert.ok(intro > 0 && career > intro && menuAt > career);
  assert.match(
    detailPage,
    /<ul className="flex list-none flex-col gap-2\.5 p-0">/,
  );
  assert.match(detailPage, /aspect-\[20\/19\] w-full/);
  assert.match(detailPage, /object-cover object-\[center_12%\]/);
  assert.match(detailPage, /desk:h-\[340px\]! desk:w-\[280px\]!/);
  assert.match(detailPage, /desk:col-span-8/);
  assert.match(detailPage, /data-pc-booking-card/);
  assert.match(detailPage, /desk:top-24/);
  assert.match(detailPage, /desk:\[grid-column:9_\/_span_4\]/);
  assert.match(detailPage, /desk:\[grid-row:1_\/_5\]/);
  assert.match(detailPage, /aria-label="현재 위치"/);
  assert.match(detailPage, /전화상담/);
  assert.equal(detailPage.includes("compactChips"), false);
  assert.match(header, /sticky top-0 z-30 flex h-14/);
  assert.match(header, /desk:hidden/);
  assert.match(header, /선생님 소개/);
  assert.match(menu, /appFixedBarClass/);
  assert.match(menu, /data-booking-bar/);
  assert.match(menu, /desk:static!/);
  assert.match(menu, /data-pc-menu-card/);
  assert.match(menu, /전화상담 예약하기/);
  assert.equal(menu.match(/useState\(/g).length, 1);
  assert.equal(menu.match(/data-booking-bar/g).length, 1);
  assert.match(frame, /bar && getComputedStyle\(bar\)\.position === "fixed"/);
});

test("전화하기 창은 기존 PC 안내를 유지하고 desk에서만 폭 400px이다", () => {
  assert.match(call, /pc:hidden/);
  assert.match(call, /hidden text-label text-muted pc:block/);
  assert.match(call, /PC에서는 휴대폰으로 위 번호에 전화해 주세요\./);
  assert.match(call, /desk:\[&_dialog\]:w-\[400px\]!/);
  assert.match(call, /desk:\[&_dialog\]:max-w-\[400px\]!/);
  assert.match(call, /전화하기/);
  assert.match(call, /desk:w-auto desk:shrink-0/);
  assert.match(call, /desk:h-8 desk:min-h-8 desk:w-auto/);
  assert.match(call, /desk:basis-full/);
  assert.match(detailPage, /contents desk:flex desk:w-full desk:flex-wrap/);
  assert.match(detailPage, /CounselorDirectCall/);
  assert.match(detailPage, /counselorId=\{counselor\.id\}/);
  assert.match(detailPage, /name=\{counselor\.name\}/);
});
