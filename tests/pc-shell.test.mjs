import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const ts = createRequire(import.meta.url)("typescript");

const root = new URL("..", import.meta.url);
const read = (path) =>
  readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");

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
    throw Error("unexpected import");
  }, exports);
  return exports;
}

test("desk 변형은 마우스이면서 1024px 이상이고 pc 변형은 그대로다", () => {
  const css = read("app/globals.css");
  assert.match(
    css,
    /@custom-variant pc \{\n  @media \(hover: hover\) and \(pointer: fine\) \{\n    @slot;\n  \}\n\}/,
  );
  assert.match(
    css,
    /@custom-variant desk \{\n  @media \(hover: hover\) and \(pointer: fine\) and \(min-width: 1024px\) \{\n    @slot;\n  \}\n\}/,
  );
  assert.match(css, /--spacing-site-header:\s*108px/);
  assert.match(
    css,
    /html:has\(\[data-pc-header\]\) \{\n {4}--spacing-site-header: 72px;/,
  );
});

test("data-pc-wide가 있으면 desk에서 본문 제한을 풀고 관리자 패널만 넓힌다", () => {
  const frame = read("lib/app-frame.ts");
  const layout = read("app/(site)/layout.tsx");
  const admin = read("app/admin/layout.tsx");
  const css = read("app/globals.css");
  assert.match(
    frame,
    /export const appWidthClass = "w-full max-w-app pc:max-w-pc"/,
  );
  assert.match(
    frame,
    /export const siteShellClass = `\$\{appShellClass\} desk:max-w-none`/,
  );
  assert.match(frame, /desk:max-w-pc/);
  assert.equal(frame.includes("has-[[data-pc-wide]]"), false);
  assert.match(
    frame,
    /export const appFixedBarClass = `fixed bottom-0 left-1\/2 z-20 -translate-x-1\/2 \$\{appWidthClass\}`/,
  );
  assert.match(layout, /data-site-shell/);
  assert.match(layout, /siteShellClass/);
  assert.match(layout, /siteMainClass/);
  assert.match(
    css,
    /\[data-site-shell\] > main:has\(\s*\[data-pc-wide\]:not\(\[style\*="display: none"\] \*\):not\(\[style\*="display: none"\]\)\s*\) \{\s*max-width: none;\s*padding-bottom: 0;\s*\}/,
  );
  assert.equal(
    css.includes("[data-site-shell] > main:has([data-pc-wide]) {"),
    false,
  );
  assert.equal(css.includes(":not(:has([data-ai-saju-tabs]))"), false);
  assert.match(admin, /appShellClass/);
  assert.equal(admin.includes("siteShellClass"), false);
  assert.match(admin, /desk:has-\[\[data-admin-desk\]\]:max-w-none/);
  assert.equal(admin.includes("desk:max-w-none"), false);
});

test("PC 헤더 메뉴 6개 주소는 상단 탭과 같고 고객센터는 지원 주소다", () => {
  const header = read("components/pc-header.tsx");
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
  assert.match(header, /siteTopTabs/);
  assert.match(header, /href="\/booking\/lookup"/);
  assert.match(header, /href="\/support"/);
  assert.match(header, /고객센터/);
  assert.match(header, /예약조회/);
  assert.match(header, /전화하기/);
  assert.match(header, /RepresentativePhoneDialog/);
  assert.match(header, /sticky top-0/);
  assert.match(
    header,
    /hidden h-18 border-b border-border bg-surface desk:block/,
  );
  assert.match(header, /min-\[1280px\]:px-3\.5/);
  assert.match(header, /px-2\.5/);
  assert.match(header, /gap-6 min-\[1280px\]:gap-4/);
  assert.match(
    header,
    /hidden cursor-pointer[\s\S]*min-\[1280px\]:inline-flex/,
  );
  assert.match(header, /h-10/);
  assert.match(read("components/bottom-tabs.tsx"), /desk:hidden/);
  assert.equal(
    read("components/ai-saju/shell/ai-saju-tabs.tsx").includes("desk:hidden"),
    false,
  );
});

test("PC 푸터 문구는 홈 푸터와 같은 설정 값이다", () => {
  const home = read("components/home/footer.tsx");
  const footer = read("components/site-footer.tsx");
  const line =
    "대구 동성로 사주·타로·작명 전문 · 1호점 · 2호점 · 3호점 · 5호점";
  assert.match(home, new RegExp(line.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(footer, new RegExp(line.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  for (const field of [
    "siteConfig.business.name",
    "siteConfig.business.representative",
    "siteConfig.business.registrationNumber",
    "siteConfig.business.mailOrderNumber",
    "siteConfig.business.address",
    "siteConfig.phone",
  ]) {
    assert.match(home, new RegExp(field.replace(/\./g, "\\.")));
    assert.match(footer, new RegExp(field.replace(/\./g, "\\.")));
  }
  assert.match(home, /전화/);
  assert.match(footer, /전화/);
  assert.match(home, /tel:\$\{siteConfig\.phone\.replace\(\/\\D\/g, ""\)\}/);
  assert.match(footer, /tel:\$\{siteConfig\.phone\.replace\(\/\\D\/g, ""\)\}/);
  for (const href of ["/terms", "/privacy", "/refund-policy"]) {
    assert.match(home, new RegExp(`href="${href}"`));
    assert.match(footer, new RegExp(`href="${href}"`));
  }
  assert.match(footer, /href="\/notices"/);
  assert.match(footer, /href="\/support"/);
  assert.match(footer, /hidden border-t border-border bg-surface desk:block/);
  const chrome = read("components/site-chrome.tsx");
  const paths = read("lib/site-path.ts");
  assert.match(chrome, /hidesPcSiteHeader\(pathname\)/);
  const footerGate = chrome.slice(chrome.indexOf("function SiteFooterGate"));
  assert.match(footerGate, /isAiSajuChatRoomPath\(pathname\)/);
  assert.match(paths, /export function isAiSajuChatRoomPath/);
  assert.match(paths, /parts\[2\] === "chat"/);
  assert.match(paths, /parts\.length === 4/);
  for (const key of [
    "mago",
    "seonnyeo",
    "todak",
    "cheongnam",
    "dosa",
    "dasibom",
  ]) {
    assert.match(paths, new RegExp(`"${key}"`));
  }
  assert.equal(paths.includes('"/ai-saju/chat"'), false);
});

test("PC 헤더는 결제 복귀만 숨기고 클래스 상세·결과지·회원 화면은 보여 준다", () => {
  const paths = load("lib/site-path.ts");
  const classPath = "/class/11111111-1111-4111-8111-111111111111";
  const reportPath = "/ai-saju/report/11111111-1111-4111-8111-111111111111";
  assert.equal(paths.hidesPcSiteHeader("/ai-saju/pay/return"), true);
  assert.equal(paths.hidesPcSiteHeader("/ai-saju/pay/return/"), true);
  assert.equal(paths.hidesPcSiteHeader(classPath), false);
  assert.equal(paths.hidesPcSiteHeader(reportPath), false);
  assert.equal(paths.hidesPcSiteHeader("/ai-saju/report"), false);
  assert.equal(paths.hidesPcSiteHeader("/login"), false);
  assert.equal(paths.hidesPcSiteHeader("/signup"), false);
  assert.equal(paths.hidesPcSiteHeader("/forgot-password"), false);
  assert.equal(paths.hidesPcSiteHeader("/ai-saju/chat/mago"), false);
  assert.equal(paths.isAiSajuChatRoomPath("/ai-saju/chat/mago"), true);
  assert.equal(paths.hidesSharedSiteChrome(classPath), true);
  assert.equal(paths.hidesSharedSiteChrome(reportPath), true);
  assert.equal(paths.hidesSharedSiteChrome("/ai-saju/pay/return"), false);
  assert.equal(paths.hidesMemberAuthSiteHeader("/login"), true);
  assert.equal(paths.hidesMemberAuthSiteHeader("/signup"), true);
  assert.equal(paths.hidesMemberAuthSiteHeader("/forgot-password"), true);
  assert.match(
    read("components/classes/detail-header.tsx"),
    /<header className="[^"]* desk:hidden">/,
  );
  assert.match(
    read("components/ai-saju/report/report-header.tsx"),
    /<header className="[^"]* desk:hidden">/,
  );
  assert.match(
    read("components/member-auth/auth-screen.tsx"),
    /data-auth-header\n\s+className="[^"]* desk:hidden"/,
  );
  const footerGate = read("components/site-chrome.tsx").slice(
    read("components/site-chrome.tsx").indexOf("function SiteFooterGate"),
  );
  assert.match(footerGate, /hidesPcSiteHeader\(pathname\)/);
  assert.match(footerGate, /isAiSajuChatRoomPath\(pathname\)/);
});
