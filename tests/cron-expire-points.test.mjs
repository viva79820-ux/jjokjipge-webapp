import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);
const rpcName = "expire_points";
const endpoint = "/api/cron/expire-points";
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
const route = compile("app/api/cron/expire-points/route.ts");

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

test("만료 포인트 함수를 한 번 부르고 정수 건수만 응답한다", async (t) => {
  for (const count of [0, 7]) {
    const rpc = t.mock.fn(async () => ({
      data: count,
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
      [[rpcName, { p_limit: 500 }]],
    );
    assert.deepEqual(body, { count });
    assert.equal(JSON.stringify(body).includes(privateText), false);
  }
});

test("DB 오류는 고정 오류 코드만 응답하고 원문을 숨긴다", async (t) => {
  const rpc = t.mock.fn(async () => ({
    error: {
      code: privateText,
      message: privateText,
      details: privateText,
    },
  }));
  const GET = loadRoute(fixtureSecret, () => ({ rpc }));

  const response = await GET(request());
  const body = await response.json();
  assert.equal(response.status, 500);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(rpc.mock.callCount(), 1);
  assert.deepEqual(body, { code: "rpc_failed" });
  assert.equal(JSON.stringify(body).includes(privateText), false);
});

test("DB 호출이 예외를 던져도 오류 코드만 응답한다", async () => {
  const GET = loadRoute(fixtureSecret, () => ({
    async rpc() {
      throw new Error(privateText);
    },
  }));

  const response = await GET(request());
  const body = await response.json();
  assert.equal(response.status, 500);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(body, { code: "rpc_failed" });
  assert.equal(JSON.stringify(body).includes(privateText), false);
});

test("음수나 문자 반환값은 고정 오류 코드로 바꾼다", async () => {
  for (const invalid of [
    { count: 1, customer: privateText },
    privateText,
    -1,
    1.5,
    null,
    Number.MAX_SAFE_INTEGER + 2,
  ]) {
    const GET = loadRoute(fixtureSecret, () => ({
      async rpc() {
        return { data: invalid, error: null };
      },
    }));
    const response = await GET(request());
    const body = await response.json();
    assert.equal(response.status, 500);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(body, { code: "invalid_count" });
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

test("포인트 만료 크론은 매시 15분이고 기존 일정은 그대로다", () => {
  const { crons } = JSON.parse(
    readFileSync(new URL("../vercel.json", import.meta.url), "utf8"),
  );
  assert.deepEqual(crons, [
    { path: "/api/cron/expire-reservations", schedule: "0 * * * *" },
    { path: "/api/lectures/storage-check", schedule: "0 18 * * *" },
    { path: "/api/cron/expire-saju-orders", schedule: "30 * * * *" },
    { path: "/api/cron/expire-kcp-pending", schedule: "45 * * * *" },
    { path: "/api/cron/saju-retention", schedule: "0 19 * * *" },
    { path: endpoint, schedule: "15 * * * *" },
    { path: "/api/cron/grant-signup-points", schedule: "20 * * * *" },
    { path: "/api/cron/expire-point-charge-orders", schedule: "25 * * * *" },
  ]);
});
