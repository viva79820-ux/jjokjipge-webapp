import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const ts = createRequire(import.meta.url)("typescript");
const read = (file) =>
  readFileSync(new URL(file, import.meta.url), "utf8").replaceAll("\r\n", "\n");

function load(file, adapters) {
  const exports = {};
  new Function(
    "require",
    "exports",
    ts.transpileModule(read(file), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
  )((name) => {
    assert.ok(name in adapters, name);
    return adapters[name];
  }, exports);
  return exports;
}

function region(source, start, end) {
  const from = source.indexOf(start);
  const to = end ? source.indexOf(end, from + start.length) : source.length;
  assert.ok(from >= 0 && to > from, start);
  return source.slice(from, to);
}

function assertPublicCache(body, tag) {
  assert.match(body, /"use cache"/);
  assert.match(body, /cacheLife\("hours"\)/);
  assert.match(body, new RegExp(`cacheTag\\(${tag}`));
  assert.equal(body.includes("createClient("), false);
  for (const forbidden of [
    "cookies(",
    "headers(",
    "connection(",
    "getUser(",
    "getClaims(",
  ])
    assert.equal(body.includes(forbidden), false, forbidden);
}

const productId = "11111111-1111-4111-8111-111111111111";
const version = "2026-11-20T00:00:00.000001+00:00";
const nextVersion = "2026-11-20T01:00:00.000001+00:00";
const photo = "products/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.png";
const previousPhoto = "products/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.png";

function form(extra = {}) {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    id: productId,
    version,
    mode: "update",
    name: "테스트 카드",
    description: "첫째 줄",
    price: "12000",
    compare_at_price: "",
    shipping_fee: "0",
    image_path: "",
    image_alt: "",
    is_published: "false",
    is_sold_out: "false",
    is_limited: "false",
    sort_order: "0",
    ...extra,
  }))
    data.append(key, value);
  return data;
}

function storedRow(extra = {}) {
  return {
    id: productId,
    name: "테스트 카드",
    description: "첫째 줄",
    price: 12000,
    compare_at_price: null,
    shipping_fee: 0,
    image_path: null,
    image_alt: null,
    is_published: false,
    is_sold_out: false,
    is_limited: false,
    sort_order: 0,
    created_at: version,
    updated_at: version,
    ...extra,
  };
}

function productClient(state) {
  return {
    from() {
      const query = { kind: "select", head: false, payload: null };
      const api = {
        select(_columns, options) {
          query.head = Boolean(options?.head);
          return api;
        },
        eq() {
          return api;
        },
        insert(payload) {
          query.kind = "insert";
          query.payload = payload;
          return api;
        },
        update(payload) {
          query.kind = "update";
          query.payload = payload;
          return api;
        },
        delete() {
          query.kind = "delete";
          return api;
        },
        maybeSingle() {
          return Promise.resolve(finish(state, query));
        },
        then(resolve, reject) {
          return Promise.resolve(finish(state, query)).then(resolve, reject);
        },
      };
      return api;
    },
    storage: {
      from() {
        return {
          async info() {
            return {
              data: { size: 1200, contentType: "image/png" },
              error: null,
            };
          },
        };
      },
    },
  };
}

function finish(state, query) {
  if (
    query.kind === "insert" ||
    query.kind === "update" ||
    query.kind === "delete"
  )
    state.writes.push({ kind: query.kind, payload: query.payload });
  if (query.head) return { data: null, error: null, count: 0 };
  if (query.kind === "select" || query.kind === "delete")
    return { data: state.row, error: null };
  const saved = {
    ...(state.row ?? {}),
    ...query.payload,
    created_at: state.row?.created_at ?? version,
    updated_at: nextVersion,
  };
  return { data: saved, error: null };
}

function productActions(state, tags) {
  const rules = load("../lib/products/rules.ts", {});
  const support = load("../lib/admin/support-rules.ts", {
    "../inquiries/validation": { categoryLabels: { other: "기타" } },
  });
  return load("../lib/products/actions.ts", {
    "server-only": {},
    "node:crypto": {
      randomUUID: () => "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    },
    "next/cache": {
      revalidatePath() {},
      updateTag(tag) {
        tags.push(tag);
      },
    },
    "@/lib/admin/auth": {
      requireAdmin: async () =>
        state.admin === false
          ? null
          : {
              userId: "99999999-9999-4999-8999-999999999999",
              email: "a@example.invalid",
            },
    },
    "@/lib/admin/support-rules": support,
    "@/lib/supabase/server": {
      createClient: async () => productClient(state),
    },
    "./cleanup": {
      classifyStorageInfo(result) {
        return !result?.error && result?.data?.size > 0 ? "present" : "missing";
      },
      cleanupAction() {
        return async () => true;
      },
      confirmUploadAction() {
        return async () => "present";
      },
      async removeUnreferenced() {
        return true;
      },
    },
    "./rules": rules,
  });
}

test("공개 상품 목록과 상세는 시간 캐시와 상품 태그를 붙인다", async () => {
  const source = read("../lib/products/data.ts");
  const listCache = region(
    source,
    "async function loadPublicProductList",
    "export async function publicProductList",
  );
  const detailCache = region(
    source,
    "async function loadPublicProductDetail",
    "export async function publicProductDetail",
  );
  const cart = region(
    source,
    "export async function publicCartProducts",
    "export async function adminProductList",
  );
  const adminList = region(
    source,
    "export async function adminProductList",
    "export async function adminProductDetail",
  );
  const adminDetail = source.slice(
    source.indexOf("export async function adminProductDetail"),
  );
  assertPublicCache(listCache, "PRODUCTS_TAG");
  assertPublicCache(detailCache, "PRODUCTS_TAG");
  assert.match(detailCache, /productCacheTag\(id\)/);
  assert.match(listCache, /createPublicClient\(/);
  assert.match(detailCache, /createPublicClient\(/);
  assert.equal(cart.includes('"use cache"'), false);
  assert.equal(adminList.includes('"use cache"'), false);
  assert.equal(adminDetail.includes('"use cache"'), false);
  assert.match(cart, /createPublicClient\(/);
  assert.match(source, /export const PRODUCTS_TAG = "products"/);
  assert.match(source, /return `product:\$\{id\}`/);
  assert.match(
    source,
    /export async function publicProductList\(page: number, category = ""\)/,
  );
  assert.match(
    source,
    /export async function publicProductDetail\(id: string\)/,
  );
  assert.match(
    source,
    /export async function publicCartProducts\(ids: unknown\)/,
  );

  const tags = [];
  const lives = [];
  const rules = load("../lib/products/rules.ts", {});
  const db = {
    from() {
      const api = {
        select() {
          return api;
        },
        eq() {
          return api;
        },
        ilike() {
          return api;
        },
        not() {
          return api;
        },
        order() {
          return api;
        },
        range() {
          return api;
        },
        in() {
          return api;
        },
        maybeSingle() {
          return Promise.resolve({ data: null, error: null });
        },
        then(resolve) {
          return Promise.resolve({ data: [], error: null, count: 0 }).then(
            resolve,
          );
        },
      };
      return api;
    },
  };
  const data = load("../lib/products/data.ts", {
    "server-only": {},
    "next/cache": {
      cacheLife(profile) {
        lives.push(profile);
      },
      cacheTag(...args) {
        tags.push(args);
      },
    },
    "@/lib/admin/auth": { requireAdmin: async () => null },
    "@/lib/supabase/public": { createPublicClient: () => db },
    "@/lib/supabase/server": {
      createClient: async () => {
        throw new Error("server client");
      },
    },
    "./rules": rules,
    "./cart": { maxCartLines: 30 },
  });
  assert.deepEqual(await data.publicProductList(1, ""), { data: [], count: 0 });
  assert.equal(await data.publicProductDetail("not-a-uuid"), null);
  assert.equal(await data.publicProductDetail(productId), null);
  assert.deepEqual(await data.publicCartProducts([]), {
    ok: true,
    products: [],
  });
  assert.deepEqual(lives, ["hours", "hours"]);
  assert.deepEqual(tags, [["products"], ["products", `product:${productId}`]]);
  await assert.rejects(
    () => data.publicProductList(0, ""),
    /목록 조건이 올바르지 않습니다/,
  );
  await assert.rejects(
    () => data.publicProductList(1, "gift"),
    /목록 조건이 올바르지 않습니다/,
  );
  assert.equal(tags.length, 2);
  assert.equal(await data.adminProductList(1, ""), null);
  assert.equal(tags.length, 2);
});

test("상품 저장과 삭제 확인은 목록·상세 태그를 갱신한다", async () => {
  const source = read("../lib/products/actions.ts");
  const refresh = region(
    source,
    "function refreshProduct",
    "function invalidate",
  );
  const deleted = region(
    source,
    "function deletedResult",
    "function duplicateField",
  );
  assert.match(refresh, /updateTag\("products"\)/);
  assert.match(refresh, /updateTag\(`product:\$\{id\}`\)/);
  assert.match(deleted, /refreshProduct\(id\)/);
  assert.match(source, /invalidate\(row\.id\)/);

  const tags = [];
  const state = {
    admin: true,
    row: storedRow({
      image_path: previousPhoto,
      image_alt: "이전 사진",
    }),
    writes: [],
  };
  const actions = productActions(state, tags);
  const changed = form({
    price: "15000",
    shipping_fee: "3000",
    image_path: photo,
    image_alt: "카드 앞면",
    is_published: "true",
    is_sold_out: "true",
    is_limited: "true",
  });
  const updated = await actions.saveProduct(changed);
  assert.equal(updated.state, "saved");
  assert.equal(state.writes.at(-1).kind, "update");
  assert.equal(state.writes.at(-1).payload.price, 15000);
  assert.equal(state.writes.at(-1).payload.shipping_fee, 3000);
  assert.equal(state.writes.at(-1).payload.is_published, true);
  assert.equal(state.writes.at(-1).payload.is_sold_out, true);
  assert.equal(state.writes.at(-1).payload.is_limited, true);
  assert.equal(state.writes.at(-1).payload.image_path, photo);
  assert.deepEqual(tags, ["products", `product:${productId}`]);

  tags.length = 0;
  state.row = null;
  state.writes = [];
  const created = await actions.saveProduct(
    form({ mode: "create", version: "", price: "9000", is_published: "true" }),
  );
  assert.equal(created.state, "saved");
  assert.equal(state.writes.at(-1).kind, "insert");
  assert.deepEqual(tags, ["products", `product:${productId}`]);

  tags.length = 0;
  state.row = storedRow();
  state.writes = [];
  const removed = await actions.saveProduct(form({ mode: "delete" }));
  assert.equal(removed.state, "saved");
  assert.equal(removed.deleted, true);
  assert.equal(state.writes.at(-1).kind, "delete");
  assert.deepEqual(tags, ["products", `product:${productId}`]);

  tags.length = 0;
  state.row = storedRow({ updated_at: nextVersion, price: 15000 });
  state.writes = [];
  const confirmed = await actions.confirmProduct(
    productId,
    form({ price: "15000" }),
  );
  assert.equal(confirmed.state, "saved");
  assert.equal(state.writes.length, 0);
  assert.deepEqual(tags, ["products", `product:${productId}`]);

  tags.length = 0;
  state.row = null;
  const confirmedDelete = await actions.confirmProduct(
    productId,
    form({ mode: "delete" }),
  );
  assert.equal(confirmedDelete.state, "saved");
  assert.equal(confirmedDelete.deleted, true);
  assert.deepEqual(tags, ["products", `product:${productId}`]);

  tags.length = 0;
  state.row = storedRow();
  const rejected = await actions.saveProduct(form({ price: "1.5" }));
  assert.equal(rejected.state, "rejected");
  const unchangedSave = await actions.saveProduct(form());
  state.row = storedRow({ updated_at: nextVersion });
  const conflicted = await actions.saveProduct(form());
  assert.equal(unchangedSave.state, "saved");
  assert.equal(conflicted.state, "conflict");
  state.row = storedRow();
  const unchanged = await actions.confirmProduct(productId, form());
  assert.equal(unchanged.unchanged, true);
  state.admin = false;
  const denied = await actions.saveProduct(form({ price: "15000" }));
  assert.equal(denied.state, "rejected");
  assert.deepEqual(tags, ["products", `product:${productId}`]);
});

test("주문 금액과 품절 확인은 상품 캐시를 쓰지 않고 상품 행을 바꾸지 않는다", () => {
  const orders = read("../lib/orders/actions.ts");
  const create = region(orders, "export async function createOrder", "");
  for (const forbidden of [
    '"use cache"',
    "cacheLife(",
    "cacheTag(",
    "updateTag(",
    "publicProductList",
    "publicProductDetail",
    "publicCartProducts",
    "unitPrice",
    "line.price",
  ])
    assert.equal(create.includes(forbidden), false, forbidden);
  assert.match(create, /rpc\("create_shop_order"/);
  assert.match(create, /product_id: line\.productId/);
  assert.match(create, /quantity: line\.quantity/);

  const cart = region(
    read("../lib/products/data.ts"),
    "export async function publicCartProducts",
    "export async function adminProductList",
  );
  assert.equal(cart.includes('"use cache"'), false);
  assert.match(cart, /createPublicClient\(/);

  const priced = region(
    read("../supabase/migrations/20261130093400_shop_price_shipping.sql"),
    "create or replace function private.create_shop_order",
    "revoke all on function private.order_request_matches",
  );
  assert.match(priced, /sum\(p\.price \* \(item->>'quantity'\)::integer\)/);
  assert.match(priced, /max\(p\.shipping_fee\)/);
  assert.match(priced, /join public\.products p/);
  assert.match(priced, /and not p\.is_sold_out/);
  assert.equal(/update\s+public\.products/i.test(priced), false);
  assert.equal(/is_sold_out\s*=/.test(priced), false);

  const cancel = read("../lib/admin/order-actions.ts");
  assert.equal(cancel.includes('from("products")'), false);
  assert.equal(cancel.includes("updateTag("), false);
  assert.match(cancel, /\.from\("orders"\)/);
  assert.match(read("../lib/admin/order-rules.ts"), /status: "cancelled"/);
});
