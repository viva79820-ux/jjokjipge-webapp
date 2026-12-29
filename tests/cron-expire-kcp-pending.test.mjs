import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);
const sajuRpc = "expire_saju_kcp_pending_orders";
const chatRpc = "expire_saju_chat_kcp_pending_orders";
const shopRpc = "expire_shop_kcp_pending_orders";
const endpoint = "/api/cron/expire-kcp-pending";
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
const route = compile("app/api/cron/expire-kcp-pending/route.ts");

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

test("한 시각을 세 DB 함수에 전달하고 정수 건수만 응답한다", async (t) => {
  const now = "2026-12-18T05:45:00.000Z";
  t.mock.timers.enable({ apis: ["Date"], now: new Date(now) });
  const counts = { [sajuRpc]: 3, [chatRpc]: 0, [shopRpc]: 8 };
  const rpc = t.mock.fn(async (name) => ({
    data: counts[name],
    error: null,
    customer: privateText,
  }));
  const GET = loadRoute(fixtureSecret, () => ({ rpc }));

  const response = await GET(request());
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(
    rpc.mock.calls.map(({ arguments: args }) => args),
    [
      [sajuRpc, { p_now: now }],
      [chatRpc, { p_now: now }],
      [shopRpc, { p_now: now }],
    ],
  );
  assert.deepEqual(body, {
    saju: { count: 3 },
    chat: { count: 0 },
    shop: { count: 8 },
  });
  assert.equal(JSON.stringify(body).includes(privateText), false);
});

test("한 함수가 오류를 반환해도 나머지 함수를 실행하고 오류 내용을 숨긴다", async (t) => {
  const rpc = t.mock.fn(async (name) =>
    name === chatRpc
      ? {
          error: {
            code: privateText,
            message: privateText,
            details: privateText,
          },
        }
      : { data: name === sajuRpc ? 4 : 1, error: null },
  );
  const GET = loadRoute(fixtureSecret, () => ({ rpc }));

  const response = await GET(request());
  const body = await response.json();
  assert.equal(response.status, 500);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(rpc.mock.callCount(), 3);
  assert.deepEqual(body, {
    saju: { count: 4 },
    chat: { code: "rpc_failed" },
    shop: { count: 1 },
  });
  assert.equal(JSON.stringify(body).includes(privateText), false);
});

test("한 함수가 예외를 던져도 나머지 건수와 오류 코드만 응답한다", async () => {
  const called = [];
  const GET = loadRoute(fixtureSecret, () => ({
    async rpc(name) {
      called.push(name);
      if (name === shopRpc) throw new Error(privateText);
      return { data: name === sajuRpc ? 2 : 5, error: null };
    },
  }));

  const response = await GET(request());
  const body = await response.json();
  assert.equal(response.status, 500);
  assert.deepEqual(called, [sajuRpc, chatRpc, shopRpc]);
  assert.deepEqual(body, {
    saju: { count: 2 },
    chat: { count: 5 },
    shop: { code: "rpc_failed" },
  });
  assert.equal(JSON.stringify(body).includes(privateText), false);
});

test("건수가 아닌 반환값은 고정 오류 코드로 바꾸고 나머지 함수는 계속 부른다", async () => {
  for (const invalid of [
    { count: 1, customer: privateText },
    privateText,
    -1,
    1.5,
    null,
    Number.MAX_SAFE_INTEGER + 2,
  ]) {
    const called = [];
    const GET = loadRoute(fixtureSecret, () => ({
      async rpc(name) {
        called.push(name);
        if (name === sajuRpc) return { data: invalid, error: null };
        return { data: name === chatRpc ? 6 : 7, error: null };
      },
    }));
    const response = await GET(request());
    const body = await response.json();
    assert.equal(response.status, 500);
    assert.deepEqual(called, [sajuRpc, chatRpc, shopRpc]);
    assert.deepEqual(body, {
      saju: { code: "invalid_count" },
      chat: { count: 6 },
      shop: { count: 7 },
    });
    assert.equal(JSON.stringify(body).includes(privateText), false);
  }
});

test("관리자 클라이언트를 만들 수 없을 때 오류 코드만 응답한다", async () => {
  const GET = loadRoute(fixtureSecret, () => {
    throw new Error(privateText);
  });
  const response = await GET(request());
  const body = await response.json();
  assert.equal(response.status, 500);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(body, { code: "admin_client_failed" });
  assert.equal(JSON.stringify(body).includes(privateText), false);
});

test("KCP 대기 만료 크론은 매시 45분이고 기존 일정은 그대로다", () => {
  const { crons } = JSON.parse(
    readFileSync(new URL("../vercel.json", import.meta.url), "utf8"),
  );
  assert.deepEqual(crons, [
    { path: "/api/cron/expire-reservations", schedule: "0 * * * *" },
    { path: "/api/lectures/storage-check", schedule: "0 18 * * *" },
    { path: "/api/cron/expire-saju-orders", schedule: "30 * * * *" },
    { path: endpoint, schedule: "45 * * * *" },
    { path: "/api/cron/saju-retention", schedule: "0 19 * * *" },
    { path: "/api/cron/expire-points", schedule: "15 * * * *" },
    { path: "/api/cron/grant-signup-points", schedule: "20 * * * *" },
    { path: "/api/cron/expire-point-charge-orders", schedule: "25 * * * *" },
  ]);
});
