import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root));
const ts = createRequire(import.meta.url)("typescript");

function load(file) {
  const exports = {};
  new Function(
    "require",
    "exports",
    ts.transpileModule(read(file).toString("utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
  )((name) => {
    if (name === "@/lib/site-origin") return load("lib/site-origin.ts");
    throw new Error(`unexpected import: ${name}`);
  }, exports);
  return exports;
}

test("robots.txt는 관리자, 마이페이지, API, 인증, 장바구니, 주문 조회를 막는다", () => {
  const source = read("app/robots.ts").toString("utf8");
  assert.equal(source.includes("export const dynamic"), false);
  assert.equal(source.includes("export const revalidate"), false);
  assert.match(source, /sitemap:\s*`\$\{productionOrigin\}\/sitemap\.xml`/);
  const robots = load("app/robots.ts").default();
  assert.deepEqual(robots, {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/admin",
        "/mypage",
        "/api",
        "/auth",
        "/shop/cart",
        "/shop/order/lookup",
        "/ai-saju/me",
        "/ai-saju/report",
        "/ai-saju/pay",
        "/ai-saju/chat/",
      ],
    },
    sitemap: "https://angelsaju.com/sitemap.xml",
  });
});

test("AI 사주 개인 경로만 크롤링을 막고 공개 목록은 열어 둔다", () => {
  const { rules } = load("app/robots.ts").default();
  const blocked = (path) =>
    rules.disallow.some((prefix) => path.startsWith(prefix));
  for (const path of [
    "/ai-saju/me",
    "/ai-saju/report/order-id",
    "/ai-saju/pay/return",
    "/ai-saju/chat/orders/order-id",
    "/ai-saju/chat/history",
    "/ai-saju/chat/history/passes",
    "/ai-saju/chat/mago",
    "/ai-saju/chat/pay/return",
  ]) {
    assert.ok(blocked(path), path);
  }
  for (const path of [
    "/ai-saju",
    "/ai-saju/chat",
    "/ai-saju/characters/mago",
    "/ai-saju/start/newyear",
  ]) {
    assert.ok(!blocked(path), path);
  }
});

test("클래스 분야 필터는 이름이 있는 그룹이다", () => {
  const source = read("components/classes/class-tabs.tsx").toString("utf8");
  assert.match(source, /role="group"\s+aria-label="분야"/);
});

test("앱 아이콘은 브랜드 로고로 만든 ico와 png다", () => {
  const ico = read("app/favicon.ico");
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 3);
  const png = read("app/icon.png");
  const apple = read("app/apple-icon.png");
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(apple.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(png.readUInt32BE(16), 192);
  assert.equal(png.readUInt32BE(20), 192);
  assert.equal(apple.readUInt32BE(16), 180);
  assert.equal(apple.readUInt32BE(20), 180);
  for (let index = 0; index < 3; index += 1) {
    const at = 6 + index * 16;
    const size = ico.readUInt32LE(at + 8);
    const offset = ico.readUInt32LE(at + 12);
    const png = ico.subarray(offset, offset + size);
    assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.equal(png[25], 6);
    assert.equal(size > 8, true);
  }
});
