import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) =>
  readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const tabs = read("../components/ai-saju/shell/ai-saju-tabs.tsx");
const css = read("../components/ai-saju/shell/ai-saju-shell.css");
const layout = read("../app/(site)/ai-saju/layout.tsx");
const home = read("../app/(site)/ai-saju/page.tsx");
const products = read("../components/ai-saju/home/product-card.tsx");
const directory = read("../components/ai-saju/home/counselor-directory.tsx");
const me = read("../app/(site)/ai-saju/me/page.tsx");
const chat = read("../app/(site)/ai-saju/chat/page.tsx");
const roomPage = read("../app/(site)/ai-saju/chat/[character]/page.tsx");
const historyPage = read("../app/(site)/ai-saju/chat/history/page.tsx");
const room = read("../components/ai-saju/chat/chat-room.tsx");

const desk = css.slice(css.indexOf("하단 고정 탭을 헤더 아래"));
const wide = desk.slice(desk.indexOf("min-width: 1280px"));

test("desk 하위 탭은 헤더 아래 52px이고 모바일 하단 탭 클래스는 남는다", () => {
  assert.match(tabs, /appFixedBarClass/);
  assert.match(tabs, /h-\[calc\(4\.5rem\+env\(safe-area-inset-bottom\)\)\]/);
  assert.match(tabs, /grid-cols-3/);
  assert.match(tabs, /border-t/);
  assert.match(tabs, /min-h-11/);
  assert.match(tabs, /useAiSajuBottomChrome/);
  assert.match(tabs, /aria-label="AI 사주 메뉴"/);
  assert.match(tabs, /data-ai-saju-tab-row="" className="contents"/);
  assert.equal(tabs.includes("desk:hidden"), false);
  assert.ok(layout.indexOf("<AiSajuTabGate />") < layout.indexOf("{children}"));

  assert.match(desk, /position:\s*sticky/);
  assert.match(desk, /top:\s*72px/);
  assert.match(desk, /height:\s*52px/);
  assert.match(desk, /transform:\s*none/);
  assert.match(desk, /--tw-translate-x:\s*0/);
  assert.match(desk, /translate:\s*0 0/);
  assert.match(desk, /max-width:\s*1200px/);
  assert.match(desk, /\[data-ai-saju-tab-mark\]\s*\{\s*display:\s*none/);
  assert.match(desk, /\[data-site-shell\]:has\(\[data-ai-saju-tabs\]\) > main/);
  assert.match(desk, /padding-bottom:\s*0/);
});

test("desk에서 PC 헤더가 없으면 AI 사주 탭은 맨 위에 붙는다", () => {
  const deskMedia = css.slice(
    css.indexOf(
      "@media (hover: hover) and (pointer: fine) and (min-width: 1024px)",
    ),
    css.indexOf(
      "@media (hover: hover) and (pointer: fine) and (min-width: 1280px)",
    ),
  );
  const tabsRule = deskMedia.indexOf("[data-ai-saju-tabs] {");
  const hiddenHeaderRule = deskMedia.indexOf(
    "[data-ai-saju-tabs][data-pc-header-hidden]",
  );
  assert.ok(tabsRule >= 0);
  assert.ok(hiddenHeaderRule > tabsRule);
  assert.match(
    deskMedia.slice(hiddenHeaderRule),
    /\[data-ai-saju-tabs\]\[data-pc-header-hidden\]\s*\{\s*top:\s*0;/,
  );
  assert.equal(
    css.includes(
      "[data-site-shell]:not(:has(> [data-pc-header])) [data-ai-saju-tabs]",
    ),
    false,
  );
  assert.match(tabs, /hidesPcSiteHeader\(pathname\)/);
  assert.match(
    tabs,
    /data-pc-header-hidden=\{hidesPcSiteHeader\(pathname\) \? "" : undefined\}/,
  );
});

test("AI 사주 홈은 넓은 화면에서 상품·잠긴 항목 2열, 상담사는 4열 다음 5열이다", () => {
  assert.match(home, /data-pc-wide/);
  assert.match(home, /data-ai-saju-panel="home"/);
  assert.match(home, /px-4 py-5/);
  assert.match(home, /pc:px-6 pc:py-7/);
  assert.match(home, /@3xl\/app:px-6/);
  assert.match(home, /desk:box-content/);
  assert.match(home, /desk:max-w-\[1200px\]/);
  assert.match(home, /desk:px-10/);
  assert.match(home, /내 사주, 무료로 먼저 보기/);
  assert.match(products, /pc:hidden/);
  assert.match(products, /pc:flex/);
  assert.match(products, /desk:grid-cols-2/);
  assert.match(products, /size=\{72\}/);
  assert.match(products, /desk:h-12/);
  assert.match(directory, /@3xl\/app:grid-cols-2/);
  assert.match(directory, /desk:grid-cols-4/);
  assert.match(directory, /desk:min-\[1280px\]:grid-cols-5/);
  assert.match(
    desk,
    /\[data-ai-saju-products\][\s\S]*repeat\(2, minmax\(0, 1fr\)\)/,
  );
  assert.match(
    desk,
    /\[data-ai-saju-toc\][\s\S]*repeat\(2, minmax\(0, 1fr\)\)/,
  );
  assert.match(
    desk,
    /\[data-ai-counselor-grid\][\s\S]*repeat\(4, minmax\(0, 1fr\)\)/,
  );
  assert.match(
    wide,
    /\[data-ai-counselor-grid\][\s\S]*repeat\(5, minmax\(0, 1fr\)\)/,
  );
});

test("결과지 안내는 결과지 화면과 같은 넓은 본문 폭이다", () => {
  assert.match(me, /data-ai-saju-panel="me"/);
  assert.match(me, /data-pc-wide/);
  assert.match(me, /px-4 py-5/);
  assert.match(me, /@3xl\/app:px-6/);
  assert.equal(me.includes("pc:px-"), false);
  assert.match(me, /desk:mx-auto/);
  assert.match(me, /desk:box-content/);
  assert.match(me, /desk:max-w-\[1200px\]/);
  assert.match(me, /desk:px-10/);
  assert.match(me, /desk:pt-10/);
  assert.match(me, /desk:pb-16/);
});

test("대화 목록은 1024에서 안내가 위, 1280에서 3열과 오른쪽 칸이다", () => {
  assert.match(chat, /data-pc-wide/);
  assert.match(chat, /px-4 py-5/);
  assert.match(chat, /grid-cols-3 gap-2/);
  assert.match(chat, /desk:grid-cols-2/);
  assert.match(chat, /desk:min-\[1280px\]:grid-cols-3/);
  assert.match(chat, /누구에게 물어볼까요\?/);
  assert.match(chat, /상담사마다 첫 질문 1회 무료/);
  assert.match(chat, /data-ai-chat-slot="title"/);
  assert.match(chat, /data-ai-chat-slot="list"/);
  assert.match(chat, /data-ai-chat-slot="pass"/);
  assert.match(chat, /data-ai-chat-slot="note"/);
  assert.match(
    read("../components/ai-saju/chat/chat-pass-purchase-entry.tsx"),
    /data-ai-chat-slot="login"/,
  );
  assert.match(desk, /\[data-ai-chat-slot="list"\]\s*\{\s*order:\s*6/);
  assert.match(desk, /\[data-ai-chat-slot="login"\]\s*\{\s*order:\s*3/);
  assert.match(wide, /grid-column:\s*1 \/ span 8/);
  assert.match(wide, /grid-column:\s*9 \/ span 4/);
  assert.match(
    wide,
    /\[data-ai-chat-grid\][\s\S]*repeat\(3, minmax\(0, 1fr\)\)/,
  );
  assert.match(
    desk,
    /\[data-ai-chat-grid\][\s\S]*repeat\(2, minmax\(0, 1fr\)\)/,
  );
});

test("대화 준비 화면은 다 그려진 열과 같은 넓은 표시를 쓴다", () => {
  const roomFallback = roomPage.slice(
    roomPage.indexOf("fallback="),
    roomPage.indexOf("</Suspense>"),
  );
  assert.match(roomFallback, /data-pc-wide=""/);
  assert.match(roomFallback, /px-4 py-5 text-body text-muted/);
  assert.match(roomFallback, /desk:max-w-\[720px\]/);
  assert.match(roomFallback, /desk:px-0!/);
  assert.match(roomFallback, /대화를 준비하고 있어요/);
  assert.equal(roomFallback.includes("pc:"), false);
});

test("이전 대화 준비 화면은 목록과 같이 넓은 표시를 쓰지 않는다", () => {
  const historyFallback = historyPage.slice(
    historyPage.indexOf("fallback="),
    historyPage.indexOf("</Suspense>"),
  );
  assert.match(historyFallback, /className="px-4 py-5 text-body text-muted"/);
  assert.match(historyFallback, /이전 대화를 준비하고 있어요/);
  assert.equal(historyFallback.includes("data-pc-wide"), false);
  assert.equal(historyFallback.includes("desk:"), false);
});

test("대화방 고정 열은 720px이고 높이는 헤더 72와 탭 52를 뺀다", () => {
  assert.match(room, /data-pc-wide=""/);
  assert.match(room, /100dvh/);
  assert.match(room, /4\.5rem/);
  assert.match(room, /pc:max-w-pc/);
  assert.match(room, /env\(safe-area-inset-bottom\)/);
  assert.match(room, /desk:top-\[calc\(72px\+52px\)\]/);
  assert.match(room, /desk:h-\[calc\(100dvh-72px-52px\)\]/);
  assert.match(room, /desk:max-w-\[720px\]/);
  assert.match(room, /desk:max-w-none!/);
  assert.match(room, /desk:left-0!/);
  assert.match(chat, /desk:min-\[1280px\]:mt-\[76px\]/);
  assert.match(
    read("../components/ai-saju/chat/chat-pass-purchase-entry.tsx"),
    /desk:h-11 desk:w-full/,
  );
  assert.match(chat, /text-pretty/);
  assert.match(room, /visualViewport/);
  assert.match(room, /viewport\?\.offsetTop \?\? 0/);
  assert.match(room, /scrolling\.scrollTop = 0/);
  assert.match(room, /72 \+ 52/);
  assert.equal(room.includes("headerHeight"), false);
  assert.match(desk, /max-width:\s*720px/);
  assert.match(desk, /top:\s*calc\(72px \+ 52px\)/);
  assert.match(desk, /height:\s*calc\(100dvh - 72px - 52px\)/);
  assert.match(room, /전화상담 보기/);
  assert.match(room, /data-chat-composer=""/);
});
