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

function aiMetadata(path, fixtures) {
  return loadMetadata(`(site)/ai-saju/${path}`, {
    "react": { cache: (fn) => fn },
    "next/server": { connection: async () => {} },
    "@/components/ai-saju/shell/characters": {
      aiSajuCharacters: [],
      aiSajuCharacterByKey: { dosa: { fieldTags: ["정통사주"] } },
      characterImageSrc: () => "",
    },
    "@/components/ai-saju/characters/intro-only-characters": {
      introOnlyCharacters: {
        cheongnam: { dutyLine: "사주와 타로", fieldTags: ["사주"] },
        dasibom: { fieldTags: ["재회"] },
      },
      isIntroOnlyCharacterKey: (key) => key === "cheongnam",
    },
    ...fixtures,
  });
}

const aiEnabled = {
  isAiSajuEnabled: () => true,
  isAiSajuChatEnabled: () => true,
};
const aiNames = {
  isSajuCharacterKey: () => true,
  getSajuCharacterNames: async () => ({ cheongnam: "변경한 상담사 이름" }),
};
const noindex = { index: false, follow: false };

test("AI 사주 공개 화면은 각자 제목, 설명, 운영 대표 주소와 공유 정보를 담는다", async () => {
  const fixtures = {
    "@/lib/ai-saju/feature": aiEnabled,
    "@/lib/ai-saju/character-names": aiNames,
    "@/lib/ai-saju/product-detail": {
      getAiSajuProduct: async () => ({
        slug: "newyear",
        displayName: "2027년 신년운세",
        characterKey: "cheongnam",
        summary: "기존 상품 소개",
      }),
    },
  };
  const base = loadMetadata("layout.tsx").metadata;
  for (const [file, params, path, name, description] of [
    ["page.tsx", {}, "/ai-saju", "AI 사주", "사주 네 기둥과 오행 풀이"],
    [
      "characters/[key]/page.tsx",
      { key: "cheongnam" },
      "/ai-saju/characters/cheongnam",
      "변경한 상담사 이름",
      "사주와 타로",
    ],
    [
      "start/[slug]/page.tsx",
      { slug: "newyear" },
      "/ai-saju/start/newyear",
      "2027년 신년운세",
      "변경한 상담사 이름 · 기존 상품 소개",
    ],
    [
      "chat/page.tsx",
      {},
      "/ai-saju/chat",
      "AI 사주 대화",
      "AI가 만든 가상 상담사",
    ],
  ]) {
    const { generateMetadata } = aiMetadata(file, fixtures);
    const metadata = await generateMetadata(
      { params: Promise.resolve(params) },
      Promise.resolve(base),
    );
    assert.equal(metadata.title, `${name} | ${siteConfig.name}`);
    assert.ok(metadata.description.includes(description));
    assert.equal(metadata.alternates.canonical, path);
    assert.equal(metadata.openGraph.url, path);
    assert.equal(metadata.openGraph.title, metadata.title);
    assert.equal(metadata.openGraph.description, metadata.description);
    assert.deepEqual(metadata.openGraph.images, base.openGraph.images);
    assert.equal(metadata.robots, undefined);
  }
});

test("AI 사주 개인 화면과 공개 전 화면에는 noindex가 있다", async () => {
  for (const file of [
    "me/page.tsx",
    "report/[orderId]/page.tsx",
    "pay/return/page.tsx",
    "chat/orders/layout.tsx",
    "chat/history/page.tsx",
    "chat/history/passes/page.tsx",
    "chat/pay/return/page.tsx",
  ]) {
    assert.deepEqual(aiMetadata(file).metadata.robots, noindex, file);
  }
  const room = aiMetadata("chat/[character]/page.tsx", {
    "@/lib/ai-saju/feature": aiEnabled,
    "@/lib/ai-saju/character-names": aiNames,
    "@/lib/ai-saju/chat/character-key": { isSajuChatCharacterKey: () => true },
  });
  const props = { params: Promise.resolve({ character: "cheongnam" }) };
  assert.deepEqual((await room.generateMetadata(props)).robots, noindex);

  for (const [file, enabled] of [
    ["page.tsx", false],
    ["characters/[key]/page.tsx", false],
    ["start/[slug]/page.tsx", false],
    ["chat/page.tsx", true],
  ]) {
    const { generateMetadata } = aiMetadata(file, {
      "@/lib/ai-saju/feature": {
        isAiSajuEnabled: () => enabled,
        isAiSajuChatEnabled: () => false,
      },
    });
    const metadata = await generateMetadata({}, Promise.resolve({}));
    assert.deepEqual(metadata.robots, noindex, file);
  }
});
