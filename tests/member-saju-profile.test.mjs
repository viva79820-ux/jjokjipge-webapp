import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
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
    const compiled = ts
      .transpileModule(readFileSync(filename, "utf8").replace(/\r\n/g, "\n"), {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
        },
      })
      .outputText.replace(
        /import\(([^)]+)\)/g,
        "Promise.resolve().then(() => require($1))",
      );
    const commonjs = { exports: {} };
    cache.set(filename, commonjs);
    const parent = new URL(`file:///${filename.replaceAll("\\", "/")}`);
    new Function("require", "exports", "module", compiled)(
      (name) => {
        if (name === "server-only") return {};
        if (name.startsWith("next/") || name.startsWith("@supabase/")) {
          throw new Error(`Unexpected dependency: ${name}`);
        }
        if (name.startsWith(".") || name.startsWith("@/")) {
          return instantiate(resolveFile(name, parent));
        }
        return require(name);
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

const { seoulYear } = loadPure("components/ai-saju/birth-date-fields.ts");

function form(patch = {}) {
  const data = new FormData();
  const values = {
    calendar: "solar",
    year: "1992",
    month: "8",
    day: "15",
    hour: "14",
    minute: "30",
    gender: "male",
    consent: "on",
    ...patch,
  };
  for (const [key, value] of Object.entries(values)) {
    if (value == null) continue;
    data.append(key, value);
  }
  return data;
}

function setFlag(value) {
  if (value == null) delete process.env.MEMBER_SAJU_PROFILE_ENABLED;
  else process.env.MEMBER_SAJU_PROFILE_ENABLED = value;
}

let flagQueue = Promise.resolve();
function withFlag(work) {
  const run = flagQueue.then(work, work);
  flagQueue = run.then(
    () => {},
    () => {},
  );
  return run;
}

function profileRow(patch = {}) {
  return {
    user_id: ownId,
    gender: "male",
    calendar: "solar",
    birth_year: 1992,
    birth_month: 8,
    birth_day: 15,
    is_leap_month: false,
    birth_hour: 14,
    birth_minute: 30,
    ...patch,
  };
}

function chatRow() {
  return {
    user_id: ownId,
    gender: "female",
    birth_input: {
      calendar: "solar",
      year: 1990,
      month: 1,
      day: 15,
      isLeapMonth: false,
      hour: null,
      minute: null,
    },
  };
}

const savedChat = {
  calendar: "solar",
  year: 1990,
  month: 1,
  day: 15,
  isLeapMonth: false,
  hour: null,
  minute: null,
  gender: "female",
};

const savedProfile = {
  calendar: "solar",
  year: 1992,
  month: 8,
  day: 15,
  isLeapMonth: false,
  hour: 14,
  minute: 30,
  gender: "male",
};

test("화면과 문서는 저장 스위치와 동의 문구를 그대로 둔다", () => {
  const profile = read("lib/ai-saju/member-saju-profile.ts");
  const actions = read("lib/ai-saju/member-saju-profile-actions.ts");
  const latest = read("lib/ai-saju/latest-member-birth.ts");
  const page = read("app/(site)/ai-saju/me/page.tsx");
  const formSource = read("components/ai-saju/me/lookup-form.tsx");
  const panel = read("components/ai-saju/me/member-saju-profile-panel.tsx");
  for (const source of [profile, actions]) {
    assert.equal(source.includes("createAdminClient"), false);
    assert.equal(source.includes("service_role"), false);
    assert.equal(source.includes("SUPABASE_SECRET_KEY"), false);
  }
  assert.equal(profile.includes('select("*")'), false);
  assert.match(profile, /2026-12-member-saju-v1/);
  const gate = latest.indexOf(
    "if (error || !user || user.is_anonymous) return null",
  );
  const flag = latest.indexOf('MEMBER_SAJU_PROFILE_ENABLED === "1"');
  const admin = latest.indexOf("createAdminClient()");
  assert.ok(gate >= 0 && flag > gate && admin > flag);
  assert.match(latest, /user_id, gender, birth_input/);
  const saveAt = actions.indexOf("export async function saveMemberSajuProfile");
  const saveFlag = actions.indexOf(
    "if (!isMemberSajuProfileEnabled())",
    saveAt,
  );
  const saveSession = actions.indexOf("openMemberSession()", saveAt);
  assert.ok(saveFlag > saveAt && saveSession > saveFlag);
  assert.match(
    page,
    /profileEnabled \? Promise\.resolve\(null\) : loadLatestMemberBirth\(\)/,
  );
  assert.match(
    page,
    /profileEnabled \? loadMemberSajuProfile\(\) : Promise\.resolve\(null\)/,
  );
  assert.match(formSource, /MemberSajuProfilePanel/);
  assert.match(formSource, /aria-label="내 사주 정보"/);
  assert.match(formSource, /다른 정보로 새 상담/);
  for (const line of [
    "(선택) AI 사주 입력 정보 저장",
    "· 저장 항목: 성별, 생년월일(양력·음력, 윤달 여부), 태어난 시각(모르면 저장하지 않음)",
    "· 목적: AI 사주 결과지·대화 상담의 입력 칸을 채우기",
    "· 보관 기간: 직접 지우거나 회원 탈퇴할 때까지",
    "동의하지 않아도 AI 사주를 이용할 수 있으며, 그때는 매번 직접 입력합니다.",
    "저장한 사주 정보를 지울까요?",
  ]) {
    assert.equal(panel.includes(line), true, line);
  }
});

test("회원 사주 정보는 동의와 생일을 확인한 뒤 본인 행만 저장한다", async () => {
  await withFlag(async () => {
    const previous = process.env.MEMBER_SAJU_PROFILE_ENABLED;
    const originalError = console.error;
    const logs = [];
    console.error = (...args) => {
      logs.push(args);
    };
    const state = {
      user: { id: ownId, is_anonymous: false },
      authError: null,
      reads: 0,
      froms: [],
      upserts: [],
      deletes: [],
      upsertError: null,
      deleteError: null,
    };
    function resetIo() {
      state.user = { id: ownId, is_anonymous: false };
      state.authError = null;
      state.reads = 0;
      state.froms = [];
      state.upserts = [];
      state.deletes = [];
      state.upsertError = null;
      state.deleteError = null;
      logs.length = 0;
    }
    const createClient = async () => ({
      auth: {
        getUser: async () => {
          state.reads += 1;
          return { data: { user: state.user }, error: state.authError };
        },
      },
      from(table) {
        state.froms.push(table);
        return {
          upsert(row, options) {
            state.upserts.push({ row, options });
            return Promise.resolve({ error: state.upsertError });
          },
          delete() {
            return {
              eq(column, value) {
                state.deletes.push({ column, value });
                return Promise.resolve({ error: state.deleteError });
              },
            };
          },
          select() {
            return {
              eq() {
                return {
                  maybeSingle: async () => ({ data: null, error: null }),
                };
              },
            };
          },
        };
      },
    });
    const hooks = { "/lib/supabase/server.ts": { createClient } };
  const actions = load("../lib/ai-saju/member-saju-profile-actions.ts", hooks);
  const profile = load("../lib/ai-saju/member-saju-profile.ts", hooks);
    try {
      assert.equal(
        profile.MEMBER_SAJU_PROFILE_CONSENT_VERSION,
        "2026-12-member-saju-v1",
      );
      assert.equal(
        profile.MEMBER_SAJU_PROFILE_CONSENT_VERSION.length <= 40,
        true,
      );

      setFlag(null);
      resetIo();
      const disabled = await actions.saveMemberSajuProfile(null, form());
      assert.deepEqual(disabled, {
        ok: false,
        errors: { form: "사주 정보 저장을 사용할 수 없어요." },
      });
      assert.equal(state.reads, 0);
      assert.deepEqual(state.froms, []);
      const disabledDelete = await actions.deleteMemberSajuProfile();
      assert.deepEqual(disabledDelete, {
        ok: false,
        message: "사주 정보 저장을 사용할 수 없어요.",
      });
      assert.equal(state.reads, 0);

      for (const value of ["0", "true", "yes"]) {
        setFlag(value);
        assert.equal(profile.isMemberSajuProfileEnabled(), false);
      }
      setFlag("1");
      assert.equal(profile.isMemberSajuProfileEnabled(), true);

      resetIo();
      state.user = { id: ownId, is_anonymous: true };
      const anonymous = await actions.saveMemberSajuProfile(null, form());
      assert.deepEqual(anonymous, {
        ok: false,
        errors: { form: "로그인한 회원만 저장할 수 있어요." },
      });
      assert.deepEqual(state.froms, []);

      resetIo();
      const noConsent = await actions.saveMemberSajuProfile(
        null,
        form({ consent: null }),
      );
      assert.equal(noConsent.ok, false);
      assert.equal(noConsent.errors.consent, "저장에 동의해 주세요.");
      assert.deepEqual(state.froms, []);

      const thisYear = seoulYear(new Date());
      const future = await profile.parseMemberSajuProfileForm(
        form({
          year: String(thisYear + 1),
          month: "1",
          day: "1",
          timeUnknown: "on",
          hour: null,
          minute: null,
        }),
      );
      assert.equal(future.ok, false);
      assert.equal(
        future.errors.birth,
        "1930년부터 올해까지만 저장할 수 있어요.",
      );

      const early = await profile.parseMemberSajuProfileForm(
        form({ year: "1929", timeUnknown: "on", hour: null, minute: null }),
      );
      assert.equal(early.ok, false);
      assert.equal(
        early.errors.birth,
        "1930년부터 올해까지만 저장할 수 있어요.",
      );

      const partialTime = await profile.parseMemberSajuProfileForm(
        form({ minute: "" }),
      );
      assert.equal(partialTime.ok, false);
      assert.equal(
        partialTime.errors.birth,
        "태어난 시각을 다시 확인해 주세요.",
      );

      const missingDay = await profile.parseMemberSajuProfileForm(
        form({
          calendar: "lunar",
          year: "1990",
          month: "1",
          day: "30",
          timeUnknown: "on",
          hour: null,
          minute: null,
        }),
      );
      assert.equal(missingDay.ok, false);
      assert.equal(
        missingDay.errors.birth,
        "없는 날짜예요. 생년월일을 다시 확인해 주세요.",
      );

      const badLeap = await profile.parseMemberSajuProfileForm(
        form({
          calendar: "lunar",
          year: "1990",
          month: "1",
          day: "1",
          leapMonth: "on",
          timeUnknown: "on",
          hour: null,
          minute: null,
        }),
      );
      assert.equal(badLeap.ok, false);
      assert.equal(badLeap.errors.birth, "그해에는 그 달의 윤달이 없어요.");

      const currentYear = await actions.saveMemberSajuProfile(
        null,
        form({
          year: String(thisYear),
          month: "1",
          day: "1",
          gender: "female",
          timeUnknown: "on",
          hour: null,
          minute: null,
        }),
      );
      assert.equal(currentYear.ok, true);
      assert.equal(currentYear.profile.year, thisYear);
      assert.equal(currentYear.profile.hour, null);
      assert.equal(currentYear.profile.minute, null);

      resetIo();
      const saved = await actions.saveMemberSajuProfile(null, form());
      assert.deepEqual(saved, { ok: true, profile: savedProfile });
      assert.deepEqual(state.froms, ["member_saju_profiles"]);
      const row = state.upserts[0].row;
      assert.deepEqual(Object.keys(row).sort(), [
        "birth_day",
        "birth_hour",
        "birth_minute",
        "birth_month",
        "birth_year",
        "calendar",
        "consent_at",
        "consent_version",
        "gender",
        "is_leap_month",
        "user_id",
      ]);
      assert.equal(row.user_id, ownId);
      assert.equal(row.consent_version, "2026-12-member-saju-v1");
      assert.equal(Number.isNaN(Date.parse(row.consent_at)), false);
      assert.deepEqual(state.upserts[0].options, { onConflict: "user_id" });
      assert.equal(logs.length, 0);

      const leap = await actions.saveMemberSajuProfile(
        null,
        form({
          calendar: "lunar",
          year: "1990",
          month: "5",
          day: "1",
          leapMonth: "on",
          gender: "female",
          timeUnknown: "on",
          hour: null,
          minute: null,
        }),
      );
      assert.equal(leap.ok, true);
      assert.equal(leap.profile.isLeapMonth, true);
      assert.equal(leap.profile.calendar, "lunar");

      resetIo();
      state.upsertError = { message: "1992-08-15" };
      const failed = await actions.saveMemberSajuProfile(null, form());
      assert.deepEqual(failed, {
        ok: false,
        errors: { form: "저장하지 못했어요. 잠시 뒤 다시 시도해 주세요." },
      });
      assert.deepEqual(logs, [["member-saju-profile", "save"]]);

      resetIo();
      const removed = await actions.deleteMemberSajuProfile();
      assert.deepEqual(removed, { ok: true });
      assert.deepEqual(state.deletes, [{ column: "user_id", value: ownId }]);

      resetIo();
      state.user = null;
      const guestDelete = await actions.deleteMemberSajuProfile();
      assert.deepEqual(guestDelete, {
        ok: false,
        message: "로그인한 회원만 지울 수 있어요.",
      });
      assert.deepEqual(state.deletes, []);

      const missingClient = await profile.readOwnMemberSajuProfile({}, ownId);
      assert.equal(missingClient, null);
      const foreign = await profile.readOwnMemberSajuProfile(
        {
          from() {
            return {
              select() {
                return {
                  eq() {
                    return {
                      maybeSingle: async () => ({
                        data: profileRow({ user_id: otherId }),
                        error: null,
                      }),
                    };
                  },
                };
              },
            };
          },
        },
        ownId,
      );
      assert.equal(foreign, null);
      const partialRow = await profile.readOwnMemberSajuProfile(
        {
          from() {
            return {
              select() {
                return {
                  eq() {
                    return {
                      maybeSingle: async () => ({
                        data: profileRow({ birth_minute: null }),
                        error: null,
                      }),
                    };
                  },
                };
              },
            };
          },
        },
        ownId,
      );
      assert.equal(partialRow, null);
      const futureRow = await profile.readOwnMemberSajuProfile(
        {
          from() {
            return {
              select() {
                return {
                  eq() {
                    return {
                      maybeSingle: async () => ({
                        data: profileRow({
                          birth_year: thisYear + 1,
                          birth_hour: null,
                          birth_minute: null,
                        }),
                        error: null,
                      }),
                    };
                  },
                };
              },
            };
          },
        },
        ownId,
      );
      assert.equal(futureRow, null);
    } finally {
      console.error = originalError;
      setFlag(previous);
    }
  });
});

test("저장 값이 있으면 최근 대화방보다 먼저 채운다", async () => {
  await withFlag(async () => {
    const previous = process.env.MEMBER_SAJU_PROFILE_ENABLED;
    try {
      async function readLatest(flag, profile) {
        setFlag(flag);
        const adminCalls = { admin: 0 };
        const sessionCalls = { tables: [], userId: null };
      const { loadLatestMemberBirth } = load(
        "../lib/ai-saju/latest-member-birth.ts",
          {
            "/lib/supabase/server.ts": {
              createClient: async () => ({
                auth: {
                  getUser: async () => ({
                    data: { user: { id: ownId, is_anonymous: false } },
                    error: null,
                  }),
                },
                from(table) {
                  sessionCalls.tables.push(table);
                  return {
                    select() {
                      return {
                        eq(column, value) {
                          if (column === "user_id") sessionCalls.userId = value;
                          return {
                            maybeSingle: async () => ({
                              data: profile,
                              error: null,
                            }),
                          };
                        },
                      };
                    },
                  };
                },
              }),
            },
            "/lib/supabase/admin.ts": {
              createAdminClient() {
                adminCalls.admin += 1;
                const builder = {
                  select() {
                    return builder;
                  },
                  eq() {
                    return builder;
                  },
                  order() {
                    return builder;
                  },
                  limit() {
                    return builder;
                  },
                  maybeSingle() {
                    return Promise.resolve({ data: chatRow(), error: null });
                  },
                };
                return { from: () => builder };
              },
            },
          },
        );
        const saved = await loadLatestMemberBirth();
        return { saved, adminCalls, sessionCalls };
      }

      const off = await readLatest(null, profileRow());
      assert.deepEqual(off.saved, savedChat);
      assert.equal(off.adminCalls.admin, 1);
      assert.deepEqual(off.sessionCalls.tables, []);

      const missing = await readLatest("1", null);
      assert.deepEqual(missing.saved, savedChat);
      assert.equal(missing.adminCalls.admin, 1);
      assert.deepEqual(missing.sessionCalls.tables, ["member_saju_profiles"]);
      assert.equal(missing.sessionCalls.userId, ownId);

      const preferred = await readLatest("1", profileRow());
      assert.deepEqual(preferred.saved, savedProfile);
      assert.equal(preferred.adminCalls.admin, 0);

      const invalid = await readLatest(
        "1",
        profileRow({ birth_hour: 14, birth_minute: null }),
      );
      assert.deepEqual(invalid.saved, savedChat);
      assert.equal(invalid.adminCalls.admin, 1);
    } finally {
      setFlag(previous);
    }
  });
});
