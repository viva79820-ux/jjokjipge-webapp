import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);
const endpoint = "/api/cron/expire-point-charges";
const expireRpc = "expire_point_charge_orders";
const purgeRpc = "purge_point_charge_orders";
const secret = "fixture-cron-secret";
const privateText = "fixture-customer@example.invalid";

function compile(path) {
  const source = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  return ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
}

const auth = {};
new Function("require", "exports", compile("lib/reservations/cron-auth.ts"))(
  require,
  auth,
);
const feature = compile("lib/points/feature.ts");
const route = compile(`app${endpoint}/route.ts`);

function loadRoute(createAdminClient, envOverrides = {}) {
  const process = {
    env: { CRON_SECRET: secret, POINTS_ENABLED: "1", ...envOverrides },
  };
  const flags = {};
  new Function("require", "exports", "process", feature)(
    (name) => {
      assert.equal(name, "server-only");
      return {};
    },
    flags,
    process,
  );
  const exports = {};
  const dependencies = {
    "@/lib/points/feature": flags,
    "@/lib/reservations/cron-auth": auth,
    "@/lib/supabase/admin": { createAdminClient },
  };
  new Function("require", "exports", "process", route)(
    (name) => {
      assert.ok(Object.hasOwn(dependencies, name), name);
      return dependencies[name];
    },
    exports,
    process,
  );
  return exports.GET;
}

function request(authorization = `Bearer ${secret}`) {
  return new Request(`http://localhost${endpoint}?p_now=2999-01-01`, {
    headers: authorization === null ? {} : { authorization },
  });
}

async function assertFailure(response, code) {
  assert.equal(response.status, 500);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { code });
}

test("인증되지 않은 요청은 DB에 닿지 않는다", async (t) => {
  const createAdminClient = t.mock.fn();
  for (const [header, configuredSecret] of [
    [null, secret],
    ["Bearer wrong", secret],
    [`Bearer ${secret}`, ""],
  ]) {
    const response = await loadRoute(createAdminClient, {
      CRON_SECRET: configuredSecret,
    })(request(header));
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(await response.text(), "");
  }
  assert.equal(createAdminClient.mock.callCount(), 0);
});

test("포인트가 꺼져 있으면 관리자 DB 클라이언트를 만들지 않는다", async (t) => {
  const createAdminClient = t.mock.fn();
  for (const value of [undefined, "0"]) {
    const response = await loadRoute(createAdminClient, {
      POINTS_ENABLED: value,
      POINT_CHARGE_ENABLED: "1",
    })(request());
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), { cancelled: 0, deleted: 0 });
  }
  assert.equal(createAdminClient.mock.callCount(), 0);
});

test("충전만 닫으면 같은 서버 시각으로 순서대로 정리하고 건수만 응답한다", async (t) => {
  const now = "2026-12-29T07:25:00.000Z";
  t.mock.timers.enable({ apis: ["Date"], now: new Date(now) });
  let expired = false;
  const rpc = t.mock.fn(async (name) => {
    if (name === expireRpc) {
      await Promise.resolve();
      expired = true;
      return { data: 0 };
    }
    assert.equal(expired, true);
    return { data: 2, order: privateText };
  });
  const response = await loadRoute(() => ({ rpc }), {
    POINT_CHARGE_ENABLED: "0",
  })(request());

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { cancelled: 0, deleted: 2 });
  assert.deepEqual(
    rpc.mock.calls.map(({ arguments: args }) => args),
    [
      [expireRpc, { p_now: now }],
      [purgeRpc, { p_now: now }],
    ],
  );
});

test("한쪽이 실패해도 두 RPC를 한 번씩 호출하고 고정 오류 이름만 응답한다", async (t) => {
  for (const [rpcName, code] of [
    [expireRpc, "expire_failed"],
    [purgeRpc, "purge_failed"],
  ]) {
    for (const result of [
      async () => ({ error: { code: privateText, message: privateText } }),
      async () => {
        throw new Error(privateText);
      },
      ...[
        null,
        undefined,
        -1,
        0.5,
        "1",
        NaN,
        Infinity,
        {},
        Number.MAX_SAFE_INTEGER + 2,
      ].map((data) => async () => ({ data })),
    ]) {
      const rpc = t.mock.fn(async (name) =>
        name === rpcName ? result() : { data: 0 },
      );
      await assertFailure(await loadRoute(() => ({ rpc }))(request()), code);
      assert.deepEqual(
        rpc.mock.calls.map(({ arguments: [name] }) => name),
        [expireRpc, purgeRpc],
      );
    }
  }
});

test("회원 정보와 DB 오류 원문을 응답과 로그에 남기지 않는다", async (t) => {
  const logs = ["debug", "log", "info", "warn", "error"].map((method) =>
    t.mock.method(console, method, () => {}),
  );
  const GET = loadRoute(() => {
    throw new Error(privateText);
  });
  await assertFailure(await GET(request()), "admin_client_failed");

  const rpc = t.mock.fn(async () => ({
    data: { email: privateText },
    error: { code: privateText, message: privateText },
  }));
  await assertFailure(
    await loadRoute(() => ({ rpc }))(request()),
    "expire_failed",
  );
  assert.equal(rpc.mock.callCount(), 2);
  for (const log of logs) assert.equal(log.mock.callCount(), 0);
});

test("충전 주문 정리 크론은 매시 25분에 한 번만 등록한다", () => {
  const { crons } = JSON.parse(
    readFileSync(new URL("../vercel.json", import.meta.url), "utf8"),
  );
  assert.deepEqual(
    crons.filter(({ path }) => path === endpoint),
    [{ path: endpoint, schedule: "25 * * * *" }],
  );
  assert.equal(
    crons.filter(({ schedule }) => schedule.startsWith("25 ")).length,
    1,
  );
});
