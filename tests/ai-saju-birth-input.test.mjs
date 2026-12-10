import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const root = new URL("..", import.meta.url);
const ownId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const otherId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function read(path) {
  return readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");
}

function resolveFile(name, parent) {
  const raw = name.startsWith("@/")
    ? new URL(`../${name.slice(2)}`, import.meta.url)
    : new URL(name, parent);
  const path = fileURLToPath(raw);
  const found = [
    path,
    `${path}.ts`,
    `${path}.tsx`,
    `${path}/index.ts`,
    `${path}/index.tsx`,
  ].find((item) => existsSync(item) && statSync(item).isFile());
  if (!found) throw new Error(`Missing module: ${name}`);
  return found;
}

function load(specifier, hooks = {}) {
  const cache = new Map();
  function instantiate(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const normalized = filename.replaceAll("\\", "/");
    for (const [suffix, exports] of Object.entries(hooks)) {
      if (normalized.endsWith(suffix)) {
        const stub = { exports };
        cache.set(filename, stub);
        return exports;
      }
    }
    const compiled = ts.transpileModule(
      readFileSync(filename, "utf8").replace(/\r\n/g, "\n"),
      {
        compilerOptions: {
          jsx: ts.JsxEmit.ReactJSX,
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
        },
      },
    ).outputText;
    const commonjs = { exports: {} };
    cache.set(filename, commonjs);
    const parent = new URL(`file:///${filename.replaceAll("\\", "/")}`);
    new Function("require", "exports", "module", compiled)(
      (name) => {
        if (name === "react" || name === "react/jsx-runtime")
          return require(name);
        if (name === "server-only") return {};
        if (name === "next/link") {
          return {
            __esModule: true,
            default: ({ href, children, ...props }) =>
              React.createElement("a", { href, ...props }, children),
          };
        }
        if (name === "lucide-react") {
          const Icon = () => null;
          return { ChevronLeft: Icon, Lock: Icon, Clock: Icon };
        }
        if (name === "lunar-javascript") return require(name);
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

function loadPure(path) {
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
  )(() => {
    throw new Error("unexpected import");
  }, exports);
  return exports;
}

const fields = loadPure("components/ai-saju/birth-date-fields.ts");
const text = loadPure("components/ai-saju/me/me-text.ts");

function birthRow(birth, userId = ownId, gender = "female") {
  return { user_id: userId, gender, birth_input: birth };
}

function solarBirth(patch = {}) {
  return {
    calendar: "solar",
    year: 1992,
    month: 8,
    day: 15,
    isLeapMonth: false,
    hour: 14,
    minute: 30,
    ...patch,
  };
}

function adminDouble(row, error = null) {
  const calls = { admin: 0, queries: [] };
  const createAdminClient = () => {
    calls.admin += 1;
    const state = {
      table: "",
      select: "",
      filters: [],
      orders: [],
      limit: null,
    };
    const builder = {
      select(columns) {
        state.select = columns;
        return builder;
      },
      eq(column, value) {
        state.filters.push(["eq", column, value]);
        return builder;
      },
      order(column, options) {
        state.orders.push([column, options]);
        return builder;
      },
      limit(count) {
        state.limit = count;
        return builder;
      },
      maybeSingle() {
        calls.queries.push(state);
        return Promise.resolve({ data: row, error });
      },
    };
    return {
      from(table) {
        state.table = table;
        return builder;
      },
    };
  };
  return { calls, createAdminClient };
}

async function readLatest(user, authError, row, readError = null) {
  const db = adminDouble(row, readError);
  const { loadLatestMemberBirth } = load(
    "../lib/ai-saju/latest-member-birth.ts",
    {
      "/lib/supabase/server.ts": {
        createClient: async () => ({
          auth: {
            getUser: async () => ({
              data: { user },
              error: authError,
            }),
          },
        }),
      },
      "/lib/supabase/admin.ts": {
        createAdminClient: db.createAdminClient,
      },
    },
  );
  const saved = await loadLatestMemberBirth();
  return { saved, calls: db.calls };
}

test("년·월·일 목록은 윤년·음력 30일·올해까지를 따른다", () => {
  const june = new Date("2026-06-15T03:00:00.000Z");
  const years = fields.birthYears(june);
  assert.equal(years[0], 2026);
  assert.equal(years.at(-1), 1930);
  assert.equal(years.includes(1929), false);
  assert.equal(years.includes(2027), false);
  assert.equal(years.length, 97);
  assert.equal(fields.isGregorianLeapYear(2000), true);
  assert.equal(fields.isGregorianLeapYear(1900), false);
  assert.equal(fields.isGregorianLeapYear(2023), false);
  assert.equal(fields.isGregorianLeapYear(2024), true);

  assert.deepEqual(fields.birthDays("solar", "2023", "2"), range(1, 28));
  assert.equal(fields.birthDays("solar", "2023", "2").includes(29), false);
  assert.equal(fields.birthDays("solar", "2024", "2").includes(29), true);
  assert.equal(fields.birthDays("solar", "2000", "2").includes(29), true);
  assert.equal(fields.birthDays("solar", "", "2").includes(29), false);
  assert.deepEqual(fields.birthDays("solar", "2023", "4"), range(1, 30));
  assert.deepEqual(fields.birthDays("solar", "2023", "1"), range(1, 31));
  assert.deepEqual(fields.birthDays("lunar", "2023", "2"), range(1, 30));
  assert.equal(fields.birthDays("lunar", "2023", "2").includes(31), false);
  assert.deepEqual(fields.birthHours, range(0, 23));
  assert.deepEqual(fields.birthMinutes, range(0, 59));
});

test("서버로 보내는 생년월일시 숫자는 기존 형식과 같다", () => {
  const known = fields.birthNumbers({
    calendar: "solar",
    year: "1992",
    month: "8",
    day: "15",
    leapMonth: true,
    timeUnknown: false,
    hour: "14",
    minute: "30",
    gender: "female",
  });
  assert.deepEqual(known, {
    calendar: "solar",
    year: 1992,
    month: 8,
    day: 15,
    isLeapMonth: false,
    hour: 14,
    minute: 30,
  });
  for (const key of ["year", "month", "day", "hour", "minute"]) {
    assert.equal(typeof known[key], "number");
  }
  assert.deepEqual(
    fields.birthNumbers({
      calendar: "lunar",
      year: "1995",
      month: "8",
      day: "30",
      leapMonth: true,
      timeUnknown: true,
      hour: "9",
      minute: "5",
      gender: "male",
    }),
    {
      calendar: "lunar",
      year: 1995,
      month: 8,
      day: 30,
      isLeapMonth: true,
      hour: null,
      minute: null,
    },
  );
});

test("고르기 칸은 빈 자리 없이 숫자를 넣고 시간 모름이면 시·분을 끈다", () => {
  const { BirthSelect } = load("../components/ai-saju/birth-select.tsx");
  const day = renderToStaticMarkup(
    React.createElement(BirthSelect, {
      name: "day",
      label: "일",
      value: "29",
      options: [28, 29],
      onChange() {},
    }),
  );
  assert.match(day, /<option value="29"( selected="")?>29<\/option>/);
  assert.equal(day.includes('value="029"'), false);

  const { ChatBirthForm } = load(
    "../components/ai-saju/chat/chat-birth-form.tsx",
    {
      "/lib/ai-saju/latest-member-birth.ts": {
        loadLatestMemberBirth: async () => null,
      },
    },
  );
  const saved = {
    calendar: "solar",
    year: 1992,
    month: 8,
    day: 15,
    isLeapMonth: false,
    hour: 14,
    minute: 30,
    gender: "female",
  };
  const filled = renderToStaticMarkup(
    React.createElement(ChatBirthForm, {
      savedBirth: saved,
      onSubmit() {},
    }),
  );
  assert.match(filled, /지난번 정보로 채웠어요/);
  assert.match(filled, /바로 시작/);
  assert.match(filled, /<option value="1992"/);
  assert.match(filled, /<option value="8"/);
  assert.equal(filled.includes('value="08"'), false);
  assert.doesNotMatch(filled, /aria-label="시"[^>]*\sdisabled/);

  const unknown = renderToStaticMarkup(
    React.createElement(ChatBirthForm, {
      savedBirth: { ...saved, hour: null, minute: null },
      onSubmit() {},
    }),
  );
  assert.match(unknown, /aria-label="시"[^>]*\sdisabled/);
  assert.match(unknown, /aria-label="분"[^>]*\sdisabled/);
  assert.match(unknown, /지난번 정보로 채웠어요/);
});

test("두 입력 폼은 같은 칸 이름으로 고르기를 쓴다", () => {
  const input = read("components/ai-saju/start/input-step.tsx");
  const chat = read("components/ai-saju/chat/chat-birth-form.tsx");
  const room = read("components/ai-saju/chat/chat-room.tsx");
  assert.match(input, /BirthSelect/);
  assert.match(chat, /BirthSelect/);
  assert.match(input, /disabled=\{birthForm\.timeUnknown\}/);
  assert.match(chat, /disabled=\{draft\.timeUnknown\}/);
  assert.match(input, /지난번 정보로 채웠어요/);
  assert.match(input, /바로 시작/);
  assert.match(input, /무료 풀이 보기/);
  assert.match(chat, /바로 시작/);
  assert.match(chat, /이 사주로 대화하기/);
  assert.match(chat, /loadLatestMemberBirth/);
  assert.equal(room.includes("loadLatestMemberBirth"), false);
  for (const field of ["year", "month", "day", "hour", "minute"]) {
    assert.match(input, new RegExp(`name="${field}"`));
    assert.match(chat, new RegExp(`name="${field}"`));
  }
});

test("상담권 문구는 장수, 남은 질문, 가장 이른 만료일을 나눈다", () => {
  const early = "2026-12-19T15:00:00.000Z";
  const later = "2027-01-15T00:00:00.000Z";
  assert.deepEqual(
    text.usablePassLabel([
      {
        status: "사용 가능",
        remaining: 10,
        questionsTotal: 10,
        expiresAt: later,
      },
      {
        status: "사용 가능",
        remaining: 4,
        questionsTotal: 10,
        expiresAt: early,
      },
      {
        status: "만료",
        remaining: 3,
        questionsTotal: 10,
        expiresAt: "2026-01-01T00:00:00.000Z",
      },
      {
        status: "사용 완료",
        remaining: 0,
        questionsTotal: 10,
        expiresAt: early,
      },
    ]),
    {
      headline: "상담권 2장 · 남은 질문 14개 · 12월 20일까지",
      hint: "상담권 1장으로 질문 10개를 할 수 있어요",
    },
  );
  assert.deepEqual(
    text.usablePassLabel([
      {
        status: "사용 가능",
        remaining: 9,
        questionsTotal: 10,
        expiresAt: "2026-12-22T15:00:00.000Z",
      },
    ]),
    {
      headline: "상담권 1장 · 남은 질문 9개 · 12월 23일까지",
      hint: "상담권 1장으로 질문 10개를 할 수 있어요",
    },
  );
  assert.deepEqual(
    text.usablePassLabel([
      {
        status: "사용 가능",
        remaining: 1,
        questionsTotal: 8,
        expiresAt: "2026-01-04T15:00:00.000Z",
      },
    ]),
    {
      headline: "상담권 1장 · 남은 질문 1개 · 1월 5일까지",
      hint: "상담권 1장으로 질문 8개를 할 수 있어요",
    },
  );
  assert.equal(text.usablePassLabel([]), null);
  assert.equal(
    text.usablePassLabel([
      {
        status: "사용 가능",
        remaining: 0,
        questionsTotal: 10,
        expiresAt: early,
      },
    ]),
    null,
  );
});

test("최근 사주는 로그인한 본인 대화방만 읽는다", async () => {
  const source = read("lib/ai-saju/latest-member-birth.ts");
  const gate = source.indexOf(
    "if (error || !user || user.is_anonymous) return null",
  );
  const admin = source.indexOf("createAdminClient()");
  assert.ok(gate >= 0 && admin > gate);
  assert.match(source, /\.eq\("user_id", userId\)/);
  assert.equal(source.includes("guest_key_hash"), false);
  assert.equal(source.includes('select("*")'), false);
  assert.match(source, /user_id, gender, birth_input/);

  const member = { id: ownId, is_anonymous: false };
  const own = await readLatest(
    member,
    null,
    birthRow(solarBirth(), ownId, "female"),
  );
  assert.deepEqual(own.saved, {
    calendar: "solar",
    year: 1992,
    month: 8,
    day: 15,
    isLeapMonth: false,
    hour: 14,
    minute: 30,
    gender: "female",
  });
  assert.equal("user_id" in own.saved, false);
  assert.equal("chart" in own.saved, false);
  assert.equal(own.calls.admin, 1);
  assert.deepEqual(own.calls.queries, [
    {
      table: "saju_chat_threads",
      select: "user_id, gender, birth_input",
      filters: [["eq", "user_id", ownId]],
      orders: [
        ["last_used_at", { ascending: false }],
        ["id", { ascending: false }],
      ],
      limit: 1,
    },
  ]);

  const lunar = await readLatest(
    member,
    null,
    birthRow(
      {
        calendar: "lunar",
        year: 1995,
        month: 8,
        day: 30,
        isLeapMonth: true,
        hour: 0,
        minute: 0,
      },
      ownId,
      "male",
    ),
  );
  assert.equal(lunar.saved.day, 30);
  assert.equal(lunar.saved.hour, 0);
  assert.equal(lunar.saved.minute, 0);
  assert.equal(lunar.saved.isLeapMonth, true);

  const stranger = await readLatest(
    member,
    null,
    birthRow(solarBirth(), otherId),
  );
  assert.equal(stranger.saved, null);
  const guest = await readLatest(member, null, birthRow(solarBirth(), null));
  assert.equal(guest.saved, null);
  assert.equal(guest.calls.queries[0].filters.length, 1);
  assert.equal(guest.calls.queries[0].filters[0][1], "user_id");
});

test("세션이 없거나 기록이 깨지면 조회하지 않거나 빈 값으로 둔다", async () => {
  const member = { id: ownId, is_anonymous: false };
  const cases = [
    [{ id: ownId, is_anonymous: true }, null],
    [null, null],
    [member, { name: "AuthSessionMissingError" }],
    [{ id: "not-a-uuid", is_anonymous: false }, null],
  ];
  for (const [user, authError] of cases) {
    const result = await readLatest(user, authError, birthRow(solarBirth()));
    assert.equal(result.saved, null);
    assert.equal(result.calls.admin, 0);
  }

  const broken = [
    solarBirth({ day: 31, month: 2, year: 2023 }),
    solarBirth({ year: 1929 }),
    solarBirth({ isLeapMonth: true }),
    solarBirth({ hour: 9, minute: null }),
    solarBirth({ calendar: "lunar", day: 31 }),
  ];
  for (const birth of broken) {
    const result = await readLatest(member, null, birthRow(birth));
    assert.equal(result.saved, null);
  }

  const failed = await readLatest(member, null, birthRow(solarBirth()), {
    message: "hidden",
  });
  assert.equal(failed.saved, null);
});

function range(start, end) {
  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}
