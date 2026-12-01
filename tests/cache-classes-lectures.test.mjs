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
  const to = source.indexOf(end, from + start.length);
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

test("공개 클래스 목록과 상세는 시간 캐시와 classes 태그를 붙인다", async () => {
  const source = read("../lib/classes/data.ts");
  const listCache = region(
    source,
    "async function loadPublicClassList",
    "export async function publicClassList",
  );
  const detailCache = region(
    source,
    "async function loadPublicClassDetail",
    "export async function publicClassDetail",
  );
  assertPublicCache(listCache, "CLASSES_TAG");
  assertPublicCache(detailCache, "CLASSES_TAG");
  assert.match(listCache, /createPublicClient\(/);
  assert.match(detailCache, /createPublicClient\(/);
  assert.match(source, /export const CLASSES_TAG = "classes"/);
  assert.match(
    source,
    /export async function publicClassList\(page: number, field = ""\)/,
  );
  assert.match(read("../lib/classes/actions.ts"), /updateTag\("classes"\)/);

  const tags = [];
  const lives = [];
  const rules = load("../lib/classes/rules.ts", {});
  const db = {
    from() {
      const api = {
        select() {
          return api;
        },
        eq() {
          return api;
        },
        order() {
          return api;
        },
        range() {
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
  const data = load("../lib/classes/data.ts", {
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
  });
  assert.deepEqual(await data.publicClassList(1, ""), { data: [], count: 0 });
  assert.equal(await data.publicClassDetail("not-a-uuid"), null);
  const id = "11111111-1111-4111-8111-111111111111";
  assert.equal(await data.publicClassDetail(id), null);
  assert.deepEqual(lives, ["hours", "hours"]);
  assert.deepEqual(tags, [["classes"], ["classes"]]);
  await assert.rejects(
    () => data.publicClassList(0, ""),
    /목록 조건이 올바르지 않습니다/,
  );
  assert.equal(tags.length, 2);
});

test("공개 강의 목록은 주입 원본과 캐시를 나누고 강의 태그를 붙인다", () => {
  const source = read("../lib/lectures/public.ts");
  const cachedList = region(
    source,
    "async function loadCachedPublicLectures",
    "export async function listPublicLectures",
  );
  const cachedDetail = region(
    source,
    "async function loadCachedLectureDetail",
    "export async function publicLectureDetail",
  );
  const catalog = region(
    source,
    "async function readLectureCatalog",
    "async function loadCachedPublicLectures",
  );
  assertPublicCache(cachedList, "LECTURES_TAG");
  assertPublicCache(cachedDetail, "LECTURES_TAG");
  assert.match(cachedDetail, /lectureCacheTag\(id\)/);
  assert.equal(/\bsource\b/.test(cachedList), false);
  assert.equal(/\bsource\b/.test(cachedDetail), false);
  assert.match(source, /export const LECTURES_TAG = "lectures"/);
  assert.match(source, /return `lecture:\$\{id\}`/);
  assert.match(
    catalog,
    /const \[lessons, names\] = await Promise\.all\(\[[\s\S]*reader\.lessons\(ids\),[\s\S]*reader\.names\(teacherIdsOf\(lectures\.rows\)\),/,
  );
  const listFn = region(
    source,
    "export async function listPublicLectures",
    "export function positionsFromRows",
  );
  assert.match(
    listFn,
    /export async function listPublicLectures\(field: string, source\?: PublicSource\)/,
  );
  assert.match(
    listFn,
    /if \(source\) return readLectureCatalog\(selected, source\)/,
  );
  assert.match(listFn, /return loadCachedPublicLectures\(selected\)/);
  assert.equal(
    listFn.includes("loadCachedPublicLectures(selected, source)"),
    false,
  );
  assert.match(source, /createPublicClient/);
});

test("공개 목록을 바꾸는 저장은 클래스·강의 태그를 갱신한다", () => {
  const files = [
    "../lib/lectures/actions.ts",
    "../lib/lectures/admin.ts",
    "../lib/lectures/lesson-actions.ts",
    "../lib/lectures/lesson-ops.ts",
  ];
  for (const file of files) {
    const source = read(file);
    assert.match(source, /updateTag\("lectures"\)/, file);
    assert.match(source, /updateTag\(`lecture:\$\{/, file);
  }
  assert.match(read("../lib/classes/actions.ts"), /updateTag\("classes"\)/);
});
