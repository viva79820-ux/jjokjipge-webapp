import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = new URL("..", import.meta.url);
const require = createRequire(import.meta.url);
const read = (path) =>
  readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");
const ts = require("typescript");

function load(file, adapters = {}) {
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
    if (cache.has(filename)) return cache.get(filename);
    const compiled = ts.transpileModule(readFileSync(filename, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    }).outputText;
    const exports = {};
    cache.set(filename, exports);
    const parent = new URL(`file:///${filename.replaceAll("\\", "/")}`);
    new Function("require", "exports", compiled)((name) => {
      if (Object.hasOwn(adapters, name)) return adapters[name];
      if (name.startsWith(".") || name.startsWith("@/")) {
        return instantiate(resolveFile(name, parent));
      }
      assert.fail(name);
    }, exports);
    return exports;
  }

  return instantiate(fileURLToPath(new URL(file, root)));
}

const orderData = load("lib/ai-saju/order-data.ts", { "server-only": {} });

function query(result) {
  const state = { filters: [], orders: [] };
  const api = {
    select() {
      return api;
    },
    eq(column, value) {
      state.filters.push([column, value]);
      return api;
    },
    order(column, options) {
      state.orders.push([column, options?.ascending]);
      return api;
    },
    then(resolve, reject) {
      return Promise.resolve(result).then(resolve, reject);
    },
  };
  return { api, state };
}

const seen = [];

const products = load("lib/ai-saju/products.ts", {
  "server-only": {},
  "next/cache": {
    cacheLife() {},
    cacheTag() {},
  },
  "@/lib/supabase/public": {
    createPublicClient() {
      const current = seen.at(-1);
      return {
        from(table) {
          current.table = table;
          return current.api;
        },
      };
    },
  },
  "@/lib/ai-saju/order-data": orderData,
});

function useQuery(result) {
  const built = query(result);
  seen.push(built);
  return built;
}

const october = new Date("2026-10-01T00:00:00+09:00");
const september = new Date("2026-09-30T12:00:00+09:00");

const love = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "love-marriage",
  name: "연애·결혼 사주",
  character_key: "seonnyeo",
  summary: "",
  list_price: null,
  price: 39800,
  toc: ["배우자 상과 끌리는 이성", "인연이 오는 시기"],
  is_visible: true,
  sort_order: 1,
};

const yearProduct = {
  id: "22222222-2222-4222-8222-222222222222",
  slug: "newyear",
  name: "신년운세",
  character_key: "mago",
  summary: "",
  list_price: 89000,
  price: 39800,
  toc: ["달마다의 흐름"],
  is_visible: true,
  sort_order: 2,
};

test("신년 표시 이름은 10월부터 다음 해다", () => {
  assert.equal(
    products.aiSajuDisplayName("newyear", "신년 종합운", september),
    "2026년 신년 종합운",
  );
  assert.equal(
    products.aiSajuDisplayName("newyear", "신년운세", october),
    "2027년 신년운세",
  );
  assert.equal(
    products.aiSajuDisplayName("love-marriage", "연애·결혼 사주", october),
    "연애·결혼 사주",
  );
});

test("소개가 비어 있으면 디자인 문구를 쓰고 연도는 계산한다", () => {
  assert.equal(
    products.aiSajuIntroText("mago", "", october),
    "“2027년 니 한 해가 우째 흘러가는지, 결론부터 달마다 짚어 주꾸마.”",
  );
  assert.equal(
    products.aiSajuIntroText("mago", "   ", september),
    "“2026년 니 한 해가 우째 흘러가는지, 결론부터 달마다 짚어 주꾸마.”",
  );
  assert.equal(
    products.aiSajuIntroText("seonnyeo", "", october),
    "“인연은 물길처럼 때가 있어요. 어떤 사람과, 언제 이어지는지 차분히 살펴 드릴게요.”",
  );
  assert.equal(
    products.aiSajuIntroText("mago", "직접 적은 소개", october),
    "직접 적은 소개",
  );
});

test("정가가 없으면 취소선 문구를 만들지 않는다", () => {
  assert.equal(products.sajuListPriceLabel(null), null);
  assert.equal(products.sajuListPriceLabel(89000), "정가 89,000원");
  const card = read("components/ai-saju/home/product-card.tsx");
  assert.match(card, /sajuListPriceLabel\(product\.listPrice\)/);
  assert.match(card, /listPriceLabel \? \(/);
  assert.match(card, /<s className="text-caption text-muted">/);
});

test("보이는 상품만 정렬해 읽고 없으면 빈 목록이다", async () => {
  const listed = useQuery({ data: [love, yearProduct], error: null });
  const rows = await products.getAiSajuProducts(october);
  assert.equal(listed.table, "saju_products");
  assert.deepEqual(listed.state.filters, [["is_visible", true]]);
  assert.deepEqual(listed.state.orders, [
    ["sort_order", true],
    ["id", true],
  ]);
  assert.deepEqual(rows, [
    {
      id: love.id,
      slug: "love-marriage",
      name: "연애·결혼 사주",
      displayName: "연애·결혼 사주",
      characterKey: "seonnyeo",
      summary: "",
      listPrice: null,
      price: 39800,
      toc: ["배우자 상과 끌리는 이성", "인연이 오는 시기"],
      sortOrder: 1,
    },
    {
      id: yearProduct.id,
      slug: "newyear",
      name: "신년운세",
      displayName: "2027년 신년운세",
      characterKey: "mago",
      summary: "",
      listPrice: 89000,
      price: 39800,
      toc: ["달마다의 흐름"],
      sortOrder: 2,
    },
  ]);

  const empty = useQuery({ data: [], error: null });
  assert.deepEqual(await products.getAiSajuProducts(october), []);
  assert.equal(empty.table, "saju_products");

  useQuery({ data: null, error: { message: "hidden" } });
  await assert.rejects(
    () => products.getAiSajuProducts(october),
    /AI 사주 상품을 불러오지 못했습니다/,
  );

  const source = read("lib/ai-saju/products.ts");
  assert.match(source, /import "server-only"/);
  assert.match(source, /"use cache"/);
  assert.match(source, /cacheLife\("hours"\)/);
  assert.match(source, /cacheTag\(AI_SAJU_PRODUCTS_TAG\)/);
  assert.match(source, /createPublicClient\(\)/);
  assert.match(source, /\.eq\("is_visible", true\)/);
  assert.match(source, /from "\.\/product-detail"/);
  assert.match(source, /export type AiSajuHomeProduct = AiSajuProduct/);
  assert.match(source, /\breadRow\(/);
  assert.equal(source.includes("saju-products"), false);
  assert.equal(/function aiSajuDisplayName\b/.test(source), false);
  assert.equal(source.includes("SUPABASE_SECRET_KEY"), false);
});

test("상품이 없으면 빈 상태를 보여 준다", () => {
  const page = read("app/(site)/ai-saju/page.tsx");
  assert.match(page, /products\.length === 0/);
  assert.match(page, /지금 준비 중인 풀이예요/);
  assert.match(page, /data-ai-saju-empty/);
});

test("상담사 목록은 조회한 이름과 이미지 설명을 쓰고 DB 오류 시 기본 이름을 보여 준다", async () => {
  const { jsx } = require("react/jsx-runtime");
  const { renderToStaticMarkup } = require("react-dom/server");
  const { CounselorDirectory } = load(
    "components/ai-saju/home/counselor-directory.tsx",
    {
      "react/jsx-runtime": require("react/jsx-runtime"),
      "next/link": (props) => jsx("a", props),
      "next/image": ({ src, alt }) => jsx("img", { src, alt }),
      "lucide-react": { ChevronRight: () => null },
    },
  );
  const expected = [
    ["mago", "마고할머니", "mago-square.webp", "인생총운 · 신년운세 · 가족운"],
    [
      "cheongnam",
      "청남보살",
      "cheongnam.png",
      "종합사주 · 타로 · 궁합 · 사업운 · 인생상담",
    ],
    [
      "dosa",
      "쪽집게도사",
      "dosa.webp",
      "정통사주 · 사업운 · 재물운 · 직업운 · 문서운",
    ],
    [
      "todak",
      "토닥이(마음천사)",
      "todak-square.webp",
      "마음 위로 · 인간관계 · 직장 고민 · 일상 타로",
    ],
    [
      "dasibom",
      "다시봄(재회천사)",
      "dasibom.png",
      "연애 · 이별 · 재회 · 짝사랑 · 속마음",
    ],
  ];

  for (const dbFailed of [false, true]) {
    const { getSajuCharacterNames } = load("lib/ai-saju/character-names.ts", {
      "server-only": {},
      "next/cache": { cacheLife() {}, cacheTag() {} },
      "@/lib/supabase/public": {
        createPublicClient: () => ({
          from: (table) => {
            assert.equal(table, "saju_characters");
            return {
              select: () =>
                dbFailed
                  ? { data: null, error: { message: "조회 실패" } }
                  : {
                      data: expected.map(([key, name]) => ({
                        key,
                        name: `새 ${name}`,
                      })),
                      error: null,
                    },
            };
          },
        }),
      },
    });
    const characterNames = await getSajuCharacterNames();
    const html = renderToStaticMarkup(
      jsx(CounselorDirectory, {
        characterNames,
        tarotProducts: {
          todak: { name: "새 타로 상품", price: 12345, href: "/shop/example" },
        },
      }),
    );
    const links = [...html.matchAll(/<a href="([^"]+)"[^>]*>(.*?)<\/a>/g)];
    assert.ok(html.includes("AI 상담사 둘러보기"));
    assert.equal(links.length, expected.length);
    for (const [index, [key, name, portrait, fields]] of expected.entries()) {
      const [, href, row] = links[index];
      const expectedName = dbFailed ? name : `새 ${name}`;
      assert.equal(href, `/ai-saju/characters/${key}`);
      assert.ok(row.includes(`>${expectedName}<`));
      assert.ok(row.includes(`alt="${expectedName} 이미지"`));
      assert.ok(row.includes(`src="/images/ai-saju/${portrait}"`));
      assert.ok(row.includes(fields));
      assert.equal(row.includes("새 타로 상품"), key === "todak");
      assert.equal(row.includes("12,345원"), key === "todak");
    }
  }
});

test("대표 상품은 천사샵 공개 조회와 캐시를 쓰고 품절·누락·오류를 숨긴다", async () => {
  const ids = {
    cheongnam: "fad287d9-37a0-4a04-854e-f1ccdb4a9d1b",
    todak: "54b18c39-1c4d-457e-8a2c-4535a59e08dc",
    dasibom: "7d2b931e-cf34-4ac3-8b2d-ec79cea23db2",
  };
  const publicRow = {
    id: ids.cheongnam,
    name: "DB에서 바꾼 상품",
    description: "",
    price: 12345,
    compare_at_price: null,
    shipping_fee: 0,
    requires_shipping: false,
    image_path: null,
    image_alt: null,
    is_published: true,
    is_sold_out: false,
    is_limited: false,
    sort_order: 0,
    created_at: "2026-12-09T00:00:00Z",
  };
  const rows = [
    publicRow,
    { ...publicRow, id: ids.todak, is_published: false },
    { ...publicRow, id: ids.dasibom, is_sold_out: true },
  ];
  const tags = [];
  let fail = false;
  const { getTarotProduct, getTarotProducts } = load(
    "lib/ai-saju/tarot-products.ts",
    {
      "server-only": {},
      "next/cache": { cacheLife() {}, cacheTag: (...args) => tags.push(args) },
      "@/lib/admin/auth": {},
      "@/lib/supabase/server": {},
      "@/lib/supabase/public": {
        createPublicClient: () => ({
          from(table) {
            assert.equal(table, "products");
            let matches = rows;
            const query = {
              select: () => query,
              eq(column, value) {
                matches = matches.filter((row) => row[column] === value);
                return query;
              },
              maybeSingle: () =>
                fail
                  ? { data: null, error: { message: "조회 실패" } }
                  : { data: matches[0] ?? null, error: null },
            };
            return query;
          },
        }),
      },
    },
  );
  assert.deepEqual(await getTarotProducts(), {
    cheongnam: {
      name: publicRow.name,
      price: 12345,
      href: `/shop/${ids.cheongnam}`,
    },
    todak: null,
    dasibom: null,
  });
  assert.deepEqual(
    tags,
    Object.values(ids).map((id) => ["products", `product:${id}`]),
  );
  assert.equal(await getTarotProduct("mago"), null);
  assert.equal(tags.length, 3);
  rows.pop();
  assert.equal(await getTarotProduct("dasibom"), null);
  fail = true;
  assert.equal(await getTarotProduct("cheongnam"), null);
});

test("사업자 정보는 site-config에서 오고 화면 코드에 다시 적지 않는다", () => {
  const config = load("lib/site-config.ts");
  const fine = read("components/ai-saju/home/fine-print.tsx");
  const business = config.siteConfig.business;
  assert.match(fine, /siteConfig\.business/);
  assert.match(fine, /business\.name/);
  assert.match(fine, /business\.representative/);
  assert.match(fine, /business\.registrationNumber/);
  assert.match(fine, /business\.mailOrderNumber/);
  assert.match(fine, /business\.address/);
  for (const [key, value] of Object.entries(business)) {
    assert.equal(fine.includes(value), false, key);
  }
  assert.match(fine, /href="\/terms"/);
  assert.match(fine, /href="\/privacy"/);
  assert.match(fine, /href="\/refund-policy"/);
  assert.match(fine, /AI 풀이는 참고용이며 전화상담을 대체하지 않습니다/);
});

test("스위치가 꺼지면 준비 중 안내를 보여 준다", () => {
  const page = read("app/(site)/ai-saju/page.tsx");
  const soon = read("components/ai-saju/coming-soon.tsx");
  const gate = page.indexOf(
    "if (!isAiSajuEnabled()) return <AiSajuComingSoon />",
  );
  const loadCall = page.indexOf("getAiSajuProducts()");
  assert.ok(gate !== -1 && loadCall !== -1 && gate < loadCall);
  assert.ok(page.indexOf("<CounselorDirectory") > gate);
  assert.match(soon, /AI 사주는 준비 중이에요/);
  assert.match(soon, /href="\/consult"/);
  assert.match(soon, /전화상담 예약하기/);
  assert.equal(soon.includes("예시 결과"), false);
  assert.match(page, /내 사주, 무료로 먼저 보기/);
  assert.match(page, /href="\/consult"/);
  assert.match(
    read("components/ai-saju/home/report-link.tsx"),
    /href="\/ai-saju\/me"/,
  );
  assert.match(
    read("components/ai-saju/home/todak-card.tsx"),
    /href="\/ai-saju\/chat"/,
  );
  assert.match(
    read("components/ai-saju/home/product-card.tsx"),
    /\/ai-saju\/start\/\$\{slug\}/,
  );
});
