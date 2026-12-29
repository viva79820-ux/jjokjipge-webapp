import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const root = new URL("..", import.meta.url);
const read = (path) =>
  readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");
const require = createRequire(import.meta.url);
const ts = require("typescript");

function load(file, imports = {}) {
  const exports = {};
  new Function(
    "require",
    "exports",
    ts.transpileModule(read(file), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    }).outputText,
  )((name) => {
    if (name === "server-only") return {};
    if (Object.hasOwn(imports, name)) return imports[name];
    if (
      name === "react" ||
      name === "react/jsx-runtime" ||
      name === "lucide-react"
    ) {
      return require(name);
    }
    throw new Error(`unexpected import: ${name}`);
  }, exports);
  return exports;
}

const { isAiSajuChatEnabled, isAiSajuEnabled } = load("lib/ai-saju/feature.ts");
const sitePaths = load("lib/site-path.ts");
const {
  hidesSharedSiteChrome,
  hidesSiteBottomBar,
  isAiSajuPayReturnPath,
  isAiSajuSectionPath,
} = sitePaths;
const {
  aiSajuCharacterByKey,
  aiSajuCharacters,
  characterAvatarScale,
  characterImageSrc,
} = load("components/ai-saju/shell/characters.ts");

test("AI 사주 스위치는 환경변수가 1일 때만 켜진다", () => {
  const previous = process.env.AI_SAJU_ENABLED;
  const previousChat = process.env.AI_SAJU_CHAT_ENABLED;
  try {
    delete process.env.AI_SAJU_ENABLED;
    delete process.env.AI_SAJU_CHAT_ENABLED;
    assert.equal(isAiSajuEnabled(), false);
    assert.equal(isAiSajuChatEnabled(), false);
    process.env.AI_SAJU_ENABLED = "";
    assert.equal(isAiSajuEnabled(), false);
    process.env.AI_SAJU_ENABLED = "0";
    assert.equal(isAiSajuEnabled(), false);
    process.env.AI_SAJU_ENABLED = "true";
    assert.equal(isAiSajuEnabled(), false);
    process.env.AI_SAJU_ENABLED = "1";
    assert.equal(isAiSajuEnabled(), true);
    assert.equal(isAiSajuChatEnabled(), false);
    process.env.AI_SAJU_CHAT_ENABLED = "1";
    delete process.env.AI_SAJU_ENABLED;
    assert.equal(isAiSajuChatEnabled(), false);
    process.env.AI_SAJU_ENABLED = "1";
    for (const value of ["", "0", "true"]) {
      process.env.AI_SAJU_CHAT_ENABLED = value;
      assert.equal(isAiSajuChatEnabled(), false, value);
    }
    process.env.AI_SAJU_CHAT_ENABLED = "1";
    assert.equal(isAiSajuChatEnabled(), true);
  } finally {
    if (previous === undefined) delete process.env.AI_SAJU_ENABLED;
    else process.env.AI_SAJU_ENABLED = previous;
    if (previousChat === undefined) delete process.env.AI_SAJU_CHAT_ENABLED;
    else process.env.AI_SAJU_CHAT_ENABLED = previousChat;
  }
  const feature = read("lib/ai-saju/feature.ts");
  assert.match(feature, /^import "server-only";/);
  assert.match(feature, /AI_SAJU_CHAT_ENABLED === "1"/);
});

test("사이트 하단 바는 스위치가 켜진 AI 사주 경로에서만 숨긴다", () => {
  assert.equal(isAiSajuSectionPath("/ai-saju"), true);
  assert.equal(isAiSajuSectionPath("/ai-saju/"), true);
  assert.equal(isAiSajuSectionPath("/ai-saju?from=tab"), true);
  assert.equal(isAiSajuSectionPath("/ai-saju/chat"), true);
  assert.equal(isAiSajuSectionPath("/ai-saju/me/"), true);
  assert.equal(isAiSajuSectionPath("/ai-saju/result"), true);
  assert.equal(isAiSajuSectionPath("/consult"), false);
  assert.equal(isAiSajuSectionPath("/ai-saju-extra"), false);
  assert.equal(isAiSajuSectionPath(null), false);

  for (const path of ["/ai-saju", "/ai-saju/chat", "/ai-saju/me", "/consult"]) {
    assert.equal(hidesSiteBottomBar(path, false), false, path);
  }
  assert.equal(hidesSiteBottomBar("/ai-saju", true), true);
  assert.equal(hidesSiteBottomBar("/ai-saju/chat/", true), true);
  assert.equal(hidesSiteBottomBar("/ai-saju/me", true), true);
  assert.equal(hidesSiteBottomBar("/ai-saju/result", true), true);
  assert.equal(hidesSiteBottomBar("/consult", true), false);
  assert.equal(hidesSiteBottomBar("/", true), false);
  assert.equal(hidesSiteBottomBar(null, true), false);

  assert.equal(hidesSharedSiteChrome("/ai-saju"), false);
  assert.equal(hidesSharedSiteChrome("/ai-saju/chat"), false);
  assert.equal(hidesSharedSiteChrome("/ai-saju/me"), false);
  assert.equal(hidesSharedSiteChrome("/ai-saju/result"), false);

  const chrome = read("components/site-chrome.tsx");
  const nav = read("components/member-auth/site-bottom-nav.tsx");
  const header = chrome.slice(
    chrome.indexOf("function SiteHeaderGate"),
    chrome.indexOf("function BottomTabsGate"),
  );
  assert.equal(header.includes("hidesSiteBottomBar"), false);
  assert.match(chrome, /hidesSiteBottomBar\(pathname, aiSajuEnabled\)/);
  assert.match(nav, /aiSajuEnabled=\{isAiSajuEnabled\(\)\}/);
  assert.equal(chrome.includes("process.env"), false);
  assert.equal(chrome.split("hidesSharedSiteChrome").length - 1, 3);
});

test("결제 복귀에서 결과지를 만드는 동안 공통 헤더만 숨긴다", () => {
  const reportId = "/ai-saju/report/00000000-0000-4000-8000-000000000000";
  assert.equal(isAiSajuPayReturnPath("/ai-saju/pay/return"), true);
  assert.equal(isAiSajuPayReturnPath("/ai-saju/pay/return/"), true);
  assert.equal(
    isAiSajuPayReturnPath("/ai-saju/pay/return?paymentId=saju-1"),
    true,
  );
  assert.equal(isAiSajuPayReturnPath("/ai-saju/pay/return#done"), true);
  assert.equal(isAiSajuPayReturnPath("/ai-saju/pay"), false);
  assert.equal(isAiSajuPayReturnPath("/ai-saju/pay/returns"), false);
  assert.equal(isAiSajuPayReturnPath("/ai-saju/start/newyear"), false);
  assert.equal(isAiSajuPayReturnPath(reportId), false);
  assert.equal(isAiSajuPayReturnPath(null), false);
  assert.equal(hidesSharedSiteChrome("/ai-saju/pay/return"), false);
  assert.equal(hidesSharedSiteChrome(reportId), true);
  assert.equal(hidesSiteBottomBar("/ai-saju/pay/return", false), false);
  assert.equal(hidesSiteBottomBar("/ai-saju/pay/return", true), true);

  const chrome = read("components/site-chrome.tsx");
  const header = chrome.slice(
    chrome.indexOf("function SiteHeaderGate"),
    chrome.indexOf("function BottomTabsGate"),
  );
  const bottom = chrome.slice(chrome.indexOf("function BottomTabsGate"));
  assert.match(header, /isAiSajuPayReturnPath\(pathname\)/);
  assert.equal(bottom.includes("isAiSajuPayReturnPath"), false);
});

test("아래쪽 3탭 주소와 꺼진 화면의 이동을 둔다", () => {
  const tabs = read("components/ai-saju/shell/ai-saju-tabs.tsx");
  const layout = read("app/(site)/ai-saju/layout.tsx");
  const chat = read("app/(site)/ai-saju/chat/page.tsx");
  const me = read("app/(site)/ai-saju/me/page.tsx");
  assert.match(tabs, /min-h-11/);
  assert.match(tabs, /appFixedBarClass/);
  assert.match(tabs, /aria-label="AI 사주 메뉴"/);
  assert.match(layout, /if \(!isAiSajuEnabled\(\)\) return children/);
  assert.match(layout, /<AiSajuTabGate \/>/);
  assert.match(layout, /data-ai-saju-shell/);
  const shellCss = read("components/ai-saju/shell/ai-saju-shell.css");
  assert.match(shellCss, /data-ai-saju-shell/);
  assert.match(shellCss, /data-site-header-space/);
  assert.match(shellCss, /display: none/);
  assert.match(shellCss, /content:\s*none/);
  assert.match(chat, /if \(!isAiSajuEnabled\(\)\) redirect\("\/ai-saju"\)/);
  assert.match(me, /if \(!isAiSajuEnabled\(\)\) redirect\("\/ai-saju"\)/);
  assert.match(chat, /누구에게 물어볼까요\?/);
  assert.match(chat, /대화 · 준비 중/);
  assert.match(chat, /href=\{`\/ai-saju\/chat\/\$\{character\.key\}`\}/);
  assert.match(chat, /대화하기/);
  assert.match(
    read("components/ai-saju/me/lookup-form.tsx"),
    /결과지 다시 보기/,
  );
  assert.equal(me.includes("다음 작업"), false);
});

test("AI 사주 하단 탭의 선택 표시와 밑줄은 현재 화면 경로를 따른다", () => {
  const tabs = load("components/ai-saju/shell/ai-saju-tabs.tsx", {
    "next/link": { default: (props) => createElement("a", props) },
    "@/lib/app-frame": load("lib/app-frame.ts"),
    "@/lib/site-path": sitePaths,
    "./use-ai-saju-bottom-chrome": { useAiSajuBottomChrome() {} },
  });
  let pathname = "/ai-saju";
  const { AiSajuTabGate } = load(
    "components/ai-saju/report/ai-saju-tab-gate.tsx",
    {
      "next/navigation": { usePathname: () => pathname },
      "@/components/ai-saju/shell/ai-saju-tabs": tabs,
      "@/lib/site-path": sitePaths,
    },
  );

  const orderId = "00000000-0000-4000-8000-000000000000";
  const routes = [
    ["/ai-saju", "/ai-saju"],
    ["/ai-saju/characters/cheongnam", null],
    ["/ai-saju/chat/cheongnam", "/ai-saju/chat"],
    ["/ai-saju/chat", "/ai-saju/chat"],
    ["/ai-saju/me", "/ai-saju/me"],
    ["/ai-saju/result", null],
    ["/ai-saju/start/newyear", null],
    ["/ai-saju/report/invalid", null],
    [`/ai-saju/report/${orderId}`, "hidden"],
  ];
  for (const [route, selectedHref] of routes) {
    pathname = route;
    const markup = renderToStaticMarkup(createElement(AiSajuTabGate));
    assert.ok(markup.includes(`data-pathname="${pathname}"`), pathname);
    if (selectedHref === "hidden") {
      assert.doesNotMatch(markup, /<nav\b/, pathname);
      continue;
    }
    const links = [...markup.matchAll(/<a\b([^>]*)>(.*?)<\/a>/g)];
    assert.deepEqual(
      links.map(([, attrs, body]) => [
        attrs.match(/\bhref="([^"]+)"/)?.[1],
        body.replace(/<[^>]+>/g, ""),
      ]),
      [
        ["/ai-saju", "풀이"],
        ["/ai-saju/chat", "대화"],
        ["/ai-saju/me", "내 정보"],
      ],
      pathname,
    );
    for (const [, attrs, body] of links) {
      const href = attrs.match(/\bhref="([^"]+)"/)?.[1];
      const active = href === selectedHref;
      assert.equal(attrs.includes('aria-current="page"'), active, pathname);
      assert.equal(
        /<span class="[^"]*\bbg-brand"/.test(body),
        active,
        pathname,
      );
    }
  }
});

test("PC 헤더 숨김 속성은 결제 복귀 탭에만 붙는다", () => {
  const { AiSajuTabs } = load("components/ai-saju/shell/ai-saju-tabs.tsx", {
    "next/link": { default: (props) => createElement("a", props) },
    "@/lib/app-frame": load("lib/app-frame.ts"),
    "@/lib/site-path": sitePaths,
    "./use-ai-saju-bottom-chrome": { useAiSajuBottomChrome() {} },
  });

  const hidden = renderToStaticMarkup(
    createElement(AiSajuTabs, { pathname: "/ai-saju/pay/return" }),
  );
  assert.match(hidden, /<nav\b[^>]*data-pc-header-hidden=""/);

  for (const pathname of ["/ai-saju", "/ai-saju/chat", "/ai-saju/me"]) {
    const markup = renderToStaticMarkup(
      createElement(AiSajuTabs, { pathname }),
    );
    assert.equal(markup.includes("data-pc-header-hidden"), false, pathname);
  }
});

test("캐릭터 문구는 고객 최종안을 따르고 아바타 경로를 유지한다", () => {
  assert.equal(
    aiSajuCharacters.map((item) => item.key).join(","),
    "mago,seonnyeo,todak",
  );
  const mago = aiSajuCharacterByKey.mago;
  const seonnyeo = aiSajuCharacterByKey.seonnyeo;
  const todak = aiSajuCharacterByKey.todak;
  assert.equal(mago.name, "마고할머니");
  assert.equal(mago.cardRole, "신년운세 · AI 가상 상담사");
  assert.equal(
    mago.role,
    "신년운세 결과지 · 대화 · AI가 만든 가상 상담사예요. 사람 선생님이 아니에요.",
  );
  assert.deepEqual(mago.tags, ["인생총운", "신년운세", "가족운"]);
  assert.deepEqual(mago.chatTopics, ["인생총운", "신년운세·가족운"]);
  assert.equal(
    mago.voice,
    "아이고 야야, 결론부터 말해 주꾸마. 서두르지 말고 내 말 한번 들어 봐라.",
  );
  assert.equal(
    mago.productVoice,
    "2027년 니 한 해가 우째 흘러가는지, 결론부터 달마다 짚어 주꾸마.",
  );
  assert.equal(seonnyeo.name, "선녀보살");
  assert.equal(seonnyeo.cardRole, "연애·결혼 · AI 가상 상담사");
  assert.deepEqual(seonnyeo.tags, ["연애", "궁합", "재회"]);
  assert.deepEqual(seonnyeo.chatTopics, ["연애·궁합", "재회"]);
  assert.equal(seonnyeo.voice, "두 분은 물과 나무처럼 서로를 키우는 사이예요.");
  assert.equal(
    seonnyeo.productVoice,
    "인연은 물길처럼 때가 있어요. 어떤 사람과, 언제 이어지는지 차분히 살펴 드릴게요.",
  );
  assert.equal(todak.name, "토닥이(마음천사)");
  assert.equal(todak.cardRole, "대화 전용 · 고민 상담과 마음 위로");
  assert.equal(
    todak.role,
    "대화 전용 · AI가 만든 가상 상담사예요. 사람 선생님이 아니에요.",
  );
  assert.deepEqual(todak.tags, [
    "마음 위로",
    "인간관계",
    "직장 고민",
    "일상 고민",
  ]);
  assert.deepEqual(todak.chatTopics, ["마음 위로·인간관계", "직장·일상 고민"]);
  assert.equal(todak.voice, "많이 힘들었죠? 괜찮아요! 제가 다 들어 드릴게요.");
  assert.equal(
    todak.productNote,
    "첫 질문은 결론 한 줄까지 무료예요. 세 상담사 모두 대화 탭에서 만날 수 있어요.",
  );

  assert.equal(
    characterImageSrc("mago", "square"),
    "/images/ai-saju/mago-square.webp",
  );
  assert.equal(
    characterImageSrc("seonnyeo", "square"),
    "/images/ai-saju/seonnyeo-square.webp",
  );
  assert.equal(
    characterImageSrc("todak", "square"),
    "/images/ai-saju/todak-square.webp",
  );
  assert.equal(
    characterImageSrc("mago", "tall"),
    "/images/ai-saju/mago-tall.webp",
  );
  assert.equal(
    characterImageSrc("seonnyeo", "tall"),
    "/images/ai-saju/seonnyeo-tall.webp",
  );
  assert.equal(
    characterImageSrc("todak", "tall"),
    "/images/ai-saju/todak-tall.webp",
  );

  const avatar = read("components/ai-saju/shell/character-avatar.tsx");
  assert.match(avatar, /characterImageSrc\(characterKey, "square"\)/);
  assert.match(avatar, /mago: "50% 30%"/);
  assert.match(avatar, /seonnyeo: "50% 28%"/);
  assert.match(avatar, /todak: "50% 30%"/);
  assert.match(avatar, /characterAvatarScale\(characterKey\)/);
  assert.equal(characterAvatarScale("seonnyeo"), "scale(1.15)");
  assert.equal(characterAvatarScale("mago"), undefined);
  assert.equal(characterAvatarScale("todak"), undefined);
  assert.match(avatar, /priority\?: boolean/);
  const badge = read("components/ai-saju/shell/ai-badge.tsx");
  assert.match(badge, />\s*AI\s*</);
  const chat = read("app/(site)/ai-saju/chat/page.tsx");
  assert.match(chat, /characterImageSrc\(character\.key, "tall"\)/);
});
