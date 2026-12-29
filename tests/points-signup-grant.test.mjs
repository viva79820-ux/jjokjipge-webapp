import assert from "node:assert/strict";
import { timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const root = new URL("../", import.meta.url);
const endpoint = "/api/cron/grant-signup-points";
const secret = "fixture-cron-secret";
const privateText = "fixture-member@example.invalid";
const tokenHash = "ab".repeat(28);
const user = {
  id: "12345678-1234-4234-8234-123456789012",
  email: privateText,
  email_confirmed_at: "2026-12-29T00:00:00Z",
};
const otherId = "98765432-4321-4321-8321-210987654321";
const confirmedOtp = { data: { user, session: { user } }, error: null };
const failedOtp = {
  data: { user: null, session: null },
  error: { code: "otp_expired", status: 403, message: privateText },
};

const compiled = new Map();
function loadModules(adapters, env, logError) {
  const modules = new Map();
  function load(url) {
    const key = url.href;
    if (modules.has(key)) return modules.get(key);
    if (!compiled.has(key)) {
      compiled.set(
        key,
        ts.transpileModule(readFileSync(url, "utf8"), {
          compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
          },
        }).outputText,
      );
    }
    const exports = {};
    modules.set(key, exports);
    new Function("require", "exports", "process", "console", compiled.get(key))(
      (name) => {
        if (Object.hasOwn(adapters, name)) return adapters[name];
        if (name.startsWith("@/"))
          return load(new URL(`${name.slice(2)}.ts`, root));
        if (name.startsWith(".")) return load(new URL(`${name}.ts`, url));
        assert.fail(`Unexpected dependency: ${name}`);
      },
      exports,
      { env },
      { error: logError },
    );
    return exports;
  }
  return (path) => load(new URL(path, root));
}

class Redirect extends Error {}

function harness(
  t,
  {
    enabled,
    cronSecret = secret,
    verify = async () => confirmedOtp,
    getUser = async () => ({ data: { user }, error: null }),
    runRpc = async () => ({ data: 1000, error: null }),
    adminError,
  } = {},
) {
  const calls = [];
  const logError = t.mock.fn();
  const rpc = t.mock.fn(async (...args) => {
    calls.push(["rpc", ...args]);
    return runRpc(...args);
  });
  const createAdminClient = t.mock.fn(() => {
    if (adminError) throw adminError;
    return { rpc };
  });
  const load = loadModules(
    {
      "server-only": {},
      "node:crypto": { timingSafeEqual },
      "next/cache": {
        revalidatePath: (...args) => calls.push(["revalidate", ...args]),
      },
      "next/headers": {},
      "next/navigation": {
        redirect(path) {
          throw new Redirect(path);
        },
        unstable_rethrow(error) {
          if (error instanceof Redirect) throw error;
        },
      },
      "./consents": {},
      "./session": {},
      "@/lib/supabase/admin": { createAdminClient },
      "@/lib/supabase/server": {
        createClient: async () => ({
          auth: {
            async verifyOtp(params) {
              calls.push(["verifyOtp", params]);
              return verify(params);
            },
            async getUser() {
              calls.push(["getUser"]);
              return getUser();
            },
            async signOut(params) {
              calls.push(["signOut", params]);
            },
          },
        }),
      },
    },
    { POINTS_ENABLED: enabled, CRON_SECRET: cronSecret },
    logError,
  );
  return {
    calls,
    createAdminClient,
    rpc,
    logError,
    async confirm(type = "email") {
      const { confirmEmail } = load("lib/member-auth/actions.ts");
      const form = new FormData();
      form.set("type", type);
      form.set("token_hash", tokenHash);
      form.set("userId", otherId);
      try {
        return await confirmEmail({}, form);
      } catch (error) {
        if (!(error instanceof Redirect)) throw error;
        return { redirect: error.message };
      }
    },
    cron(authorization = `Bearer ${secret}`) {
      const { GET } = load("app/api/cron/grant-signup-points/route.ts");
      return GET(
        new Request(`http://localhost${endpoint}`, {
          headers: authorization === null ? {} : { authorization },
        }),
      );
    },
  };
}

test("가입 인증 후 확인된 세션의 회원에게만 이동 전에 지급한다", async (t) => {
  for (const data of [1000, 0]) {
    const app = harness(t, {
      enabled: "1",
      runRpc: async () => ({ data, error: null }),
    });
    assert.deepEqual(await app.confirm(), { redirect: "/mypage" });
    assert.deepEqual(app.calls, [
      ["verifyOtp", { type: "email", token_hash: tokenHash }],
      ["getUser"],
      ["rpc", "grant_signup_points", { p_user_id: user.id }],
      ["revalidate", "/", "layout"],
    ]);
    assert.equal(app.createAdminClient.mock.callCount(), 1);
    assert.equal(app.logError.mock.callCount(), 0);
  }
});

test("스위치가 꺼져 있거나 비밀번호 재설정이면 지급 없이 기존 경로로 이동한다", async (t) => {
  for (const [enabled, type, path] of [
    [undefined, "email", "/mypage"],
    ["0", "email", "/mypage"],
    ["1", "recovery", "/auth/update-password"],
  ]) {
    const app = harness(t, { enabled });
    assert.deepEqual(await app.confirm(type), { redirect: path });
    assert.deepEqual(app.calls, [
      ["verifyOtp", { type, token_hash: tokenHash }],
      ["getUser"],
      ["revalidate", "/", "layout"],
    ]);
    assert.equal(app.createAdminClient.mock.callCount(), 0);
  }
});

test("인증 오류, 세션 누락, 미확인 이메일, 다른 회원 세션에는 지급하지 않는다", async (t) => {
  for (const [options, expected, actions] of [
    [{ verify: async () => failedOtp }, /만료됐거나 이미 사용/, ["verifyOtp"]],
    [
      { verify: async () => ({ data: { user, session: null }, error: null }) },
      /인증 링크를 확인하지 못했어요/,
      ["verifyOtp"],
    ],
    [
      {
        getUser: async () => ({
          data: { user: { ...user, email_confirmed_at: null } },
          error: null,
        }),
      },
      /로그인 상태를 확인하지 못했어요/,
      ["verifyOtp", "getUser", "signOut"],
    ],
    [
      { getUser: async () => ({ data: { user }, error: { status: 401 } }) },
      /로그인 상태를 확인하지 못했어요/,
      ["verifyOtp", "getUser", "signOut"],
    ],
    [
      {
        getUser: async () => ({
          data: { user: { ...user, id: otherId } },
          error: null,
        }),
      },
      null,
      ["verifyOtp", "getUser", "revalidate"],
    ],
  ]) {
    const app = harness(t, { enabled: "1", ...options });
    const result = await app.confirm();
    if (expected) assert.match(result.message, expected);
    else assert.deepEqual(result, { redirect: "/mypage" });
    assert.deepEqual(
      app.calls.map(([action]) => action),
      actions,
    );
    assert.equal(app.createAdminClient.mock.callCount(), 0);
  }
});

test("같은 인증 링크를 다시 눌러도 기존 세션으로 재지급하지 않는다", async (t) => {
  let used = false;
  const app = harness(t, {
    enabled: "1",
    verify: async () => {
      if (used) return failedOtp;
      used = true;
      return confirmedOtp;
    },
  });
  assert.deepEqual(await app.confirm(), { redirect: "/mypage" });
  assert.match((await app.confirm()).message, /만료됐거나 이미 사용/);
  assert.equal(app.createAdminClient.mock.callCount(), 1);
  assert.equal(app.rpc.mock.callCount(), 1);
});

test("지급 오류나 예외가 나도 가입 인증과 이동을 끝내고 고정 이름만 기록한다", async (t) => {
  for (const [options, rpcCount] of [
    [{ runRpc: async () => ({ error: { message: privateText } }) }, 1],
    [
      {
        runRpc: async () => {
          throw new Error(privateText);
        },
      },
      1,
    ],
    [{ adminError: new Error(privateText) }, 0],
  ]) {
    const app = harness(t, { enabled: "1", ...options });
    assert.deepEqual(await app.confirm(), { redirect: "/mypage" });
    assert.deepEqual(app.calls.at(-1), ["revalidate", "/", "layout"]);
    assert.equal(
      app.calls.some(([action]) => action === "signOut"),
      false,
    );
    assert.equal(app.rpc.mock.callCount(), rpcCount);
    assert.deepEqual(
      app.logError.mock.calls.map(({ arguments: args }) => args),
      [["signup_points_grant_failed"]],
    );
  }
});

function checkStatus(response, status) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get("cache-control"), "no-store");
}

test("크론 인증이 없거나 틀리면 스위치 상태와 무관하게 먼저 거절한다", async (t) => {
  for (const [enabled, cronSecret, header] of [
    ["1", secret, null],
    ["1", secret, "Bearer wrong-value"],
    ["1", "", `Bearer ${secret}`],
    ["0", secret, null],
  ]) {
    const app = harness(t, { enabled, cronSecret });
    const response = await app.cron(header);
    checkStatus(response, 401);
    assert.equal(await response.text(), "");
    assert.equal(app.createAdminClient.mock.callCount(), 0);
  }
});

test("스위치가 꺼진 크론은 관리자 연결 없이 0건을 응답한다", async (t) => {
  const app = harness(t, { enabled: "0" });
  const response = await app.cron();
  checkStatus(response, 200);
  assert.deepEqual(await response.json(), { count: 0 });
  assert.equal(app.createAdminClient.mock.callCount(), 0);
});

test("크론은 500명 한도로 한 번 호출하고 지급 인원만 응답한다", async (t) => {
  for (const count of [0, 23]) {
    const app = harness(t, {
      enabled: "1",
      runRpc: async () => ({ data: count, error: null, extra: privateText }),
    });
    const response = await app.cron();
    checkStatus(response, 200);
    assert.deepEqual(await response.json(), { count });
    assert.deepEqual(app.calls, [
      ["rpc", "grant_missing_signup_points", { p_limit: 500 }],
    ]);
  }
});

test("크론의 연결 및 DB 실패는 비공개 정보 없이 기존 오류 코드로 응답한다", async (t) => {
  for (const [options, code, rpcCount] of [
    [{ adminError: new Error(privateText) }, "admin_client_failed", 0],
    [
      { runRpc: async () => ({ error: { message: privateText } }) },
      "rpc_failed",
      1,
    ],
    [
      {
        runRpc: async () => {
          throw new Error(privateText);
        },
      },
      "rpc_failed",
      1,
    ],
  ]) {
    const app = harness(t, { enabled: "1", ...options });
    const response = await app.cron();
    checkStatus(response, 500);
    assert.deepEqual(await response.json(), { code });
    assert.equal(app.rpc.mock.callCount(), rpcCount);
  }
});

test("크론이 비정상 지급 인원을 받으면 오류로 응답한다", async (t) => {
  for (const data of [
    -1,
    1.5,
    "4",
    { count: 4, extra: privateText },
    null,
    Number.MAX_SAFE_INTEGER + 2,
  ]) {
    const app = harness(t, {
      enabled: "1",
      runRpc: async () => ({ data, error: null }),
    });
    const response = await app.cron();
    checkStatus(response, 500);
    assert.deepEqual(await response.json(), { code: "invalid_count" });
  }
});

test("가입 포인트 크론은 매시 20분에 한 번만 등록한다", () => {
  const { crons } = JSON.parse(
    readFileSync(new URL("vercel.json", root), "utf8"),
  );
  assert.deepEqual(
    crons.filter(({ path }) => path === endpoint),
    [{ path: endpoint, schedule: "20 * * * *" }],
  );
  assert.equal(
    crons.filter(({ schedule }) => schedule.startsWith("20 ")).length,
    1,
  );
});
