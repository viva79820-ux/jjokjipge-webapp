import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
    ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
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

const { hidesSharedSiteChrome, isCounselorDetailPath } = load(
  "../lib/site-path.ts",
);

test("상담사 상세는 공통 헤더와 하단 탭을 숨기고 옛 예시 결과는 숨기지 않는다", () => {
  assert.equal(hidesSharedSiteChrome("/ai-saju/result"), false);
  assert.equal(hidesSharedSiteChrome("/ai-saju"), false);
  assert.equal(hidesSharedSiteChrome("/consult/gayeon"), true);
  assert.equal(hidesSharedSiteChrome("/consult"), false);
  assert.equal(isCounselorDetailPath("/consult/gayeon"), true);

  const chrome = read("components/site-chrome.tsx");
  assert.equal(chrome.split("hidesSharedSiteChrome").length - 1, 3);
  assert.equal(chrome.includes("isCounselorDetailPath"), false);
  assert.equal(chrome.includes("isAiSajuResultPath"), false);
});

test("스위치가 꺼지면 준비 중 안내이고 켜지면 새 안내 화면이다", () => {
  const page = read("app/(site)/ai-saju/page.tsx");
  const soon = read("components/ai-saju/coming-soon.tsx");
  const feature = read("lib/ai-saju/feature.ts");
  assert.match(feature, /process\.env\.AI_SAJU_ENABLED === "1"/);
  assert.match(
    page,
    /if \(!isAiSajuEnabled\(\)\) return <AiSajuComingSoon \/>/,
  );
  assert.match(soon, /AI 사주는 준비 중이에요/);
  assert.match(soon, /href="\/consult"/);
  assert.equal(soon.includes("예시 결과"), false);
  assert.match(page, /내 사주, 무료로 먼저 보기/);
  assert.match(page, /AI가 만든 가상 상담사입니다/);
  assert.match(page, /href="\/consult"/);
  assert.match(page, /getAiSajuProducts\(\)/);
  assert.match(page, /지금 준비 중인 풀이예요/);
  assert.equal(page.includes("searchParams"), false);
  assert.equal(page.includes("<form"), false);
  assert.match(
    read("app/(site)/ai-saju/result/page.tsx"),
    /redirect\("\/ai-saju"\)/,
  );
});
