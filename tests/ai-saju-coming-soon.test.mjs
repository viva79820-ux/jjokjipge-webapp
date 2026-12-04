import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = new URL("..", import.meta.url);
const read = (path) =>
  readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");
const ts = createRequire(import.meta.url)("typescript");

function load(file) {
  const cache = new Map();
  function resolveFile(name, parent) {
    const raw = name.startsWith("@/")
      ? new URL(`../${name.slice(2)}`, import.meta.url)
      : new URL(name, parent);
    const path = fileURLToPath(raw);
    const found = [path, `${path}.ts`, `${path}.tsx`].find((item) =>
      existsSync(item),
    );
    if (!found) throw new Error(`Missing module: ${name}`);
    return found;
  }
  function instantiate(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const compiled = ts.transpileModule(
      readFileSync(filename, "utf8").replace(/\r\n/g, "\n"),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
        },
      },
    ).outputText;
    const commonjs = { exports: {} };
    cache.set(filename, commonjs);
    const parent = new URL(`file:///${filename.replaceAll("\\", "/")}`);
    new Function("require", "exports", "module", compiled)(
      (name) => {
        if (name === "server-only") return {};
        if (name.startsWith(".") || name.startsWith("@/")) {
          return instantiate(resolveFile(name, parent));
        }
        throw new Error(`Unexpected dependency: ${name}`);
      },
      commonjs.exports,
      commonjs,
    );
    return commonjs.exports;
  }
  return instantiate(resolveFile(file, import.meta.url));
}

const childPages = [
  "app/(site)/ai-saju/chat/page.tsx",
  "app/(site)/ai-saju/me/page.tsx",
  "app/(site)/ai-saju/pay/return/page.tsx",
  "app/(site)/ai-saju/start/[slug]/page.tsx",
  "app/(site)/ai-saju/characters/[key]/page.tsx",
  "app/(site)/ai-saju/report/[orderId]/page.tsx",
];

test("스위치가 꺼진 /ai-saju는 준비 중 안내만 보여 준다", () => {
  const page = read("app/(site)/ai-saju/page.tsx");
  const soon = read("components/ai-saju/coming-soon.tsx");
  assert.match(
    page,
    /if \(!isAiSajuEnabled\(\)\) return <AiSajuComingSoon \/>/,
  );
  assert.ok(
    page.indexOf("if (!isAiSajuEnabled()) return <AiSajuComingSoon />") <
      page.indexOf("getAiSajuProducts()"),
  );
  assert.match(soon, /AI 사주는 준비 중이에요/);
  assert.match(
    soon,
    /더 정확한 사주 풀이를 준비하고 있어요\. 지금은 쪽집게천사 선생님과\s*전화상담으로 사주를 볼 수 있어요\./,
  );
  assert.match(soon, /href="\/consult"/);
  assert.match(soon, /전화상담 예약하기/);
  for (const absent of [
    "<form",
    "예시 결과",
    "태어난 시간",
    "성별",
    "양력",
    "음력",
    "요금",
    "동의",
    "input-form",
    "result-screen",
  ]) {
    assert.equal(soon.includes(absent), false, absent);
    assert.equal(page.includes(absent), false, `page ${absent}`);
  }
  assert.equal(
    existsSync(new URL("components/ai-saju/input-form.tsx", root)),
    false,
  );
  assert.equal(
    existsSync(new URL("components/ai-saju/result-screen.tsx", root)),
    false,
  );
});

test("스위치가 꺼지면 /ai-saju 아래 주소는 /ai-saju로 보낸다", () => {
  for (const file of childPages) {
    const source = read(file);
    assert.match(
      source,
      /if \(!isAiSajuEnabled\(\)\) redirect\("\/ai-saju"\)/,
      file,
    );
  }
  const result = read("app/(site)/ai-saju/result/page.tsx");
  assert.match(result, /redirect\("\/ai-saju"\)/);
  assert.equal(result.includes("AiSajuResult"), false);
  assert.equal(result.includes("result-screen"), false);
  const tabs = read("components/top-tabs.tsx");
  assert.match(tabs, /\["AI 사주", "\/ai-saju"\]/);
});

test("스위치가 켜지면 기존 AI 사주 홈을 유지한다", () => {
  const page = read("app/(site)/ai-saju/page.tsx");
  assert.match(page, /내 사주, 무료로 먼저 보기/);
  assert.match(page, /AI가 만든 가상 상담사입니다/);
  assert.match(page, /data-ai-saju-panel="home"/);
  assert.match(page, /getAiSajuProducts\(\)/);
  assert.match(page, /지금 준비 중인 풀이예요/);
  assert.match(read("lib/ai-saju/feature.ts"), /AI_SAJU_ENABLED === "1"/);
});

test("스위치가 꺼진 준비 중 화면은 검색에 올리지 않는다", () => {
  const page = read("app/(site)/ai-saju/page.tsx");
  const meta = page.slice(
    page.indexOf("export async function generateMetadata"),
    page.indexOf("export default"),
  );
  assert.match(meta, /if \(!isAiSajuEnabled\(\)\)/);
  assert.match(meta, /robots:\s*\{\s*index:\s*false,\s*follow:\s*false\s*\}/);
  const enabled = meta.slice(meta.lastIndexOf("return {"));
  assert.match(
    enabled,
    /return \{ title: `AI 사주 \| \$\{siteConfig\.name\}` \}/,
  );
  assert.equal(enabled.includes("robots"), false);
});

test("사이트맵은 스위치가 켜지면 /ai-saju만 담고 꺼지면 뺀다", () => {
  const sitemap = load("../lib/sitemap/entries.ts");
  const sample = [
    { url: "https://angelsaju.com/" },
    { url: "https://angelsaju.com/ai-saju" },
    { url: "https://angelsaju.com/ai-saju/" },
    { url: "https://angelsaju.com/ai-saju/start/newyear" },
    { url: "https://angelsaju.com/ai-saju/chat" },
    { url: "https://angelsaju.com/ai-saju/me" },
    { url: "https://angelsaju.com/ai-saju/report/sample" },
    { url: "https://angelsaju.com/ai-saju/characters/mago" },
    { url: "https://angelsaju.com/ai-saju/result" },
    { url: "https://angelsaju.com/ai-saju-extra" },
    { url: "https://angelsaju.com/consult" },
  ];
  const enabled = sitemap
    .withoutDisabledAiSajuUrls(sample, true)
    .map((item) => item.url);
  assert.equal(
    enabled.filter((url) => new URL(url).pathname === "/ai-saju").length,
    1,
  );
  assert.equal(enabled.includes("https://angelsaju.com/ai-saju"), true);
  assert.equal(
    enabled.some((url) => new URL(url).pathname.startsWith("/ai-saju/")),
    false,
  );
  assert.equal(enabled.includes("https://angelsaju.com/ai-saju-extra"), true);
  assert.deepEqual(
    sitemap.withoutDisabledAiSajuUrls(sample, false).map((item) => item.url),
    [
      "https://angelsaju.com/",
      "https://angelsaju.com/ai-saju-extra",
      "https://angelsaju.com/consult",
    ],
  );
  const built = sitemap.buildSitemap();
  const off = sitemap
    .withoutDisabledAiSajuUrls(built, false)
    .map((item) => item.url);
  assert.equal(
    off.some((url) => {
      const pathname = new URL(url).pathname;
      return pathname === "/ai-saju" || pathname.startsWith("/ai-saju/");
    }),
    false,
  );
  const on = sitemap
    .withoutDisabledAiSajuUrls(built, true)
    .map((item) => item.url);
  assert.equal(on.includes("https://angelsaju.com/ai-saju"), true);
  assert.equal(
    on.some((url) => new URL(url).pathname.startsWith("/ai-saju/")),
    false,
  );
  const entriesSource = read("lib/sitemap/entries.ts");
  assert.match(
    entriesSource,
    /대화 탭\(\/ai-saju\/chat\)은 2027-01-31 공식 오픈이라 사이트맵에 넣지 않는다\./,
  );
  const route = read("app/sitemap.ts");
  assert.match(route, /withoutDisabledAiSajuUrls\(/);
  assert.match(route, /isAiSajuEnabled\(\)/);
  assert.equal(route.includes("export const dynamic"), false);
});
