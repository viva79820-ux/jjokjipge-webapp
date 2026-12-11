import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = new URL("..", import.meta.url);
const rootDir = fileURLToPath(root);
const read = (path) => readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");

function filesUnder(dir) {
  const found = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) found.push(...filesUnder(path));
    else if (/\.(ts|tsx|css)$/.test(name)) found.push(path);
  }
  return found;
}

test("화면·메타데이터·관리자 제목의 서비스 이름은 쪽집게천사 운세통이다", () => {
  const config = read("lib/site-config.ts");
  assert.match(config, /name: "쪽집게천사 운세통"/);
  const roots = ["app", "components", "lib"].map((dir) => join(rootDir, dir));
  const hits = [];
  for (const dir of roots) {
    for (const file of filesUnder(dir)) {
      if (readFileSync(file, "utf8").replace(/\r\n/g, "\n").includes("운명나라")) hits.push(file);
    }
  }
  assert.deepEqual(hits, []);
  assert.match(read("app/layout.tsx"), /title: siteConfig\.name/);
  assert.match(
    read("app/admin/layout.tsx"),
    /title: `\$\{siteConfig\.name\} 관리자`/,
  );
  assert.match(
    read("app/admin/(panel)/layout.tsx"),
    /\{siteConfig\.name\} 관리자/,
  );
});

test("공통 헤더는 천사 로고와 20px 한 줄 이름이다", () => {
  const header = read("components/site-header.tsx");
  const css = read("app/globals.css");
  assert.match(header, /logo-angel-mark\.png/);
  assert.match(header, /h-8\.5/);
  assert.match(header, /h-15/);
  assert.match(header, /sticky top-0 z-30/);
  assert.match(header, /text-logo/);
  assert.match(header, /font-extrabold/);
  assert.match(header, /text-brand/);
  assert.match(header, /text-foreground/);
  assert.match(header, /siteConfig\.name\.split\(" "\)/);
  assert.equal(header.includes("text-fine"), false);
  assert.equal(header.includes("운명나라"), false);
  assert.match(css, /--text-logo:\s*20px/);
  assert.match(css, /--text-logo--line-height:\s*24px/);
});

test("상단 탭은 지정 순서로 두고 넓으면 너비를 채우며 AI 사주는 준비 중으로 간다", () => {
  const tabs = read("components/top-tabs.tsx");
  const found = [...tabs.matchAll(/\["([^"]+)", "([^"]+)"\]/g)].map((match) => [
    match[1],
    match[2],
  ]);
  assert.deepEqual(found, [
    ["전화상담", "/consult"],
    ["AI 사주", "/ai-saju"],
    ["클래스", "/class"],
    ["매장상담", "/stores"],
    ["천사샵", "/shop"],
    ["콘텐츠", "/contents"],
  ]);
  assert.match(tabs, /overflow-x-auto/);
  assert.match(tabs, /min-w-0/);
  assert.match(tabs, /shrink-0/);
  assert.match(tabs, /flex-1/);
  assert.match(tabs, /\bgrow\b/);
  assert.match(tabs, /whitespace-nowrap/);
  assert.match(tabs, /gap-1/);
  assert.match(tabs, /px-2/);
  assert.match(tabs, /px-3/);
  assert.equal(tabs.includes("px-4"), false);
  assert.equal(tabs.includes("flex-1 shrink-0"), false);
  const page = read("app/(site)/ai-saju/page.tsx");
  const soon = read("components/ai-saju/coming-soon.tsx");
  assert.match(page, /const title = `AI 사주 \| \$\{siteConfig\.name\}`/);
  assert.match(
    page,
    /if \(!isAiSajuEnabled\(\)\) return <AiSajuComingSoon \/>/,
  );
  assert.match(soon, /AI 사주는 준비 중이에요/);
  assert.match(soon, /href="\/consult"/);
  assert.match(soon, /전화상담 예약하기/);
  assert.equal(soon.includes("예시 결과"), false);
  assert.equal(page.includes("<form"), false);
  assert.equal(soon.includes("<form"), false);
});

test("숨은 이전 페이지의 머리말 자리는 빈 띠가 되지 않는다", () => {
  const css = read("app/globals.css");
  const space = read("components/home/site-header-space.css");
  assert.match(space, /height:\s*6\.75rem/);
  assert.match(css, /data-site-header-space/);
  assert.match(css, /\[style\*="display: none"\]/);
  assert.match(css, /\[style\*="display:none"\]/);
  assert.match(css, /content:\s*none/);
  const rule = css.slice(
    css.indexOf("Hidden Activity pages"),
    css.indexOf("[data-app-shell]:has(> [data-app-bar])"),
  );
  assert.match(rule, /display:\s*none/);
  assert.match(rule, /height:\s*0/);
  assert.equal(rule.includes("data-ai-saju-field-focus"), false);
  assert.equal(space.includes("data-ai-saju-field-focus"), false);
});

test("키보드 포커스는 보이고 고정 막대 밖에 멈춘다", () => {
  const css = read("app/globals.css");
  const frame = read("lib/app-frame.ts");
  const styles = read("components/member-auth/styles.ts");
  assert.match(css, /scroll-padding-top:\s*var\(--spacing-site-header\)/);
  assert.match(
    frame,
    /4\.5rem\+1\.25rem\+1\.25rem\+env\(safe-area-inset-bottom\)/,
  );
  assert.match(
    css,
    /scroll-padding-bottom:\s*var\(--site-bottom-inset\)/,
  );
  assert.match(
    css,
    /\[data-app-shell\]:has\(> \[data-app-bar\]\) > main\s*\{\s*padding-bottom:\s*var\(--site-bottom-inset\)/,
  );
  assert.match(styles, /keyboard:focus-visible:outline-solid/);
  assert.match(css, /@custom-variant keyboard/);
  assert.match(read("components/keyboard-focus.tsx"), /event\.key !== "Tab"/);
  assert.match(read("app/layout.tsx"), /<KeyboardFocus \/>/);
  assert.equal(styles.includes("focus:outline"), false);
});

test("하단 탭 동작과 PC 560px 틀은 유지된다", () => {
  const bottom = read("components/bottom-tabs.tsx");
  for (const label of ["홈", "카테고리", "전화하기", "예약조회", "로그인"]) {
    assert.match(bottom, new RegExp(label));
  }
  assert.match(bottom, /쪽집게천사에 전화하기/);
  assert.match(bottom, /전화 연결/);
  assert.match(bottom, /닫기/);
  assert.match(bottom, /tel:\$\{siteConfig\.phone\.replace\(\/\\D\/g, ""\)\}/);
  assert.equal(bottom.includes("href: `tel:${siteConfig.phone}`"), false);
  assert.match(bottom, /from "@\/components\/ui\/modal"/);
  assert.match(bottom, /appFixedBarClass/);
  assert.match(
    bottom,
    /min-h-\[calc\(4\.5rem\+env\(safe-area-inset-bottom\)\)\]/,
  );
  assert.match(bottom, /observer\.observe\(bar, \{ box: "border-box" \}\)/);
  assert.match(bottom, /removeProperty\("--site-bottom-tabs-height"\)/);
  const frame = read("lib/app-frame.ts");
  assert.match(frame, /max-w-app pc:max-w-pc/);
  const css = read("app/globals.css");
  assert.match(css, /--container-pc:\s*560px/);
  assert.match(css, /--container-app:\s*1024px/);
});

test("360px에서 헤더가 들어가고 여섯 탭은 스크롤되며 PC 560px 안에 있다", () => {
  const logoWidth = 34 * (592 / 450);
  const nameWidth = 8 * 20 * 1.08 + 10;
  const headerWidth = 32 + logoWidth + 8 + nameWidth + 8 + 44;
  assert.ok(headerWidth <= 360, `header ${headerWidth}`);

  const hangul = (count) => count * 15 * 1.08 + 24;
  const tabWidths = [
    hangul(4),
    24 + 4 + hangul(2),
    hangul(3),
    hangul(4),
    hangul(3),
    hangul(3),
  ];
  const tabsWidth =
    tabWidths.reduce((sum, width) => sum + width, 0) + 4 * 5 + 16;
  assert.equal(tabWidths.length, 6);
  assert.ok(tabWidths.every((width) => width >= 44));
  assert.ok(tabsWidth > 430, `tabs ${tabsWidth}`);
  assert.ok(tabsWidth <= 560, `tabs ${tabsWidth}`);
});
