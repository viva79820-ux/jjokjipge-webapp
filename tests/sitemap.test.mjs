import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

function loadTree(specifier, fixtures = {}) {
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
    const compiled = ts.transpileModule(readFileSync(filename, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    const commonjs = { exports: {} };
    cache.set(filename, commonjs);
    const parent = new URL(`file:///${filename.replaceAll("\\", "/")}`);
    new Function("require", "exports", "module", "process", compiled)(
      (name) => {
        if (Object.hasOwn(fixtures, name)) return fixtures[name];
        if (name === "server-only") return {};
        if (name.startsWith(".") || name.startsWith("@/")) {
          return instantiate(resolveFile(name, parent));
        }
        throw new Error(`Unexpected dependency: ${name}`);
      },
      commonjs.exports,
      commonjs,
      fixtures.process ?? process,
    );
    return commonjs.exports;
  }
  return instantiate(resolveFile(specifier, import.meta.url));
}

const entries = loadTree("../lib/sitemap/entries.ts");
const origin = "https://angelsaju.com";
const productId = "10000000-0000-4000-8000-000000000001";
const hiddenProductId = "10000000-0000-4000-8000-000000000002";
const classId = "20000000-0000-4000-8000-000000000003";
const hiddenClassId = "20000000-0000-4000-8000-000000000004";
const lectureId = "30000000-0000-4000-8000-000000000005";
const hiddenLectureId = "30000000-0000-4000-8000-000000000006";
const noticeId = "40000000-0000-4000-8000-000000000007";
const hiddenNoticeId = "40000000-0000-4000-8000-000000000008";

const staticUrls = [
  `${origin}/`,
  `${origin}/consult`,
  `${origin}/class`,
  `${origin}/stores`,
  `${origin}/shop`,
  `${origin}/contents`,
  `${origin}/reviews`,
  `${origin}/support`,
  `${origin}/notices`,
  `${origin}/terms`,
  `${origin}/privacy`,
  `${origin}/refund-policy`,
];

const excludedUrls = [
  `${origin}/admin`,
  `${origin}/admin/orders`,
  `${origin}/mypage`,
  `${origin}/mypage/orders`,
  `${origin}/api`,
  `${origin}/api/reservations`,
  `${origin}/auth`,
  `${origin}/auth/confirm`,
  `${origin}/login`,
  `${origin}/signup`,
  `${origin}/booking`,
  `${origin}/booking/lookup`,
  `${origin}/consult/public-counselor/book`,
  `${origin}/shop/cart`,
  `${origin}/shop/order`,
  `${origin}/shop/order/lookup`,
];

function urlsOf(rows) {
  return rows.map((row) => row.url);
}

const listed = {
  counselors: [
    { id: "public-counselor" },
    { id: "hidden-counselor", is_active: false },
    { id: "pending-counselor", approval_status: "pending" },
    { id: "Bad Slug" },
  ],
  products: [
    { id: productId },
    { id: hiddenProductId, is_published: false },
    { id: "not-a-product" },
  ],
  classes: [
    { id: classId, is_published: true },
    { id: hiddenClassId, is_published: false },
  ],
  lectures: [{ id: lectureId }, { id: hiddenLectureId, is_published: false }],
  notices: [
    { id: noticeId, is_published: true },
    { id: hiddenNoticeId, is_published: false },
  ],
};

test("사이트맵은 공개 정적 주소와 공개 상세 주소만 담는다", () => {
  const urls = urlsOf(entries.buildSitemap(listed));
  for (const url of staticUrls) assert.equal(urls.includes(url), true);
  assert.equal(urls.includes(`${origin}/consult/public-counselor`), true);
  assert.equal(urls.includes(`${origin}/shop/${productId}`), true);
  assert.equal(urls.includes(`${origin}/class/${classId}`), true);
  assert.equal(urls.includes(`${origin}/class/lectures/${lectureId}`), true);
  assert.equal(urls.includes(`${origin}/notices/${noticeId}`), true);
  assert.equal(
    urls.every((url) => url.startsWith(`${origin}/`)),
    true,
  );
  assert.equal(new Set(urls).size, urls.length);
});

test("사이트맵에 비공개 화면과 비공개 항목은 없다", () => {
  const urls = urlsOf(entries.buildSitemap(listed));
  for (const url of excludedUrls) assert.equal(urls.includes(url), false);
  assert.equal(urls.includes(`${origin}/consult/hidden-counselor`), false);
  assert.equal(urls.includes(`${origin}/consult/pending-counselor`), false);
  assert.equal(urls.includes(`${origin}/shop/${hiddenProductId}`), false);
  assert.equal(urls.includes(`${origin}/class/${hiddenClassId}`), false);
  assert.equal(
    urls.includes(`${origin}/class/lectures/${hiddenLectureId}`),
    false,
  );
  assert.equal(urls.includes(`${origin}/notices/${hiddenNoticeId}`), false);
  assert.equal(
    urls.some((url) => url.startsWith(`${origin}/contents/`)),
    false,
  );
});

test("조회가 실패하면 정적 주소만 내보낸다", async () => {
  const urls = urlsOf(
    await entries.sitemapEntries(async () => {
      throw new Error("조회 실패");
    }),
  );
  assert.deepEqual(urls, staticUrls);
});

test("AI 사주 사이트맵은 두 스위치와 판매 중인 상품을 따른다", async () => {
  const env = {};
  let productReads = 0;
  const empty = async () => ({ data: [], count: 0 });
  const sitemap = loadTree("../app/sitemap.ts", {
    "next/cache": { cacheLife() {} },
    process: { env },
    "@/lib/ai-saju/character-names": { sajuCharacterKeys: ["mago", "todak"] },
    "@/lib/ai-saju/products": {
      async getAiSajuProducts() {
        productReads += 1;
        return [{ slug: "newyear" }];
      },
    },
    "@/lib/classes/data": { publicClassList: empty },
    "@/lib/data/counselors": { listPublicCounselors: async () => [] },
    "@/lib/lectures/public": { listPublicLectures: async () => [] },
    "@/lib/notices/data": { noticeList: empty },
    "@/lib/products/data": { publicProductList: empty },
  }).default;
  const publicPaths = [
    "/ai-saju",
    "/ai-saju/characters/mago",
    "/ai-saju/characters/todak",
    "/ai-saju/start/newyear",
  ];

  for (const [enabled, chatEnabled, expected] of [
    ["0", "0", []],
    ["0", "1", []],
    ["1", "0", publicPaths],
    ["1", "1", [...publicPaths, "/ai-saju/chat"]],
  ]) {
    env.AI_SAJU_ENABLED = enabled;
    env.AI_SAJU_CHAT_ENABLED = chatEnabled;
    const urls = urlsOf(await sitemap());
    assert.deepEqual(
      urls.filter((url) => url.startsWith(`${origin}/ai-saju`)).sort(),
      expected.map((path) => `${origin}${path}`).sort(),
    );
  }
  assert.equal(productReads, 2);
});

test("사이트맵 조회는 공개 목록 함수를 캐시하고 구간 설정을 쓰지 않는다", () => {
  const sitemap = read("../app/sitemap.ts");
  const load = read("../lib/sitemap/load.ts");
  const counselors = read("../lib/data/counselors.ts");
  const entriesSource = read("../lib/sitemap/entries.ts");
  assert.equal(sitemap.includes("export const dynamic"), false);
  assert.equal(sitemap.includes("export const revalidate"), false);
  assert.equal(sitemap.includes("export const instant"), false);
  assert.match(sitemap, /sitemapEntries\(loadPublicSitemap\)/);
  assert.match(sitemap, /withoutDisabledAiSajuUrls\(/);
  assert.match(sitemap, /isAiSajuEnabled\(\)/);
  assert.match(entriesSource, /return buildSitemap\(\{ failed: true \}\)/);
  assert.match(load, /"use cache"/);
  assert.match(load, /cacheLife\("hours"\)/);
  assert.equal(load.includes("connection("), false);
  assert.match(load, /listPublicCounselors\(/);
  assert.match(load, /publicProductList\(page, ""\)/);
  assert.match(load, /publicClassList\(page, ""\)/);
  assert.match(load, /listPublicLectures\(""\)/);
  assert.match(load, /noticeList\(page, "", false\)/);
  assert.match(counselors, /export async function listPublicCounselors/);
  assert.match(counselors, /return listPublicCounselors\(\)/);
  assert.equal(entries.staticSitemapPaths.length, staticUrls.length);
});
