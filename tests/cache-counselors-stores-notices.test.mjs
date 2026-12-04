import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const ts = createRequire(import.meta.url)("typescript");
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

function load(file, adapters = {}) {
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

function queryClient(state) {
  const steps = [];
  let calls = 0;
  const builder = {
    select(columns, options) {
      steps.push(["select", columns, options ?? null]);
      return builder;
    },
    eq(column, value) {
      steps.push(["eq", column, value]);
      return builder;
    },
    order(column, options) {
      steps.push(["order", column, options ?? null]);
      return builder;
    },
    limit(count) {
      steps.push(["limit", count]);
      return builder;
    },
    maybeSingle: async () => state.result,
    then(resolve, reject) {
      return Promise.resolve(state.result).then(resolve, reject);
    },
  };
  return {
    steps,
    calls: () => calls,
    from(table) {
      calls += 1;
      steps.push(["from", table]);
      return builder;
    },
  };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function cacheAdapter(lives, tags) {
  return {
    cacheLife(profile) {
      lives.push(profile);
    },
    cacheTag(...args) {
      tags.push(args);
    },
  };
}

test("cached public reads use the public client, hour lifetime, and fixed tags", async () => {
  const counselorsSource = read("../lib/data/counselors.ts");
  const storesSource = read("../lib/data/stores.ts");
  const noticesSource = read("../lib/notices/data.ts");
  for (const source of [counselorsSource, storesSource]) {
    assert.equal(source.includes("cookies("), false);
    assert.equal(source.includes("headers("), false);
    assert.equal(source.includes("getUser("), false);
    assert.equal(source.includes("getClaims("), false);
    assert.equal(source.includes("connection("), false);
    assert.equal(source.includes("createClient"), false);
    assert.equal(source.includes("supabase/server"), false);
  }
  assert.equal(noticesSource.includes("connection("), false);
  assert.equal(noticesSource.includes("cookies("), false);
  assert.equal(noticesSource.includes("getUser("), false);
  assert.equal(noticesSource.includes("getClaims("), false);
  const listColumns = counselorsSource.match(
    /const listColumns =\r?\n  "([^"]+)"/,
  )[1];
  const detailColumns = counselorsSource.match(
    /const detailColumns =\r?\n  "([^"]+)"/,
  )[1];
  assert.equal(listColumns.includes("description"), false);
  assert.equal(listColumns.includes("fields,tags,careers"), true);
  assert.equal(listColumns.includes("stores(name,slug)"), true);
  assert.equal(detailColumns.includes("description"), true);
  assert.equal(detailColumns.startsWith("id,slug,"), true);

  const lives = [];
  const tags = [];
  const listRow = {
    slug: "counselor-a",
    name: "상담사 A",
    field: "tarot",
    fields: ["tarot"],
    tags: ["연애"],
    careers: ["경력"],
    intro: "한 줄",
    image_path: null,
    is_recommended: true,
    is_new: false,
    stores: { name: "매장 A", slug: "store-a" },
    consult_products: [{ id: "p", name: "사주", minutes: 30, price: 30000 }],
  };
  const detailRow = {
    ...listRow,
    id: "11111111-1111-4111-8111-111111111111",
    description: "상세 소개",
  };
  const counselorState = { result: { data: [listRow], error: null } };
  const counselorDb = queryClient(counselorState);
  const counselors = load("../lib/data/counselors.ts", {
    "server-only": {},
    "next/cache": cacheAdapter(lives, tags),
    "@/lib/counselors/rules": { publicImageUrl: () => null },
    "@/lib/supabase/public": { createPublicClient: () => counselorDb },
  });
  const listed = await counselors.listPublicCounselors();
  assert.equal(listed[0].id, "counselor-a");
  assert.equal(listed[0].recordId, "");
  assert.equal(listed[0].description, "");
  assert.equal(listed[0].storeSlug, "store-a");
  assert.deepEqual(tags.at(-1), ["counselors"]);
  counselorState.result = { data: detailRow, error: null };
  const detail = await counselors.getCounselor("counselor-a");
  assert.equal(detail.recordId, detailRow.id);
  assert.equal(detail.description, "상세 소개");
  assert.deepEqual(tags.at(-1), ["counselors", "counselor:counselor-a"]);
  const selects = counselorDb.steps.filter((step) => step[0] === "select");
  assert.equal(selects[0][1], listColumns);
  assert.equal(selects[1][1], detailColumns);
  assert.equal(counselorDb.calls(), 2);

  const storeDb = queryClient({
    result: {
      data: [
        {
          slug: "store-a",
          name: "매장 A",
          address: null,
          hours: null,
          description: null,
          phone: null,
          image_path: null,
        },
      ],
      error: null,
    },
  });
  const stores = load("../lib/data/stores.ts", {
    "server-only": {},
    "next/cache": cacheAdapter(lives, tags),
    "@/lib/stores/rules": { publicImageUrl: () => null },
    "@/lib/supabase/public": { createPublicClient: () => storeDb },
  });
  const storeRows = await stores.getStores();
  assert.equal(storeRows[0].id, "store-a");
  assert.equal(storeRows[0].address, "");
  assert.deepEqual(tags.at(-1), ["stores"]);
  assert.equal(storeDb.calls(), 1);

  let serverCalls = 0;
  const noticeRules = load("../lib/notices/rules.ts");
  const homeNotice = load("../lib/home/notice.ts");
  const serverClient = {
    requireAdmin: async () => {
      serverCalls += 1;
      return null;
    },
    createClient: async () => {
      serverCalls += 1;
      throw new Error("server client");
    },
  };
  const noticeDb = queryClient({
    result: {
      data: { id: "notice-1", title: "공개 공지", is_published: true },
      error: null,
    },
  });
  const notices = load("../lib/notices/data.ts", {
    "server-only": {},
    "next/cache": cacheAdapter(lives, tags),
    "@/lib/admin/auth": serverClient,
    "@/lib/supabase/server": serverClient,
    "@/lib/supabase/public": { createPublicClient: () => noticeDb },
    "@/lib/home/notice": homeNotice,
    "./rules": noticeRules,
  });
  assert.deepEqual(await notices.loadHomeNoticeLine(), {
    status: "ready",
    id: "notice-1",
    title: "공개 공지",
  });
  const popupDb = queryClient({ result: { data: null, error: null } });
  const popupNotices = load("../lib/notices/data.ts", {
    "server-only": {},
    "next/cache": cacheAdapter(lives, tags),
    "@/lib/admin/auth": serverClient,
    "@/lib/supabase/server": serverClient,
    "@/lib/supabase/public": { createPublicClient: () => popupDb },
    "@/lib/home/notice": homeNotice,
    "./rules": noticeRules,
  });
  assert.equal(await popupNotices.homePopupNotice(), null);
  assert.equal(serverCalls, 0);
  assert.equal(noticeDb.calls(), 1);
  assert.equal(popupDb.calls(), 1);
  assert.equal(
    noticeDb.steps.some((step) => step[0] === "limit" && step[1] === 1),
    true,
  );
  assert.equal(
    noticeDb.steps.some((step) => step[0] === "range"),
    false,
  );
  assert.deepEqual(lives, ["hours", "hours", "hours", "hours", "hours"]);
  assert.ok(tags.some((tag) => tag.length === 1 && tag[0] === "notices"));
});

test("store page starts both reads together and ignores counselors when stores fail", async () => {
  const source = read("../app/(site)/stores/page.tsx");
  const start = source.indexOf("async function StoresContent() {");
  const end = source.indexOf("const entries", start);
  const body = source.slice(
    start + "async function StoresContent() {".length,
    end,
  );
  const wrapped = `async function load(getStores, getCounselors) {${body}return { stores, storeError, counselors, counselorError }; }`;
  const js = ts.transpileModule(wrapped, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loadStores = new Function(
    `${js}
    return load;`,
  )();
  const storesGate = deferred();
  const counselorsGate = deferred();
  const started = [];
  const pending = loadStores(
    () => {
      started.push("stores");
      return storesGate.promise;
    },
    () => {
      started.push("counselors");
      return counselorsGate.promise;
    },
  );
  assert.deepEqual(started, ["stores", "counselors"]);
  storesGate.resolve([{ id: "store-a" }]);
  counselorsGate.resolve([
    { id: "counselor-a", name: "상담사 A", storeSlug: "store-a" },
  ]);
  const ready = await pending;
  assert.equal(ready.storeError, false);
  assert.equal(ready.counselorError, false);
  assert.equal(ready.counselors[0].storeSlug, "store-a");

  const failedStores = await loadStores(
    async () => {
      throw new Error("store");
    },
    async () => {
      throw new Error("counselor");
    },
  );
  assert.equal(failedStores.storeError, true);
  assert.equal(failedStores.counselorError, false);
  assert.equal(failedStores.stores, null);
  assert.equal(failedStores.counselors, null);

  const failedCounselors = await loadStores(
    async () => [{ id: "store-a" }],
    async () => {
      throw new Error("counselor");
    },
  );
  assert.equal(failedCounselors.storeError, false);
  assert.equal(failedCounselors.counselorError, true);
  assert.equal(failedCounselors.stores[0].id, "store-a");
  assert.match(source, /Promise\.all\(/);
  assert.equal(source.includes("await getStores()"), false);
  assert.equal(source.includes("await getCounselors()"), false);
});
