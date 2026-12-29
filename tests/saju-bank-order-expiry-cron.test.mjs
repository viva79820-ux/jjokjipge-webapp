import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);
const reportRpc = "expire_saju_order_deposits";
const chatRpc = "expire_saju_chat_unpaid_orders";
const endpoint = "/api/cron/expire-saju-orders";
const fixtureSecret = "mock-cron-value";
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
const route = compile("app/api/cron/expire-saju-orders/route.ts");

function loadRoute(secret, createAdminClient) {
  const exports = {};
  const dependencies = {
    "@/lib/reservations/cron-auth": auth,
    "@/lib/supabase/admin": { createAdminClient },
  };
  new Function("require", "exports", "process", route)(
    (name) => {
      assert.ok(Object.hasOwn(dependencies, name), name);
      return dependencies[name];
    },
    exports,
    { env: { CRON_SECRET: secret } },
  );
  return exports.GET;
}

function request(authorization = `Bearer ${fixtureSecret}`) {
  return new Request(`http://localhost${endpoint}`, {
    headers: authorization === null ? {} : { authorization },
  });
}

test("인증 헤더가 없거나 일치하지 않으면 DB 연결 전에 거절한다", async () => {
  let created = 0;
  for (const [secret, header] of [
    [fixtureSecret, null],
    [fixtureSecret, "Bearer wrong-value"],
    [undefined, `Bearer ${fixtureSecret}`],
  ]) {
    const GET = loadRoute(secret, () => {
      created += 1;
    });
    const response = await GET(request(header));
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(await response.text(), "");
  }
  assert.equal(created, 0);
});

test("한 시각을 두 DB 함수에 전달하고 정수 건수만 응답한다", async (t) => {
  const now = "2026-12-09T04:30:00.000Z";
  t.mock.timers.enable({ apis: ["Date"], now: new Date(now) });
  const rpc = t.mock.fn(async (name) => ({
    data: name === reportRpc ? 3 : 0,
    error: null,
    customer: privateText,
  }));
  const GET = loadRoute(fixtureSecret, () => ({ rpc }));

  const response = await GET(request());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(
    rpc.mock.calls.map(({ arguments: args }) => args),
    [
      [reportRpc, { p_now: now }],
      [chatRpc, { p_now: now }],
    ],
  );
  assert.deepEqual(await response.json(), {
    report: { count: 3 },
    chat: { count: 0 },
  });
});

test("결과지 함수가 오류를 반환해도 상담권 함수를 실행하고 오류 내용을 숨긴다", async (t) => {
  const rpc = t.mock.fn(async (name) =>
    name === reportRpc
      ? {
          error: {
            code: privateText,
            message: privateText,
            details: privateText,
          },
        }
      : { data: 2, error: null },
  );
  const GET = loadRoute(fixtureSecret, () => ({ rpc }));

  const response = await GET(request());
  assert.equal(response.status, 500);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(rpc.mock.callCount(), 2);
  assert.deepEqual(await response.json(), {
    report: { code: "rpc_failed" },
    chat: { count: 2 },
  });
});

test("상담권 호출이 예외를 던져도 결과지 건수와 오류 코드만 응답한다", async () => {
  const GET = loadRoute(fixtureSecret, () => ({
    async rpc(name) {
      if (name === chatRpc) throw new Error(privateText);
      return { data: 1, error: null };
    },
  }));

  const response = await GET(request());
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), {
    report: { count: 1 },
    chat: { code: "rpc_failed" },
  });
});

test("건수 대신 개인정보가 있는 값이 반환되면 고정 오류 코드만 응답한다", async () => {
  const GET = loadRoute(fixtureSecret, () => ({
    async rpc() {
      return { data: { count: 1, customer: privateText }, error: null };
    },
  }));
  const response = await GET(request());
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), {
    report: { code: "invalid_count" },
    chat: { code: "invalid_count" },
  });
});

test("관리자 클라이언트를 만들 수 없을 때 오류 코드만 응답한다", async () => {
  const GET = loadRoute(fixtureSecret, () => {
    throw new Error(privateText);
  });
  const response = await GET(request());
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { code: "admin_client_failed" });
});

test("주문 만료 크론을 기존 세 예약과 다른 분에 추가한다", () => {
  const { crons } = JSON.parse(
    readFileSync(new URL("../vercel.json", import.meta.url), "utf8"),
  );
  assert.deepEqual(
    crons.filter(
      ({ path }) =>
        path !== endpoint &&
        path !== "/api/cron/expire-kcp-pending" &&
        path !== "/api/cron/expire-points" &&
        path !== "/api/cron/grant-signup-points" &&
        path !== "/api/cron/expire-point-charge-orders",
    ),
    [
      { path: "/api/cron/expire-reservations", schedule: "0 * * * *" },
      { path: "/api/lectures/storage-check", schedule: "0 18 * * *" },
      { path: "/api/cron/saju-retention", schedule: "0 19 * * *" },
    ],
  );
  assert.deepEqual(
    crons.filter(({ path }) => path === endpoint),
    [{ path: endpoint, schedule: "30 * * * *" }],
  );
});
