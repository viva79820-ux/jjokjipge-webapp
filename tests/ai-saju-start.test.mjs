import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const root = new URL("..", import.meta.url);
const read = (path) =>
  readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");

function load(specifier, adapters = {}) {
  const cache = new Map();
  function resolveFile(name, parent) {
    const raw = name.startsWith("@/")
      ? new URL(`../${name.slice(2)}`, import.meta.url)
      : new URL(name, parent);
    const path = fileURLToPath(raw);
    if (existsSync(path) && statSync(path).isDirectory()) {
      const index = ["index.ts", "index.tsx", "index.js"]
        .map((item) => join(path, item))
        .find((item) => existsSync(item));
      if (index) return index;
    }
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
    new Function("require", "exports", "module", compiled)(
      (name) => {
        if (name in adapters) return adapters[name];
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
  return instantiate(resolveFile(specifier, import.meta.url));
}

function exportedFunction(source, name) {
  const match = source.match(
    new RegExp(`export function ${name}[\\s\\S]*?\\n\\}`),
  );
  assert.ok(match, name);
  const compiled = ts.transpileModule(match[0], {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const commonjs = { exports: {} };
  new Function("exports", compiled)(commonjs.exports);
  return commonjs.exports[name];
}

const productId = "20000000-0000-4000-8000-000000000001";
const calls = [];
const lives = [];
const tags = [];
let rows = [];
let queryError = null;

function createPublicClient() {
  return {
    from(table) {
      const query = { table, filters: [] };
      calls.push(query);
      const api = {
        select(columns) {
          query.columns = columns;
          return api;
        },
        eq(column, value) {
          query.filters.push([column, value]);
          return api;
        },
        maybeSingle() {
          if (queryError) {
            return Promise.resolve({ data: null, error: queryError });
          }
          const slug = query.filters.find((item) => item[0] === "slug")?.[1];
          const visible = query.filters.some(
            (item) => item[0] === "is_visible" && item[1] === true,
          );
          const row = rows.find(
            (item) => item.slug === slug && item.is_visible === true,
          );
          return Promise.resolve({
            data: visible ? (row ?? null) : null,
            error: null,
          });
        },
      };
      return api;
    },
  };
}

const { aiSajuDisplayName, getAiSajuProduct } = load(
  "../lib/ai-saju/product-detail.ts",
  {
    "server-only": {},
    "next/cache": {
      cacheLife(profile) {
        lives.push(profile);
      },
      cacheTag(...args) {
        tags.push(args);
      },
    },
    "@/lib/supabase/public": { createPublicClient },
  },
);

function visibleRow(overrides = {}) {
  return {
    id: productId,
    slug: "newyear",
    name: "신년 종합운",
    character_key: "mago",
    summary: "한 해 흐름",
    list_price: 89000,
    price: 39800,
    toc: ["달마다의 흐름", "재물과 소비"],
    sort_order: 2,
    is_visible: true,
    ...overrides,
  };
}

test("신년 표시 이름은 10월 1일부터 다음 해다", () => {
  const october = new Date("2026-10-01T00:00:00+09:00");
  const september = new Date("2026-09-30T23:59:00+09:00");
  assert.equal(
    aiSajuDisplayName("newyear", "신년 종합운", october),
    "2027년 신년 종합운",
  );
  assert.equal(
    aiSajuDisplayName("newyear", "신년운세", september),
    "2026년 신년운세",
  );
  assert.equal(
    aiSajuDisplayName(
      "love-marriage",
      "연애·결혼 사주",
      new Date("2026-12-03T12:00:00+09:00"),
    ),
    "연애·결혼 사주",
  );
});

test("보이는 상품만 읽고 숨기거나 없으면 null이다", async () => {
  rows = [visibleRow()];
  queryError = null;
  calls.length = 0;
  const product = await getAiSajuProduct("newyear");
  assert.deepEqual(product, {
    id: productId,
    slug: "newyear",
    name: "신년 종합운",
    displayName: aiSajuDisplayName("newyear", "신년 종합운"),
    characterKey: "mago",
    summary: "한 해 흐름",
    listPrice: 89000,
    price: 39800,
    toc: ["달마다의 흐름", "재물과 소비"],
    sortOrder: 2,
  });
  assert.deepEqual(calls[0].filters, [
    ["slug", "newyear"],
    ["is_visible", true],
  ]);
  assert.equal(lives.at(-1), "hours");
  assert.deepEqual(tags.at(-1), ["saju-products", "saju-product:newyear"]);

  rows = [visibleRow({ is_visible: false })];
  assert.equal(await getAiSajuProduct("newyear"), null);
  rows = [];
  assert.equal(await getAiSajuProduct("love-marriage"), null);
  const before = calls.length;
  assert.equal(await getAiSajuProduct("신년"), null);
  assert.equal(await getAiSajuProduct(""), null);
  assert.equal(calls.length, before);

  rows = [
    visibleRow({
      slug: "love-marriage",
      name: "연애·결혼 사주",
      character_key: "seonnyeo",
      list_price: null,
      sort_order: 1,
    }),
  ];
  const love = await getAiSajuProduct("love-marriage");
  assert.equal(love.displayName, "연애·결혼 사주");
  assert.equal(love.listPrice, null);
  assert.equal(love.characterKey, "seonnyeo");

  queryError = { message: "secret database detail" };
  await assert.rejects(
    () => getAiSajuProduct("newyear"),
    /AI 사주 상품을 불러오지 못했습니다/,
  );
  queryError = null;

  const source = read("lib/ai-saju/product-detail.ts");
  assert.match(source, /import "server-only"/);
  assert.match(source, /"use cache"/);
  assert.match(source, /cacheLife\("hours"\)/);
  assert.match(source, /createPublicClient\(\)/);
  assert.match(source, /\.eq\("slug", slug\)/);
  assert.match(source, /\.eq\("is_visible", true\)/);
});

test("공개 정통 종합사주를 쪽집게도사 결과지 상품으로 읽는다", async () => {
  const row = visibleRow({
    slug: "traditional-saju",
    name: "정통 종합사주",
    character_key: "dosa",
    list_price: null,
    price: 1000,
  });
  rows = [row];
  const product = await getAiSajuProduct(row.slug);
  assert.equal(product.slug, row.slug);
  assert.equal(product.displayName, row.name);
  assert.equal(product.characterKey, "dosa");
  assert.equal(product.price, row.price);
  rows = [{ ...row, is_visible: false }];
  assert.equal(await getAiSajuProduct(row.slug), null);
});

test("시작 페이지는 스위치와 상품 유무로 이동한다", () => {
  const page = read("app/(site)/ai-saju/start/[slug]/page.tsx");
  assert.match(page, /params: Promise<\{ slug: string \}>/);
  assert.match(page, /await connection\(\)/);
  assert.match(page, /if \(!isAiSajuEnabled\(\)\) redirect\("\/ai-saju"\)/);
  assert.match(page, /if \(!product\) notFound\(\)/);
  assert.match(page, /<Suspense/);
  assert.match(
    page,
    /<StartFlow\s+product=\{product\}\s+characterName=\{names\[product.characterKey\]\}/,
  );
  assert.equal(page.includes("export const dynamic"), false);
  assert.equal(page.includes("export const revalidate"), false);
  assert.equal(page.includes("export const runtime"), false);
  assert.equal(page.includes("searchParams"), false);
});

test("입력값과 결과를 주소나 저장소에 넣지 않는다", () => {
  const dir = fileURLToPath(
    new URL("../components/ai-saju/start/", import.meta.url),
  );
  const files = readdirSync(dir).filter((name) => name.endsWith(".tsx"));
  assert.ok(files.length >= 4);
  for (const name of files) {
    const source = read(`components/ai-saju/start/${name}`);
    assert.equal(source.includes("localStorage"), false, name);
    assert.equal(source.includes("sessionStorage"), false, name);
    assert.equal(source.includes("document.cookie"), false, name);
    assert.equal(source.includes("searchParams"), false, name);
    assert.equal(source.includes("router.push"), false, name);
    assert.equal(source.includes("예시 화면"), false, name);
  }
});

test("미리보기 폼 이름은 서버 액션과 같다", () => {
  const preview = read("lib/ai-saju/preview-calculation.ts");
  const block = preview.match(/const formFields = \[([\s\S]*?)\] as const/);
  assert.ok(block);
  const fields = [...block[1].matchAll(/"([^"]+)"/g)].map((item) => item[1]);
  assert.deepEqual(fields, [
    "productSlug",
    "calendar",
    "year",
    "month",
    "day",
    "leapMonth",
    "timeUnknown",
    "hour",
    "minute",
    "gender",
    "consent",
  ]);
  const input = read("components/ai-saju/start/input-step.tsx");
  for (const field of fields) {
    assert.match(input, new RegExp(`name="${field}"`));
  }
  assert.match(input, /\["solar", "양력"\]/);
  assert.match(input, /\["lunar", "음력"\]/);
  assert.match(input, /\["female", "여성"\]/);
  assert.match(input, /\["male", "남성"\]/);
  assert.match(input, /value=\{value\}/);
  assert.match(input, /disabled=\{pending\}/);
});

test("윤달과 절입일 안내와 가격은 조건이 있을 때만 보인다", () => {
  const input = read("components/ai-saju/start/input-step.tsx");
  const preview = read("components/ai-saju/start/preview-step.tsx");
  const showsLeapMonth = exportedFunction(input, "showsLeapMonth");
  const showsTermDayNotice = exportedFunction(preview, "showsTermDayNotice");
  const salePriceLabel = exportedFunction(preview, "salePriceLabel");
  const listPriceLabel = exportedFunction(preview, "listPriceLabel");
  assert.equal(showsLeapMonth("lunar"), true);
  assert.equal(showsLeapMonth("solar"), false);
  assert.match(input, /showsLeapMonth\(birthForm\.calendar\)/);
  assert.match(input, /\{leapMonthVisible \?/);
  assert.equal(showsTermDayNotice(true), true);
  assert.equal(showsTermDayNotice(false), false);
  assert.match(preview, /showsTermDayNotice\(preview\.termDayNotice\) \?/);
  assert.equal(salePriceLabel(39800), "39,800원");
  assert.equal(listPriceLabel(89000), "89,000원");
  assert.equal(listPriceLabel(null), null);
  assert.match(preview, /\{listPrice \? \([\s\S]*?<s/);
  const flow = read("components/ai-saju/start/start-flow.tsx");
  assert.match(flow, /product=\{product\}/);
  assert.match(flow, /birthForm=\{birthForm\}/);
  assert.match(flow, /preview=\{preview\}/);
  assert.match(flow, /다시 입력/);
});
