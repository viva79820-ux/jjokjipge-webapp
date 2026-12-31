import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import ts from "typescript";

function compile(path) {
  const source = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  return ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
}

function load(output, imports = {}) {
  const exports = {};
  new Function("require", "exports", output)((name) => {
    assert.ok(Object.hasOwn(imports, name), name);
    return imports[name];
  }, exports);
  return exports;
}

const fields = load(compile("lib/admin/point-settings.ts"));
const actions = compile("lib/admin/point-settings-actions.ts");
const loader = compile("app/admin/(panel)/point-settings/data.ts");
const original = {
  signup_points: 0,
  review_points: 0,
  bonus_percent_10000: 0,
  bonus_percent_30000: 3,
  bonus_percent_50000: 5,
  bonus_percent_100000: 10,
};
const adminId = "11111111-0000-4000-8000-000000000001";
const removedId = "11111111-0000-4000-8000-000000000002";
const login = new Error("admin login redirect");

function submission(next = {}, baseline = {}) {
  const form = new FormData();
  for (const [key, value] of Object.entries({ ...original, ...baseline })) {
    form.set(`original_${key}`, String(value));
  }
  for (const [key, value] of Object.entries({ ...original, ...next })) {
    form.set(key, String(value));
  }
  return form;
}

function fixture({
  role = "admin",
  pointsEnabled = true,
  current = original,
  history = [],
  profiles = [],
  fail,
  saveCount = 1,
} = {}) {
  const calls = [];
  const requests = [];
  const invalid = fail === "POINT_SETTING_INVALID_INPUT";
  const options = {
    auth: { persistSession: false },
    global: {
      async fetch(input, init) {
        const url = new URL(input);
        const name = url.pathname.split("/").at(-1);
        calls.push(name);
        requests.push({
          name,
          authorization: new Headers(init.headers).get("authorization"),
          query: url.searchParams,
          body: init.body,
        });

        if (fail === name || (invalid && name === "update_point_settings")) {
          return Response.json(
            { message: invalid ? fail : "fixture unavailable" },
            { status: invalid ? 400 : 500 },
          );
        }
        switch (name) {
          case "get_point_settings":
            assert.equal(init.method, "POST");
            return Response.json(current);
          case "update_point_settings":
            assert.equal(init.method, "POST");
            return Response.json(saveCount);
          case "point_setting_changes":
            assert.equal(init.method, "GET");
            return Response.json(
              history.slice(0, Number(url.searchParams.get("limit"))),
            );
          case "profiles":
            assert.equal(init.method, "GET");
            return Response.json(profiles);
          default:
            assert.fail(`Unexpected operation: ${name}`);
        }
      },
    },
  };
  const sessionDb = createClient(
    "http://mock.invalid",
    "fixture-session",
    options,
  );
  const serviceDb = createClient(
    "http://mock.invalid",
    "fixture-service",
    options,
  );

  const auth = {
    async requireAdmin() {
      calls.push("requireAdmin");
      if (role === "guest") throw login;
      return role === "admin" ? { userId: adminId } : null;
    },
  };
  const shared = {
    "server-only": {},
    "@/lib/supabase/admin": {
      createAdminClient() {
        calls.push("createAdminClient");
        return serviceDb;
      },
    },
    "@/lib/supabase/server": {
      async createClient() {
        calls.push("createClient");
        return sessionDb;
      },
    },
  };
  return {
    calls,
    requests,
    ...load(loader, {
      ...shared,
      "@/lib/admin/auth": auth,
      "@/lib/admin/point-settings": fields,
    }),
    ...load(actions, {
      ...shared,
      "@/lib/points/feature": { isPointsEnabled: () => pointsEnabled },
      "./auth": auth,
      "./point-settings": fields,
      "next/cache": {
        revalidatePath(path) {
          assert.equal(path, "/admin/point-settings");
          calls.push("revalidatePath");
        },
      },
    }),
  };
}

test("비로그인과 일반 회원은 설정·기록을 읽거나 저장할 수 없다", async () => {
  const guest = fixture({ role: "guest" });
  await assert.rejects(guest.loadPointSettings(), (error) => error === login);
  await assert.rejects(
    guest.updatePointSettings(submission({ signup_points: 1 })),
    (error) => error === login,
  );
  assert.deepEqual(guest.calls, ["requireAdmin", "requireAdmin"]);

  const member = fixture({ role: "user", pointsEnabled: false });
  assert.equal((await member.loadPointSettings()).status, "denied");
  assert.deepEqual(
    await member.updatePointSettings(submission({ signup_points: 1 })),
    { status: "denied", message: "관리자 권한이 필요합니다." },
  );
  assert.deepEqual(member.calls, ["requireAdmin", "requireAdmin"]);
});

test("포인트 기능이 꺼져 있으면 관리자 확인 뒤 조회와 저장을 건너뛴다", async () => {
  const db = fixture({ pointsEnabled: false });
  assert.deepEqual(
    await db.updatePointSettings(submission({ review_points: 1000 })),
    {
      status: "denied",
      message: "포인트 기능이 꺼져 있어 저장할 수 없습니다.",
    },
  );
  assert.deepEqual(db.calls, ["requireAdmin"]);
  assert.deepEqual(db.requests, []);
});

test("정수 범위를 검사하고 빈 값·소수·지수·누락·중복을 쓰기 전에 거부한다", async () => {
  for (const [name, invalid] of [
    ["signup_points", "10001"],
    ["review_points", "-1"],
    ["bonus_percent_10000", "31"],
    ["bonus_percent_30000", "1.5"],
    ["bonus_percent_50000", "5.0"],
    ["bonus_percent_100000", ""],
    ["signup_points", " "],
    ["review_points", "1e2"],
    ["original_review_points", ""],
    ["original_bonus_percent_30000", "31"],
  ]) {
    const form = submission({ signup_points: 1 });
    form.set(name, invalid);
    const db = fixture();
    assert.equal((await db.updatePointSettings(form)).status, "invalid", name);
    assert.deepEqual(db.calls, ["requireAdmin"], name);
  }

  const form = submission({ signup_points: 1 });
  form.delete("original_review_points");
  const db = fixture();
  assert.equal((await db.updatePointSettings(form)).status, "invalid");
  form.append("original_review_points", "0");
  form.append("signup_points", "2");
  assert.equal((await db.updatePointSettings(form)).status, "invalid");
  assert.deepEqual(db.calls, ["requireAdmin", "requireAdmin"]);
});

test("숫자로 바뀐 항목이 없으면 조회와 저장을 모두 건너뛴다", async () => {
  const db = fixture();
  const result = await db.updatePointSettings(
    submission({ bonus_percent_100000: "010" }),
  );
  assert.equal(result.status, "unchanged");
  assert.deepEqual(db.calls, ["requireAdmin"]);
});

test("최신 값을 다시 읽고 확인한 여섯 값과 세션 관리자 ID만 저장한다", async () => {
  const db = fixture({ saveCount: 3 });
  const next = {
    signup_points: 10_000,
    bonus_percent_10000: 30,
    bonus_percent_100000: 0,
  };
  const form = submission(next);
  form.set("p_admin_id", removedId);
  form.set("adminId", removedId);
  const result = await db.updatePointSettings(form);
  assert.deepEqual(result, {
    status: "saved",
    message: "3개 항목을 저장했습니다.",
    settings: { ...original, ...next },
  });
  assert.deepEqual(db.calls, [
    "requireAdmin",
    "createAdminClient",
    "get_point_settings",
    "update_point_settings",
    "revalidatePath",
  ]);
  assert.deepEqual(
    db.requests.map(({ authorization }) => authorization),
    ["Bearer fixture-service", "Bearer fixture-service"],
  );
  assert.deepEqual(JSON.parse(db.requests[1].body), {
    p_signup_points: 10_000,
    p_review_points: 0,
    p_bonus_percent_10000: 30,
    p_bonus_percent_30000: 3,
    p_bonus_percent_50000: 5,
    p_bonus_percent_100000: 0,
    p_admin_id: adminId,
  });
});

test("바꾸지 않은 항목이라도 최초 값과 하나라도 다르면 덮어쓰지 않는다", async () => {
  for (const key of Object.keys(original)) {
    const db = fixture({ current: { ...original, [key]: original[key] + 1 } });
    const result = await db.updatePointSettings(
      submission({ signup_points: 1000 }),
    );
    assert.equal(result.status, "reload", key);
    assert.match(result.message, /다른 관리자.*새로고침/);
    assert.deepEqual(db.calls, [
      "requireAdmin",
      "createAdminClient",
      "get_point_settings",
    ]);
  }
});

test("설정 조회 실패·빈 결과·누락된 값은 0으로 대체하거나 저장하지 않는다", async () => {
  for (const failure of [
    { fail: "get_point_settings" },
    { current: null },
    { current: { ...original, review_points: null } },
    { current: { ...original, bonus_percent_10000: "0" } },
  ]) {
    const db = fixture(failure);
    assert.deepEqual(await db.loadPointSettings(), { status: "unavailable" });
    const result = await db.updatePointSettings(
      submission({ signup_points: 1000 }),
    );
    assert.equal(result.status, "reload");
    assert.match(result.message, /확인하지 못해 저장하지 않았습니다/);
    assert.ok(!db.calls.includes("update_point_settings"));
  }
});

test("저장 함수의 유효성 오류와 결과를 확인할 수 없는 경우를 구분한다", async () => {
  const form = submission({ review_points: 1000 });
  const invalid = fixture({ fail: "POINT_SETTING_INVALID_INPUT" });
  const unavailable = fixture({ fail: "update_point_settings" });
  const alreadySaved = fixture({ saveCount: 0 });
  assert.equal((await invalid.updatePointSettings(form)).status, "invalid");
  assert.equal((await unavailable.updatePointSettings(form)).status, "reload");
  assert.equal((await alreadySaved.updatePointSettings(form)).status, "reload");
  for (const db of [invalid, unavailable, alreadySaved]) {
    assert.ok(!db.calls.includes("revalidatePath"));
  }
});

test("최신 기록을 20개로 제한하고 프로필 이름만 조회하며 없으면 알 수 없음으로 표시한다", async () => {
  const history = Array.from({ length: 22 }, (_, index) => ({
    id: `row-${index}`,
    key: "signup_points",
    old_value: 0,
    new_value: 1,
    changed_by: index === 0 ? adminId : removedId,
    changed_at: "2026-12-29T04:30:00Z",
  }));
  const profiles = [{ id: adminId, name: "관리자 모형" }];
  const db = fixture({ history, profiles });
  const view = await db.loadPointSettings();
  assert.equal(view.status, "ready");
  assert.deepEqual(view.settings, original);
  assert.equal(view.changes.length, 20);
  assert.deepEqual(view.changes[0], {
    id: "row-0",
    field: fields.pointSettingFields[0],
    previous: 0,
    next: 1,
    changedAt: "2026-12-29T04:30:00Z",
    adminName: "관리자 모형",
  });
  assert.equal(view.changes[1].adminName, "알 수 없음");
  const historyRequest = db.requests.find(
    ({ name }) => name === "point_setting_changes",
  );
  assert.deepEqual(
    Object.fromEntries(
      db.requests.map(({ name, authorization }) => [name, authorization]),
    ),
    {
      get_point_settings: "Bearer fixture-service",
      point_setting_changes: "Bearer fixture-service",
      profiles: "Bearer fixture-session",
    },
  );
  assert.equal(historyRequest.query.get("order"), "changed_at.desc,id.desc");
  assert.equal(historyRequest.query.get("limit"), "20");
  const profileRequest = db.requests.find(({ name }) => name === "profiles");
  assert.equal(profileRequest.query.get("select"), "id,name");
  assert.equal(profileRequest.query.get("id"), `in.(${adminId},${removedId})`);

  for (const fail of ["point_setting_changes", "profiles"]) {
    assert.deepEqual(
      await fixture({ fail, history, profiles }).loadPointSettings(),
      {
        status: "unavailable",
      },
    );
  }
});

test("보너스에는 기본 충전 포인트를 포함하고 바뀐 항목만 고른다", () => {
  assert.equal(fields.formatChargedPoints(100_000, 10), "110,000포인트");
  assert.equal(fields.formatChargedPoints(50_000, 0), "50,000포인트");
  const changes = fields.changedPointSettings(original, {
    ...original,
    bonus_percent_100000: 30,
  });
  assert.deepEqual(
    changes.map(({ key }) => key),
    ["bonus_percent_100000"],
  );
});
