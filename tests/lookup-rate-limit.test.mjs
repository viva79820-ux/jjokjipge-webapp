import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import * as net from "node:net";
import test from "node:test";
import {
  lookupAttemptFixture,
  lookupFixtureSecret,
} from "./member-auth-mock.mjs";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const { createClient } = require("@supabase/supabase-js");
const serviceKey = "fixture-rate-limit-service";
const retryText = "잠시 후 다시 시도해 주세요.";
const verified = { data: { id: "fixture" }, error: null };
const mismatch = { data: null, error: null };
const limited = { limited: true };

function harness(t, { secret = lookupFixtureSecret } = {}) {
  const modules = new Map();
  const serveAttempts = lookupAttemptFixture(serviceKey);
  let privateReads = 0;
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (url.pathname === "/rest/v1/saju_lookup_attempts") {
      serveAttempts(req, res, url).catch(() => res.writeHead(500).end());
    } else {
      privateReads++;
      res.writeHead(200, { "content-type": "application/json" }).end("[]");
    }
  });
  let fault = () => undefined;
  function createAdminClient() {
    return createClient(
      `http://127.0.0.1:${server.address().port}`,
      serviceKey,
      {
        auth: { persistSession: false },
        global: {
          fetch: async (input, init) =>
            (await fault(init.method)) ?? fetch(input, init),
        },
      },
    );
  }
  let requestHeaders = new Headers({ "x-forwarded-for": "192.0.2.1" });
  const adapters = {
    "server-only": {},
    "next/headers": { headers: async () => requestHeaders },
    "node:net": net,
    "node:crypto": require("node:crypto"),
    "@/lib/email/notify-admin": { scheduleAdminNotice() {} },
    "@/lib/supabase/admin": { createAdminClient },
    "@/lib/supabase/server": {},
    "@/lib/payments/bank-account": {},
  };
  function load(url) {
    if (modules.has(url.href)) return modules.get(url.href);
    const exports = {};
    const compiled = ts.transpileModule(readFileSync(url, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    new Function("require", "exports", "process", compiled)(
      (name) =>
        Object.hasOwn(adapters, name)
          ? adapters[name]
          : load(
              new URL(
                name.startsWith("@/") ? `../${name.slice(2)}.ts` : `${name}.ts`,
                name.startsWith("@/") ? import.meta.url : url,
              ),
            ),
      exports,
      { env: { SAJU_ACCESS_SECRET: secret } },
    );
    modules.set(url.href, exports);
    return exports;
  }
  const start = new Promise((resolve) =>
    server.listen(0, "127.0.0.1", resolve),
  );
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const read = (file) => load(new URL(`../lib/${file}.ts`, import.meta.url));
  return {
    start,
    read,
    attempt: read("lookup-limit").readWithLookupLimit,
    useHeaders: (values) => (requestHeaders = new Headers(values)),
    failStorage: (handler) => (fault = handler),
    privateReads: () => privateReads,
  };
}

test("접속 주소별 전체 10회까지 통과하고 10분이 지나면 다시 허용한다", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date("2026-12-21T06:00:00Z"),
  });
  const h = harness(t);
  await h.start;
  for (let i = 0; i < 10; i++) {
    h.useHeaders({
      "x-vercel-forwarded-for": "192.0.2.1",
      "x-forwarded-for": `192.0.2.${100 + i}`,
    });
    assert.deepEqual(
      await h.attempt("reservation", `${i}`, async () => verified),
      verified,
    );
  }
  const read = t.mock.fn(async () => verified);
  assert.deepEqual(await h.attempt("reservation", "next", read), limited);
  assert.equal(read.mock.callCount(), 0);
  t.mock.timers.tick(10 * 60_000 + 1);
  assert.deepEqual(await h.attempt("reservation", "next", read), verified);
  assert.equal(read.mock.callCount(), 1);
});

test("같은 번호는 주소가 달라도 실패 5회 뒤 차단하고 성공은 실패 수를 늘리거나 초기화하지 않는다", async (t) => {
  const h = harness(t);
  await h.start;
  const attempt = (ip, result) => {
    h.useHeaders({ "x-forwarded-for": `192.0.2.${ip}` });
    return h.attempt("order", "same-number", async () => result);
  };
  for (let i = 1; i <= 4; i++)
    assert.deepEqual(await attempt(i, mismatch), mismatch);
  for (let i = 5; i <= 11; i++)
    assert.deepEqual(await attempt(i, verified), verified);
  assert.deepEqual(await attempt(12, mismatch), mismatch);
  assert.deepEqual(await attempt(13, verified), limited);
  assert.deepEqual(
    await h.attempt("order", "other-number", async () => verified),
    verified,
  );
});

test("접속 주소와 번호의 제한은 조회 종류별로 분리한다", async (t) => {
  const h = harness(t);
  await h.start;
  for (let i = 0; i < 5; i++) {
    assert.deepEqual(
      await h.attempt("reservation", "same-number", async () => mismatch),
      mismatch,
    );
    assert.deepEqual(
      await h.attempt("reservation", `${i}`, async () => verified),
      verified,
    );
  }
  assert.deepEqual(
    await h.attempt("reservation", "same-number", async () => verified),
    limited,
  );
  for (const kind of ["order", "inquiry"])
    assert.deepEqual(
      await h.attempt(kind, "same-number", async () => verified),
      verified,
    );
  const saju = h.read("ai-saju/lookup-limit");
  assert.equal(
    await saju.isLookupLocked(saju.hashClientKey("192.0.2.1")),
    false,
  );
});

test("저장소 읽기·쓰기 실패와 불명확한 집계는 개인정보 조회 전에 차단한다", async (t) => {
  const h = harness(t);
  await h.start;
  const read = t.mock.fn(async () => verified);
  const denied = () => new Response(null, { status: 403 });
  h.failStorage((method) => (method === "HEAD" ? denied() : undefined));
  assert.deepEqual(await h.attempt("inquiry", "number", read), limited);
  h.failStorage((method) =>
    method === "HEAD" ? new Response(null) : undefined,
  );
  assert.deepEqual(await h.attempt("inquiry", "number", read), limited);
  h.failStorage((method) => (method === "POST" ? denied() : undefined));
  assert.deepEqual(await h.attempt("inquiry", "number", read), limited);

  let counts = 0;
  h.failStorage((method) =>
    method === "HEAD" && ++counts > 2 ? denied() : undefined,
  );
  assert.deepEqual(await h.attempt("inquiry", "number", read), limited);
  assert.equal(read.mock.callCount(), 0);

  h.failStorage((method) => (method === "DELETE" ? denied() : undefined));
  assert.deepEqual(await h.attempt("inquiry", "number", read), limited);
  assert.equal(read.mock.callCount(), 1);
});

test("개인정보 조회 오류는 번호 불일치 횟수에 포함하지 않는다", async (t) => {
  const h = harness(t);
  await h.start;
  const error = { data: null, error: { code: "XX000" } };
  for (let i = 0; i < 6; i++)
    assert.deepEqual(
      await h.attempt("order", "number", async () => error),
      error,
    );
  assert.deepEqual(
    await h.attempt("order", "number", async () => verified),
    verified,
  );
});

test("비밀값이 없으면 개인정보 조회를 시작하지 않는다", async (t) => {
  t.mock.method(console, "error", () => {});
  const h = harness(t, { secret: "" });
  await h.start;
  const read = t.mock.fn(async () => verified);
  assert.deepEqual(await h.attempt("reservation", "number", read), limited);
  assert.equal(read.mock.callCount(), 0);
});

for (const [label, limit, numberFor] of [
  ["번호", 5, () => "same-number"],
  ["접속 주소", 10, (index) => `${index}`],
]) {
  test(
    `동시 조회도 ${label} 한도보다 많이 개인정보를 읽지 않는다`,
    { timeout: 10_000 },
    async (t) => {
      const h = harness(t);
      await h.start;
      const batchSize = limit + 2;
      let inserts = 0;
      const barrier = Promise.withResolvers();
      h.failStorage((method) => {
        if (method === "POST") {
          if (++inserts === batchSize) barrier.resolve();
          // Allow every initial check to finish before committing any insert.
          return barrier.promise.then(() => undefined);
        }
      });
      const read = t.mock.fn(async () => mismatch);
      const results = await Promise.all(
        Array.from({ length: batchSize }, (_, index) =>
          h.attempt("order", numberFor(index), read),
        ),
      );
      assert.ok(results.some((result) => "limited" in result));
      assert.ok(read.mock.callCount() <= limit);
    },
  );
}

for (const [file, name, field, prefix] of [
  ["reservations/lookup/actions", "lookupReservation", "reservationNo", "R"],
  ["orders/lookup/actions", "lookupOrder", "orderNo", "O"],
  ["inquiries/actions", "lookupInquiry", "inquiryNo", "I"],
]) {
  test(`${name}: 정규화한 번호로 제한하고 저장소 차단 시 개인정보를 읽지 않는다`, async (t) => {
    const h = harness(t);
    await h.start;
    const lookup = h.read(file)[name];
    const form = new FormData();
    form.set("email", "guest@example.invalid");
    form.set(field, ` ${prefix.toLowerCase()}-20261221-0001 `);
    for (let i = 0; i < 5; i++)
      assert.match((await lookup(form)).message, /이메일을 다시 확인해 주세요/);
    form.set(field, `${prefix}-20261221-0001`);
    assert.deepEqual(await lookup(form), { message: retryText });
    assert.equal(h.privateReads(), 5);
  });
}
