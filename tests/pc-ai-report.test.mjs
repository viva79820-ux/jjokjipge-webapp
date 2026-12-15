import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) =>
  readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const screen = read("../components/ai-saju/report/report-screen.tsx");
const section = read("../components/ai-saju/report/section-block.tsx");
const evidence = read("../components/ai-saju/report/chapter-evidence.tsx");
const prose = read("../components/ai-saju/report/chapter-prose.tsx");
const highlight = read("../components/ai-saju/report/highlight-text.tsx");
const months = read("../components/ai-saju/report/month-grid.tsx");
const quarters = read("../components/ai-saju/report/quarter-list.tsx");
const header = read("../components/ai-saju/report/report-header.tsx");
const page = read("../app/(site)/ai-saju/report/[orderId]/page.tsx");
const access = read("../components/ai-saju/report/report-access-message.tsx");
const status = read("../components/ai-saju/report/report-status.tsx");

test("ready 결과지만 넓은 화면이고 상태 화면은 560에 남긴다", () => {
  assert.equal(screen.includes('data-ai-saju-report="ready"'), true);
  assert.equal(screen.includes("data-pc-wide"), true);
  for (const token of [
    "min-w-0",
    "desk:mx-auto",
    "desk:box-content",
    "desk:max-w-[1200px]",
    "desk:px-10",
    "desk:pt-10",
    "desk:pb-16",
  ]) {
    assert.equal(screen.includes(token), true, token);
  }
  assert.equal(screen.includes("desk:w-full"), false);
  assert.equal(page.includes("data-pc-wide"), false);
  assert.equal(access.includes("data-pc-wide"), false);
  assert.equal(status.includes("data-pc-wide"), false);
});

test("왼쪽 목차는 desk에서 240px로 헤더 아래 24px에 붙는다", () => {
  assert.match(screen, /aria-label="결과지 목차"/);
  assert.match(
    screen,
    /hidden w-60 shrink-0 desk:sticky desk:top-24 desk:z-20 desk:flex/,
  );
  assert.equal(screen.includes('href: "#report-overview"'), true);
  assert.equal(screen.includes('href: "#report-summary"'), true);
  assert.equal(screen.includes('href: "#report-closing"'), true);
  assert.equal(screen.includes("href: `#s${index + 1}`"), true);
  assert.equal(screen.includes("href={`#s${index + 1}`}"), true);
  assert.match(screen, /href="\/ai-saju\/me"/);
  assert.match(screen, /결과지/);
  assert.match(
    screen,
    /aria-labelledby="report-contents"\s+className="desk:hidden"/,
  );
  assert.match(screen, /grid grid-cols-3 gap-2/);
  assert.match(screen, /desk:max-w-\[720px\]/);
  assert.match(screen, /desk:items-start desk:gap-12/);
  assert.match(screen, /id="report-overview"/);
  assert.match(screen, /id="report-summary"/);
  assert.match(screen, /id="report-closing"/);
  assert.match(section, /desk:scroll-mt-6/);
  assert.match(screen, /desk:scroll-mt-6/);
});

test("본문과 장 카드는 desk에서만 시안 크기이고 모바일 장 번호는 남긴다", () => {
  assert.match(screen, /desk:text-\[32px\] desk:leading-10/);
  assert.match(screen, /desk:text-\[22px\] desk:leading-\[30px\]/);
  assert.match(highlight, /desk:text-\[17px\] desk:leading-\[29px\]/);
  assert.match(prose, /desk:text-\[17px\] desk:leading-\[29px\]/);
  assert.match(section, /desk:gap-4 desk:p-6/);
  assert.match(section, /desk:text-\[22px\] desk:leading-\[30px\]/);
  assert.match(section, /\{index \+ 1\}장/);
  assert.match(section, /desk:hidden/);
  assert.match(
    section,
    /rounded-full bg-brand text-label font-bold text-on-brand/,
  );
  assert.match(header, /desk:hidden/);
});

test("12개월 표·오행 5칸·분기 표는 지금 색과 모바일 배치를 유지한다", () => {
  assert.match(months, /grid-cols-4/);
  assert.match(months, /pc:grid-cols-6/);
  assert.match(months, /desk:grid-cols-6/);
  assert.match(months, /bg-brand text-on-brand/);
  assert.match(months, /bg-brand-soft text-brand-deep/);
  assert.match(months, /border border-border bg-surface text-foreground/);
  assert.match(
    screen,
    /showsMonthCells\(view\.productSlug, view\.monthCells\)/,
  );
  assert.match(section, /hidden desk:block/);
  assert.match(section, /<MonthGrid cells=\{monthCells\}/);
  assert.match(evidence, /desk:grid desk:w-auto desk:grid-cols-6/);
  assert.match(evidence, /<MonthTimeline months=\{data\.months\}/);
  assert.match(evidence, /desk:hidden/);
  assert.match(screen, /grid-cols-5/);
  assert.match(screen, /<ElementBars/);
  assert.match(screen, /내 오행 분포/);
  assert.match(screen, /명식 \{total\}글자 기준/);
  assert.match(screen, /막대의 한 칸은 명식의 글자 한 개예요/);
  assert.match(quarters, /rounded-xl/);
  assert.match(quarters, /grid-cols-\[64px_minmax\(0,1fr\)\]/);
  assert.match(quarters, /desk:rounded-card/);
  assert.match(quarters, /desk:px-3\.5/);
  assert.match(quarters, /desk:text-\[17px\] desk:leading-\[29px\]/);
});

test("이메일·전화상담 문구와 접근 화면 문구는 예시 손님을 넣지 않는다", () => {
  assert.match(screen, /<ReportEmailRequest/);
  assert.match(screen, /사람 선생님께 직접 들어 보세요/);
  assert.match(
    screen,
    /쪽집게천사 선생님이 예약한 시간에 전화로 더 자세히 풀어 드려요\./,
  );
  assert.match(screen, /href="\/consult"/);
  assert.match(screen, /전화상담 예약하기/);
  assert.match(screen, /본 결과는 참고용이며 전화상담을 대체하지 않습니다\./);
  assert.equal(screen.includes("김하늘"), false);
  assert.equal(screen.includes("[예시]"), false);
  assert.equal(screen.includes("예시 결과지"), false);
  assert.equal(section.includes("[예시]"), false);
  assert.equal(page.includes("data-pc-wide"), false);
});
