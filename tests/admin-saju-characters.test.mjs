import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const { createClient } = require("@supabase/supabase-js");

function loadModule(path, imports) {
  const source = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const exports = {};
  new Function("require", "exports", outputText)((specifier) => {
    assert.ok(Object.hasOwn(imports, specifier), specifier);
    return imports[specifier];
  }, exports);
  return exports;
}

const defaults = {
  mago: "마고할머니",
  seonnyeo: "선녀보살",
  todak: "토닥이(마음천사)",
  cheongnam: "청남보살",
  dosa: "쪽집게도사",
  dasibom: "다시봄(재회천사)",
};
const initialVersion = "2026-12-09T03:04:05.123456+00:00";
const savedVersion = "2026-12-09T03:04:05.123457+00:00";
const updatedName = "마고 선생님";
const conflictMessage =
  "다른 관리자 화면에서 먼저 저장한 내용이 있어요. 새로고침해서 최신 내용을 확인한 뒤 다시 저장해 주세요.";
const initialState = { success: false, message: "" };

function fixture({ admin = true, readError = false, missing = false } = {}) {
  const rows = Object.entries(defaults).map(([key, name]) => ({
    key,
    name,
    updated_at: initialVersion,
  }));
  if (missing) rows.shift();
  const calls = [];
  const cacheCalls = [];
  const db = createClient("http://127.0.0.1:1", "unit-test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      async fetch(input, init) {
        const { pathname, searchParams } = new URL(input);
        const key = searchParams.get("key");
        const version = searchParams.get("updated_at");
        const columns = searchParams.get("select").split(",");
        const method = init.method ?? "GET";
        const body = init.body ? JSON.parse(init.body) : undefined;
        calls.push({ pathname, method, key, version, columns, body });
        if (readError) return Response.json({ code: "test" }, { status: 400 });

        const matches = rows.filter(
          (row) =>
            (!key || key === `eq.${row.key}`) &&
            (!version || version === `eq.${row.updated_at}`),
        );
        if (method === "PATCH") {
          for (const row of matches) {
            row.name = body.name;
            row.updated_at = savedVersion;
          }
        }
        return Response.json(
          matches.map((row) =>
            Object.fromEntries(columns.map((column) => [column, row[column]])),
          ),
        );
      },
    },
  });
  const cache = {
    cacheLife: () => {},
    cacheTag: (tag) => cacheCalls.push(["read", tag]),
    updateTag: (tag) => cacheCalls.push(["expire", tag]),
    revalidatePath: (path) => cacheCalls.push(["path", path]),
  };
  const names = loadModule("lib/ai-saju/character-names.ts", {
    "server-only": {},
    "next/cache": cache,
    "@/lib/supabase/public": { createPublicClient: () => db },
  });
  const rules = loadModule("lib/admin/saju-character-rules.ts", {
    "@/lib/ai-saju/character-names": names,
  });
  const adminImports = {
    "@/lib/ai-saju/character-names": names,
    "@/lib/supabase/server": { createClient: async () => db },
    "./auth": {
      requireAdmin: async () => (admin ? { userId: "admin" } : null),
    },
  };
  const list = loadModule("lib/admin/saju-characters.ts", {
    ...adminImports,
    "server-only": {},
  });
  const actions = loadModule("lib/admin/saju-character-actions.ts", {
    ...adminImports,
    "next/cache": cache,
    "./saju-character-rules": rules,
  });
  return { calls, cacheCalls, rows, ...names, ...rules, ...list, ...actions };
}

function form(name = updatedName, version = initialVersion) {
  const data = new FormData();
  data.set("key", "mago");
  data.set("name", name);
  data.set("updated_at", version);
  return data;
}

test("이름은 유니코드 1~30자이며 앞뒤 공백을 빼고 제어문자를 거절한다", () => {
  const { parseSajuCharacterForm } = fixture();
  for (const name of ["가", "🌙".repeat(30), updatedName]) {
    assert.deepEqual(
      parseSajuCharacterForm(form(` \u200B\u200C${name}\u200D\u2060\uFEFF　`)),
      {
        value: { key: "mago", name, updated_at: initialVersion },
      },
    );
  }
  for (const name of ["가".repeat(31), "가\n나", "가\u0085나"]) {
    assert.equal(parseSajuCharacterForm(form(name)).nameInvalid, true);
  }
  for (const name of ["", "   ", "\u200B\u200C\u200D\u2060\uFEFF", "\u3164"]) {
    assert.deepEqual(parseSajuCharacterForm(form(name)), {
      message: "이름에 보이는 글자를 넣어 주세요.",
      nameInvalid: true,
    });
  }
  const duplicate = form();
  duplicate.append("name", "중복");
  assert.equal(parseSajuCharacterForm(duplicate).nameInvalid, true);
});

test("잘못된 키와 수정 시각은 DB에 보내지 않는다", async () => {
  const { calls, updateSajuCharacterName } = fixture();
  const invalidKey = form();
  invalidKey.set("key", "constructor");
  for (const data of [
    invalidKey,
    form(updatedName, "yesterday"),
    form("\u200B"),
  ]) {
    assert.equal(
      (await updateSajuCharacterName(initialState, data)).success,
      false,
    );
  }
  assert.deepEqual(calls, []);
});

test("관리자는 이름만 수정하고 DB 수정 시각과 캐시 갱신을 받는다", async () => {
  const { calls, cacheCalls, listSajuCharacters, updateSajuCharacterName } =
    fixture();
  const before = await listSajuCharacters();
  assert.equal(before.length, 6);
  assert.equal(before[0].updated_at, initialVersion);
  const result = await updateSajuCharacterName(initialState, form());
  assert.equal(result.success, true);
  assert.equal(result.updatedAt, savedVersion);
  assert.deepEqual(calls[1], {
    pathname: "/rest/v1/saju_characters",
    method: "PATCH",
    key: "eq.mago",
    version: `eq.${initialVersion}`,
    columns: ["updated_at"],
    body: { name: updatedName },
  });
  assert.deepEqual(cacheCalls, [
    ["expire", "ai-saju-characters"],
    ["path", "/admin/saju-characters"],
    ["path", "/ai-saju"],
  ]);
  assert.deepEqual((await listSajuCharacters())[0], {
    key: "mago",
    name: updatedName,
    updated_at: savedVersion,
  });
});

test("오래된 수정 시각은 재조회 후 충돌을 알리고 이름을 보존한다", async () => {
  const { calls, cacheCalls, rows, updateSajuCharacterName } = fixture();
  rows[0].updated_at = savedVersion;
  rows[0].name = "먼저 저장한 이름";
  const result = await updateSajuCharacterName(initialState, form());
  assert.deepEqual(result, {
    success: false,
    conflict: true,
    message: conflictMessage,
  });
  assert.deepEqual(
    calls.map(({ method, key }) => [method, key]),
    [
      ["PATCH", "eq.mago"],
      ["GET", "eq.mago"],
    ],
  );
  assert.equal(rows[0].name, "먼저 저장한 이름");
  assert.deepEqual(cacheCalls, []);
});

test("행이 사라지면 저장 실패를 알리고 캐시를 갱신하지 않는다", async () => {
  const { cacheCalls, updateSajuCharacterName } = fixture({ missing: true });
  assert.deepEqual(await updateSajuCharacterName(initialState, form()), {
    success: false,
    message: "AI 상담사를 찾을 수 없습니다.",
  });
  assert.deepEqual(cacheCalls, []);
});

test("관리자가 아니면 입력 검증과 DB 접근에 앞서 거절한다", async () => {
  const { calls, cacheCalls, listSajuCharacters, updateSajuCharacterName } =
    fixture({ admin: false });
  assert.equal(await listSajuCharacters(), null);
  assert.deepEqual(await updateSajuCharacterName(initialState, null), {
    success: false,
    message: "관리자 권한이 필요합니다.",
  });
  assert.deepEqual(calls, []);
  assert.deepEqual(cacheCalls, []);
});

test("공개 로더는 빠진 이름을 기본값으로 채우고 읽기 실패 시 여섯 기본값을 반환한다", async () => {
  const partial = fixture({ missing: true });
  partial.rows[0].name = "저장된 선녀 이름";
  assert.deepEqual(await partial.getSajuCharacterNames(), {
    ...defaults,
    seonnyeo: "저장된 선녀 이름",
  });
  assert.deepEqual(partial.calls[0].columns, ["key", "name"]);
  assert.deepEqual(partial.cacheCalls, [["read", "ai-saju-characters"]]);

  const failed = fixture({ readError: true });
  assert.deepEqual(await failed.getSajuCharacterNames(), defaults);
});
