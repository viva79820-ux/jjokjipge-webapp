import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const { createClient } = require("@supabase/supabase-js");
const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(join(root, path), "utf8").replace(/\r\n/g, "\n");

function loadModule(path, imports = {}) {
  const exports = {};
  new Function(
    "require",
    "exports",
    ts.transpileModule(read(path), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
  )((specifier) => {
    assert.ok(Object.hasOwn(imports, specifier), specifier);
    return imports[specifier];
  }, exports);
  return exports;
}

function functionBody(source, name) {
  const start = source.search(
    new RegExp(`(?:export\\s+)?async function ${name}\\b`),
  );
  assert.ok(start >= 0, name);
  const rest = source.slice(start);
  const next = rest.slice(1).search(/\n(?:export\s+)?(?:async\s+)?function\s+/);
  return next === -1 ? rest : rest.slice(0, next + 1);
}

function filesUnder(dir) {
  const found = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) found.push(...filesUnder(path));
    else if (/\.(ts|tsx|mjs)$/.test(name)) found.push(path);
  }
  return found;
}

const rules = loadModule("lib/admin/saju-product-rules.ts");
const { parseSajuProductForm, listPriceBelowPriceMessage, sajuCharacterLabel } =
  rules;

function loadProducts(admin, createClient) {
  return loadModule("lib/admin/saju-products.ts", {
    "server-only": {},
    "@/lib/supabase/server": { createClient },
    "./auth": { requireAdmin: async () => admin },
    "./saju-product-rules": rules,
  });
}

test("관리자는 숨긴 정통 종합사주와 기존 상품을 목록과 상세에서 읽는다", async () => {
  const fixtures = [
    ["traditional-saju", "정통 종합사주", "dosa", "쪽집게도사"],
    ["love-marriage", "연애·결혼 사주", "seonnyeo", "선녀보살"],
    ["newyear", "신년 종합운", "mago", "마고할머니"],
    ["todak", "마음 상담", "todak", "토닥이(마음천사)"],
  ];
  const rows = fixtures.map(([slug, name, character_key], index) => ({
    id: `00000000-0000-0000-0000-00000000000${index + 1}`,
    slug,
    name,
    character_key,
    summary: "",
    list_price: null,
    price: 1000,
    toc: ["풀이"],
    is_visible: index !== 0,
    sort_order: index,
  }));
  const db = createClient("https://mock.invalid", "mock-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      async fetch(input) {
        const url = new URL(input);
        assert.equal(url.pathname, "/rest/v1/saju_products");
        const { searchParams } = url;
        assert.equal(searchParams.has("is_visible"), false);
        assert.deepEqual(
          searchParams.get("select").split(","),
          Object.keys(rows[0]),
        );
        const id = searchParams.get("id");
        if (id === null) {
          assert.equal(searchParams.get("order"), "sort_order.asc,id.asc");
          return Response.json(rows);
        }
        return Response.json(rows.filter((row) => id === `eq.${row.id}`));
      },
    },
  });
  const { listSajuProducts, getSajuProduct } = loadProducts(
    { userId: "mock-admin" },
    async () => db,
  );

  const products = await listSajuProducts();
  assert.deepEqual(products, rows);
  for (const [index, product] of products.entries()) {
    const detail = await getSajuProduct(product.id);
    assert.deepEqual(detail, product);
    const expectedLabel = fixtures[index][3];
    assert.equal(sajuCharacterLabel(product.character_key), expectedLabel);
    assert.equal(sajuCharacterLabel(detail.character_key), expectedLabel);
  }
});

test("관리자 권한이 없으면 상품 목록과 상세의 DB 조회를 차단한다", async () => {
  const { listSajuProducts, getSajuProduct } = loadProducts(null, () => {
    assert.fail("관리자 확인을 통과한 뒤에만 상품 DB에 접근해야 합니다.");
  });
  assert.equal(await listSajuProducts(), null);
  assert.equal(
    await getSajuProduct("00000000-0000-0000-0000-000000000001"),
    null,
  );
});

function form(extra = {}) {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    name: "연애·결혼 사주",
    summary: "소개",
    list_price: "79000",
    price: "39800",
    toc: "배우자 상\n인연이 오는 시기",
    is_visible: "false",
    sort_order: "1",
    ...extra,
  }))
    data.set(key, value);
  return data;
}

test("빈 상품명은 저장하지 않는다", () => {
  for (const name of ["", "   "]) {
    const result = parseSajuProductForm(form({ name }));
    assert.ok(result.errors.name, name);
    assert.equal(result.value, null);
  }
});

test("상품명은 60자까지이고 61자는 거부한다", () => {
  const accepted = parseSajuProductForm(form({ name: "가".repeat(60) }));
  assert.equal(accepted.errors.name, undefined);
  assert.equal(accepted.value.name, "가".repeat(60));
  const rejected = parseSajuProductForm(form({ name: "가".repeat(61) }));
  assert.ok(rejected.errors.name);
  assert.equal(rejected.value, null);
});

test("판매가 0은 저장하지 않는다", () => {
  const result = parseSajuProductForm(form({ price: "0" }));
  assert.ok(result.errors.price);
  assert.equal(result.value, null);
});

test("정가가 판매가보다 작으면 저장하지 않는다", () => {
  const result = parseSajuProductForm(
    form({ list_price: "1000", price: "2000" }),
  );
  assert.equal(result.errors.list_price, listPriceBelowPriceMessage);
  assert.equal(result.errors.list_price, "정가는 판매가보다 작을 수 없어요");
  assert.equal(result.value, null);
  const same = parseSajuProductForm(
    form({ list_price: "39800", price: "39800" }),
  );
  assert.equal(same.errors.list_price, undefined);
  assert.equal(same.value.list_price, 39800);
  assert.equal(same.value.price, 39800);
});

test("목차는 1개 이상 10개 이하이다", () => {
  const empty = parseSajuProductForm(form({ toc: "\n  \n" }));
  assert.ok(empty.errors.toc);
  assert.equal(empty.value, null);
  const tooMany = parseSajuProductForm(
    form({
      toc: Array.from({ length: 11 }, (_, index) => `항목${index + 1}`).join(
        "\n",
      ),
    }),
  );
  assert.ok(tooMany.errors.toc);
  assert.equal(tooMany.value, null);
});

test("목차의 빈 줄은 빼고 저장한다", () => {
  const result = parseSajuProductForm(
    form({ toc: "첫째\n\n  \n둘째\r\n\r\n셋째" }),
  );
  assert.equal(result.errors.toc, undefined);
  assert.deepEqual(result.value.toc, ["첫째", "둘째", "셋째"]);
});

test("정가 빈칸은 null이다", () => {
  for (const list_price of ["", "   "]) {
    const result = parseSajuProductForm(form({ list_price }));
    assert.equal(result.errors.list_price, undefined, list_price);
    assert.equal(result.value.list_price, null);
  }
});

test("관리자 메뉴에서 AI 사주 상품 다음에 AI 사주 주문이 있다", () => {
  const source = read("components/admin/menu-tabs.tsx");
  const entries = [...source.matchAll(/\["([^"]+)", "([^"]+)"\]/g)].map(
    (match) => [match[1], match[2]],
  );
  assert.deepEqual(entries.at(-1), ["AI 대화", "/admin/saju-chat"]);
  assert.deepEqual(entries.at(-2), ["AI 사용량", "/admin/ai-usage"]);
  assert.deepEqual(entries.at(-3), ["AI 사주 주문", "/admin/saju-orders"]);
  assert.deepEqual(entries.at(-4), ["AI 사주 상품", "/admin/saju-products"]);
  assert.deepEqual(entries.at(-5), ["매장", "/admin/stores"]);
  assert.deepEqual(entries[0], ["대시보드", "/admin"]);
  assert.equal(entries.filter(([label]) => label === "AI 사주 상품").length, 1);
});

test("상품 수정 서버 액션은 관리자 확인을 먼저 한다", () => {
  const source = read("lib/admin/saju-product-actions.ts");
  assert.match(
    source,
    /export async function updateSajuProduct\([\s\S]*?const admin = await requireAdmin\(\)/,
  );
  const body = functionBody(source, "updateSajuProduct");
  const guard = body.search(/requireAdmin\s*\(/);
  const query = body.search(/createClient\s*\(|\.from\s*\(|\.update\s*\(/);
  assert.ok(guard >= 0, "requireAdmin");
  assert.ok(query >= 0, "update");
  assert.ok(guard < query);
  assert.match(source, /from "@\/lib\/supabase\/server"/);
  assert.equal(source.includes("createAdminClient"), false);
  assert.equal(source.includes("SUPABASE_SECRET_KEY"), false);
  assert.equal(source.includes("supabase/admin"), false);
  assert.equal(source.includes(".insert("), false);
  assert.equal(source.includes(".delete("), false);
  assert.equal(source.includes("character_key"), false);
  const update = source.slice(
    source.indexOf(".update("),
    source.indexOf(".eq("),
  );
  for (const key of [
    "name",
    "summary",
    "list_price",
    "price",
    "toc",
    "is_visible",
    "sort_order",
  ])
    assert.match(update, new RegExp(`\\b${key}\\b`));
  assert.match(source, /revalidatePath\("\/admin\/saju-products"\)/);
  assert.match(source, /revalidatePath\(`\/admin\/saju-products\/\$\{id\}`\)/);
  assert.equal(update.includes("slug"), false);
  assert.equal(update.includes("character_key"), false);
});

test("상품 저장이 성공하면 공개 상품 캐시를 비운다", () => {
  const source = read("lib/admin/saju-product-actions.ts");
  const body = functionBody(source, "updateSajuProduct");
  const update = body.slice(body.indexOf(".update("), body.indexOf(".eq("));
  assert.equal(update.includes("slug"), false);
  assert.match(body, /\.select\(\s*"id,\s*slug"\s*\)/);
  assert.match(body, /savedSlug\(data\[0\]\)/);
  assert.match(source, /from "@\/lib\/ai-saju\/product-detail"/);
  assert.equal(source.includes('get("slug")'), false);
  assert.equal(source.includes('getAll("slug")'), false);
  const listPath = body.indexOf('revalidatePath("/admin/saju-products")');
  const detailPath = body.indexOf(
    "revalidatePath(`/admin/saju-products/${id}`)",
  );
  const listTag = body.indexOf("updateTag(AI_SAJU_PRODUCTS_TAG)");
  const itemTag = body.indexOf("updateTag(aiSajuProductCacheTag(slug))");
  const success = body.indexOf("상품을 저장했습니다.");
  assert.ok(listPath >= 0 && detailPath > listPath);
  assert.ok(listTag > detailPath);
  assert.ok(itemTag > listTag);
  assert.ok(success > itemTag);
  for (const message of [
    "관리자 권한이 필요합니다.",
    "요청 내용을 다시 확인해 주세요.",
    "입력값을 확인해 주세요.",
    "상품을 저장하지 못했습니다. 다시 시도해 주세요.",
    "상품을 찾을 수 없습니다.",
    "처리 중 연결 오류가 발생했습니다. 새로고침 후 다시 시도해 주세요.",
  ]) {
    assert.ok(body.indexOf(message) !== -1 && body.indexOf(message) < listTag);
  }
});

test("없는 상품 테이블은 이 화면의 오류 경계만 탄다", () => {
  const layout = read("app/admin/(panel)/layout.tsx");
  assert.equal(layout.includes("saju-products"), false);
  assert.equal(layout.includes("saju_products"), false);
  assert.equal(layout.includes("listSajuProducts"), false);
  const list = read("app/admin/(panel)/saju-products/page.tsx");
  const detail = read("app/admin/(panel)/saju-products/[id]/page.tsx");
  const error = read("app/admin/(panel)/saju-products/error.tsx");
  const reader = read("lib/admin/saju-products.ts");
  for (const source of [list, detail, error, reader]) {
    assert.equal(source.includes("export const dynamic"), false);
    assert.equal(source.includes("export const revalidate"), false);
    assert.equal(source.includes("export const runtime"), false);
  }
  const listBody = functionBody(list, "Body");
  assert.ok(
    listBody.search(/gateAdminPage\s*\(/) <
      listBody.search(/listSajuProducts\s*\(/),
  );
  assert.equal(listBody.includes("try"), false);
  const detailBody = functionBody(detail, "Body");
  assert.ok(
    detailBody.search(/gateAdminPage\s*\(/) <
      detailBody.search(/getSajuProduct\s*\(/),
  );
  assert.equal(detailBody.includes("try"), false);
  assert.match(error, /"use client"/);
  assert.match(error, /reset/);
  assert.equal(error.includes("throw"), false);
  assert.equal(error.includes("listSajuProducts"), false);
  const listRead = functionBody(reader, "listSajuProducts");
  const detailRead = functionBody(reader, "getSajuProduct");
  assert.match(
    reader,
    /const loadError = "AI 사주 상품을 불러오지 못했습니다\."/,
  );
  for (const body of [listRead, detailRead]) {
    assert.ok(body.search(/requireAdmin\s*\(/) < body.search(/\.from\s*\(/));
    assert.match(body, /throw new Error\(loadError\)/);
  }
  assert.match(listRead, /\.order\(\s*"sort_order"/);
  const importers = filesUnder(join(root, "app", "admin"))
    .map((path) => relative(root, path).replaceAll("\\", "/"))
    .filter((path) => read(path).includes("@/lib/admin/saju-products"));
  assert.deepEqual(importers.sort(), [
    "app/admin/(panel)/saju-products/[id]/page.tsx",
    "app/admin/(panel)/saju-products/page.tsx",
  ]);
});
