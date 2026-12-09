import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const siteConfig = {
  name: "쪽집게천사 운세통",
  representativeCounselorId: "rep",
};
const productionOrigin = "https://angelsaju.com";
const productImage = "https://fixture.invalid/product.jpg";

function loadMetadata(file, fixtures = {}) {
  const source = readFileSync(
    new URL(`../app/${file}`, import.meta.url),
    "utf8",
  );
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const exports = {};
  new Function("require", "exports", compiled)((name) => {
    if (name === "next/font/local") return { default: () => ({}) };
    if (name === "@/lib/site-config") return { siteConfig };
    if (name === "@/lib/site-origin") return { productionOrigin };
    return fixtures[name] || {};
  }, exports);
  return exports;
}

function checkDescription(description) {
  assert.ok(description.length >= 80 && description.length <= 120, description);
}

test("공개 목록과 약관은 화면별 설명과 대표 주소를 사용한다", () => {
  const descriptions = new Set();
  for (const path of [
    "/",
    "/consult",
    "/class",
    "/shop",
    "/notices",
    "/privacy",
    "/terms",
    "/refund-policy",
  ]) {
    const { metadata } = loadMetadata(
      `(site)${path === "/" ? "" : path}/page.tsx`,
    );
    assert.equal(metadata.alternates.canonical, path);
    checkDescription(metadata.description);
    descriptions.add(metadata.description);
  }
  assert.equal(descriptions.size, 8);
});

test("공유 기본값은 운영 주소, 한국어, 기존 매장 사진을 사용한다", () => {
  const { metadata } = loadMetadata("layout.tsx");
  assert.equal(metadata.metadataBase.origin, productionOrigin);
  assert.equal(metadata.openGraph.siteName, siteConfig.name);
  assert.equal(metadata.openGraph.locale, "ko_KR");
  assert.equal(metadata.openGraph.type, "website");
  assert.equal(metadata.openGraph.images[0].url, "/images/brand/interior.jpg");
  assert.equal(metadata.twitter.card, "summary_large_image");
});

test("상담사와 공지 상세는 이름 또는 제목과 대표 주소를 담는다", async () => {
  const props = { params: Promise.resolve({ id: "entry" }) };
  const counselor = loadMetadata("(site)/consult/[id]/page.tsx", {
    "@/lib/data/counselors": { getCounselor: async () => ({ id: "rep" }) },
  });
  const notice = loadMetadata("(site)/notices/[id]/page.tsx", {
    "@/lib/notices/data": {
      noticeDetail: async () => ({ id: "entry", title: "안내" }),
    },
  });
  for (const [module, name, path] of [
    [counselor, "청남 선생님", "/consult/rep"],
    [notice, "안내", "/notices/entry"],
  ]) {
    const metadata = await module.generateMetadata(props);
    assert.equal(metadata.title, `${name} | ${siteConfig.name}`);
    assert.ok(metadata.description.includes(name));
    checkDescription(metadata.description);
    assert.equal(metadata.alternates.canonical, path);
  }
});

test("상품 상세는 상품 사진이 있을 때 공유 이미지를 덮어쓴다", async () => {
  const row = {
    id: "entry",
    name: "부적",
    image_path: "photo",
    image_alt: "상품 사진",
  };
  const { generateMetadata } = loadMetadata("(site)/shop/[id]/page.tsx", {
    "next/server": { connection: async () => {} },
    "@/lib/products/data": { publicProductDetail: async () => row },
    "@/lib/products/rules": { publicImageUrl: (path) => path && productImage },
  });
  const parent = Promise.resolve(loadMetadata("layout.tsx").metadata);
  const props = { params: Promise.resolve({ id: row.id }) };
  const metadata = await generateMetadata(props, parent);
  assert.equal(metadata.title, `${row.name} | ${siteConfig.name}`);
  assert.ok(metadata.description.includes(row.name));
  checkDescription(metadata.description);
  assert.equal(metadata.alternates.canonical, "/shop/entry");
  assert.equal(metadata.openGraph.siteName, siteConfig.name);
  assert.equal(metadata.openGraph.locale, "ko_KR");
  assert.deepEqual(metadata.openGraph.images, [
    { url: productImage, alt: row.image_alt },
  ]);
  row.image_path = null;
  assert.equal((await generateMetadata(props, parent)).openGraph, undefined);
});

test("장바구니는 검색 색인을 막는다", () => {
  const { metadata } = loadMetadata("(site)/shop/cart/page.tsx");
  assert.equal(metadata.robots.index, false);
});
