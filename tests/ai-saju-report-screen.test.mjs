import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const root = new URL("..", import.meta.url);
const read = (path) =>
  readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");
const ts = createRequire(import.meta.url)("typescript");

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

const text = load("components/ai-saju/report/report-text.ts");
const paths = load("lib/site-path.ts");
const page = read("app/(site)/ai-saju/report/[orderId]/page.tsx");
const screen = read("components/ai-saju/report/report-screen.tsx");
const access = read("components/ai-saju/report/report-access-message.tsx");
const placeholder = read("components/ai-saju/report/report-status.tsx");
const reportDir = new URL("components/ai-saju/report/", root);

test("스위치가 꺼지면 결과지로 보내지 않고 잘못된 주문은 없다", () => {
  assert.match(page, /if \(!isAiSajuEnabled\(\)\) redirect\("\/ai-saju"\)/);
  assert.match(page, /params: Promise<\{ orderId: string \}>/);
  assert.match(page, /<Suspense/);
  assert.match(page, /notFound\(\)/);
  assert.match(page, /result\.error === "invalid"/);
  assert.match(page, /result\.error === "not_found"/);
  assert.equal(page.includes("export const dynamic"), false);
  assert.equal(page.includes("export const revalidate"), false);
  assert.equal(page.includes("export const runtime"), false);
  assert.equal(page.includes("customerName"), false);
  assert.equal(page.includes("birthLabel"), false);
  assert.match(page, /title: `결과지 \| \$\{siteConfig\.name\}`/);
});

test("열 수 없는 결과지는 안내와 링크만 보여 준다", () => {
  assert.match(
    access,
    /회원은 로그인 후 내 정보에서 확인해 주세요\. 비회원은 주문할 때 입력한 이름과 휴대폰 번호로 조회해 주세요\./,
  );
  assert.match(access, /결제가 확인되면 결과지가 열려요/);
  assert.match(access, /환불이 끝난 주문이에요\. 결과지는 열리지 않아요\./);
  assert.match(access, /AI 사주로 돌아가기/);
  assert.match(access, /href: "\/ai-saju"/);
  assert.match(access, /다시 보기 기간\(1년\)이 끝난 결과지예요/);
  assert.match(access, /href: "\/ai-saju\/me"/);
  assert.match(access, /내 정보에서 결과지 열기/);
  assert.match(access, /href: "\/consult"/);
  assert.match(page, /<ReportAccessMessage error=\{result\.error\} \/>/);
});

test("준비되지 않은 결과지는 상태 자리만 두고 완성본은 06이다", () => {
  assert.match(placeholder, /export function ReportStatus\(/);
  assert.match(placeholder, /orderId: string/);
  assert.match(placeholder, /"none"/);
  assert.match(placeholder, /"generating"/);
  assert.match(placeholder, /"ready"/);
  assert.match(placeholder, /"failed"/);
  assert.match(placeholder, /productSlug: string/);
  assert.match(placeholder, /characterKey: ReportCharacterKey/);
  assert.match(page, /orderId=\{view\.orderId\}/);
  assert.match(page, /reportStatus=\{view\.reportStatus\}/);
  assert.match(page, /productSlug=\{view\.productSlug\}/);
  assert.match(page, /characterKey=\{view\.characterKey\}/);
  assert.match(page, /reportStatus !== "ready" \|\| report == null/);
  assert.match(
    page,
    /<ReportScreen\s+view=\{\{ \.\.\.view, report \}\}\s+characterName=\{characterName\}/,
  );
  assert.match(screen, /본 결과는 참고용이며 전화상담을 대체하지 않습니다\./);
  assert.match(screen, /사람 선생님께 직접 들어 보세요/);
  assert.match(screen, /href="\/consult"/);
  assert.match(screen, /전화상담 예약하기/);
  assert.equal(screen.includes("report.title"), false);
  assert.equal(screen.includes("예시 결과지"), false);
});

test("제목과 상품 이름과 날짜는 화면 규칙으로 만든다", () => {
  assert.equal(
    text.reportProductLabel("newyear", "신년 종합운", 2027),
    "2027년 신년운세",
  );
  assert.equal(
    text.reportProductLabel("love-marriage", "연애·결혼 사주", 2027),
    "연애·결혼 사주",
  );
  assert.equal(
    text.reportScreenTitle("newyear", "홍길동", 2027),
    "홍길동님의 2027년",
  );
  assert.equal(
    text.reportScreenTitle("love-marriage", "홍길동", 2027),
    "홍길동님의 애정·결혼운",
  );
  assert.equal(
    text.reportScreenTitle("traditional-saju", "홍길동", 2027),
    "홍길동님의 정통 종합사주",
  );
  assert.equal(text.reportHeadlineLabel("newyear", 2027), "2027년 한 줄 풀이");
  assert.equal(text.reportHeadlineLabel("love-marriage", 2027), "한 줄 풀이");
  assert.equal(
    text.formatReportExpiryDate("2027-12-31T00:00:00+09:00"),
    "2027년 12월 31일",
  );
  assert.equal(
    text.formatReportPaidDate("2026-12-31T00:00:00+09:00"),
    "2026.12.31",
  );
  assert.equal(
    text.formatReportExpiryDate("2026-12-31T15:00:00.000Z"),
    "2027년 1월 1일",
  );
  assert.equal(
    text.formatReportPaidDate("2026-12-31T15:00:00.000Z"),
    "2027.01.01",
  );
  assert.match(screen, /reportScreenTitle\(/);
  assert.match(screen, /reportProductLabel\(/);
});

test("한 줄 풀이와 계산한 월운은 자료가 있을 때만 그린다", () => {
  assert.equal(text.showsHeadline(undefined), false);
  assert.equal(text.showsHeadline(""), false);
  assert.equal(text.showsHeadline("올해는 받는 해다"), true);
  assert.equal(text.showsMonthCells("newyear", null), false);
  assert.equal(text.showsMonthCells("newyear", []), false);
  assert.equal(
    text.showsMonthCells("love-marriage", [{ label: "2월" }]),
    false,
  );
  assert.equal(
    text.showsMonthCells("newyear", [
      { label: "2월", keyword: "준비", tone: "steady" },
    ]),
    true,
  );
  assert.equal(text.showsQuarterCells("newyear", null), false);
  assert.equal(
    text.showsQuarterCells("newyear", [{ label: "1분기", task: "배우기" }]),
    true,
  );
  assert.match(screen, /showsHeadline\(headline\)/);
  assert.match(
    screen,
    /showsQuarterCells\(view\.productSlug, view\.quarterCells\)/,
  );
  const evidence = read("components/ai-saju/report/chapter-evidence.tsx");
  assert.match(evidence, /달은 입춘부터 절기를 기준으로 봅니다/);
  assert.ok(
    evidence.indexOf("달은 입춘부터 절기를 기준으로 봅니다") >
      evidence.indexOf("</ol>"),
  );
  assert.match(evidence, /가장 많음/);
  assert.equal(evidence.includes("ElementBars"), false);
  assert.match(evidence, /<MonthTimeline months=\{data\.months\}/);
  assert.match(
    screen,
    /showsMonthCells\(view\.productSlug, view\.monthCells\)/,
  );
  assert.equal(screen.includes("입춘"), false);
});

test("결과지 화면은 HTML을 문자열로 넣지 않는다", () => {
  const files = readdirSync(reportDir).filter(
    (name) => name.endsWith(".tsx") || name.endsWith(".ts"),
  );
  assert.ok(files.length >= 8);
  for (const name of files) {
    const source = read(`components/ai-saju/report/${name}`);
    assert.equal(source.includes("dangerouslySetInnerHTML"), false, name);
    assert.equal(source.includes("예시 결과지"), false, name);
  }
});

test("결과지 주소만 공통 머리줄을 숨기고 기존 판정은 그대로다", () => {
  const id = "/ai-saju/report/00000000-0000-4000-8000-000000000000";
  assert.equal(paths.isAiSajuReportPath(id), true);
  assert.equal(paths.isAiSajuReportPath(`${id}/`), true);
  assert.equal(paths.isAiSajuReportPath(`${id}?from=me`), true);
  assert.equal(paths.isAiSajuReportPath("/ai-saju/report"), false);
  assert.equal(paths.isAiSajuReportPath("/ai-saju/report/"), false);
  assert.equal(paths.isAiSajuReportPath("/ai-saju/result"), false);
  assert.equal(paths.isAiSajuReportPath("/consult/x"), false);
  assert.equal(paths.isAiSajuReportPath(null), false);
  assert.equal(paths.hidesSharedSiteChrome(id), true);
  assert.equal(paths.hidesSharedSiteChrome("/ai-saju/report"), false);
  assert.equal(paths.hidesSharedSiteChrome("/ai-saju/result"), false);
  assert.equal(paths.hidesSharedSiteChrome("/ai-saju"), false);
  assert.equal(paths.hidesSharedSiteChrome("/consult/x"), true);
  assert.equal(paths.hidesSharedSiteChrome("/consult"), false);
  assert.equal(paths.isCounselorDetailPath("/consult/x"), true);
  assert.equal(paths.isCounselorDetailPath("/consult"), false);
  const layout = read("app/(site)/ai-saju/layout.tsx");
  assert.match(layout, /<Suspense fallback=\{null\}>/);
  assert.match(layout, /<AiSajuTabGate \/>/);
});
