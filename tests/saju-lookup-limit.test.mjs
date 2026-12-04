import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const source = readFileSync(
  new URL("../lib/ai-saju/lookup-limit.ts", import.meta.url),
  "utf8",
).replace(/\r\n/g, "\n");

function loadTree(specifier, adapters = {}) {
  const cache = new Map();
  function resolveFile(name, parent) {
    const raw = name.startsWith("@/")
      ? new URL(`../${name.slice(2)}`, import.meta.url)
      : new URL(name, parent);
    const path = fileURLToPath(raw);
    const found = [path, `${path}.ts`, `${path}.tsx`].find((item) =>
      existsSync(item),
    );
    if (!found) throw new Error(`Missing module: ${name}`);
    return found;
  }
  function instantiate(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const compiled = ts.transpileModule(readFileSync(filename, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    const commonjs = { exports: {} };
    cache.set(filename, commonjs);
    const parent = new URL(`file:///${filename.replaceAll("\\", "/")}`);
    new Function("require", "exports", "module", compiled)(
      (name) => {
        if (name in adapters) return adapters[name];
        if (name === "server-only") return {};
        if (name.startsWith("node:")) return require(name);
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

const memory = {
  rows: [],
  calls: [],
  selectError: null,
  insertError: null,
  deleteError: null,
  selectThrow: null,
  insertThrow: null,
};

function resetMemory() {
  memory.rows = [];
  memory.calls = [];
  memory.selectError = null;
  memory.insertError = null;
  memory.deleteError = null;
  memory.selectThrow = null;
  memory.insertThrow = null;
}

function matches(row, filters) {
  return filters.every((filter) => {
    const value = row[filter.column];
    if (filter.op === "eq") return value === filter.value;
    if (typeof value !== "string" || typeof filter.value !== "string") {
      return false;
    }
    if (filter.op === "gte") return value >= filter.value;
    if (filter.op === "lt") return value < filter.value;
    return false;
  });
}

function run(query) {
  if (query.op === "select" && memory.selectThrow) throw memory.selectThrow;
  if (query.op === "insert" && memory.insertThrow) throw memory.insertThrow;
  memory.calls.push({
    op: query.op,
    table: query.table,
    filters: query.filters.map((filter) => ({ ...filter })),
    payload: query.payload == null ? null : structuredClone(query.payload),
  });
  if (query.table !== "saju_lookup_attempts") {
    return { data: null, count: null, error: { code: "42P01" } };
  }
  if (query.op === "select") {
    if (memory.selectError) {
      return { data: null, count: null, error: memory.selectError };
    }
    const matched = memory.rows.filter((row) => matches(row, query.filters));
    return { data: null, count: matched.length, error: null };
  }
  if (query.op === "insert") {
    if (memory.insertError) return { data: null, error: memory.insertError };
    memory.rows.push(structuredClone(query.payload));
    return { data: null, error: null };
  }
  if (query.op === "delete") {
    if (memory.deleteError) return { data: null, error: memory.deleteError };
    memory.rows = memory.rows.filter((row) => !matches(row, query.filters));
    return { data: null, error: null };
  }
  return { data: null, count: null, error: { code: "XX000" } };
}

function createAdminClient() {
  return {
    from(table) {
      const query = {
        table,
        op: "select",
        filters: [],
        payload: null,
      };
      const api = {
        select() {
          query.op = "select";
          return api;
        },
        insert(payload) {
          query.op = "insert";
          query.payload = payload;
          return api;
        },
        delete() {
          query.op = "delete";
          return api;
        },
        eq(column, value) {
          query.filters.push({ op: "eq", column, value });
          return api;
        },
        gte(column, value) {
          query.filters.push({ op: "gte", column, value });
          return api;
        },
        lt(column, value) {
          query.filters.push({ op: "lt", column, value });
          return api;
        },
        then(resolve, reject) {
          return Promise.resolve()
            .then(() => run(query))
            .then(resolve, reject);
        },
      };
      return api;
    },
  };
}

const limit = loadTree("../lib/ai-saju/lookup-limit.ts", {
  "@/lib/supabase/admin": { createAdminClient },
});

const clientKeySecret = "saju-client-key-test-secret-32ch";
const otherClientKeySecret = "other-client-key-test-secret-32c";
process.env.SAJU_ACCESS_SECRET = clientKeySecret;

function hmacClientKey(secret, raw) {
  const key = createHmac("sha256", secret).update("client-key").digest();
  return createHmac("sha256", key).update(raw).digest("hex");
}

const now = new Date("2026-12-03T03:00:00.000Z");
const dayMs = 24 * 60 * 60 * 1000;

function attempt(hash, minutesAgo) {
  return {
    client_key_hash: hash,
    created_at: new Date(now.getTime() - minutesAgo * 60 * 1000).toISOString(),
  };
}

function times(count, create) {
  return Array.from({ length: count }, () => create());
}

async function captureErrors(fn) {
  const logged = [];
  const original = console.error;
  console.error = (...args) => {
    logged.push(args);
  };
  try {
    return { result: await fn(), logged };
  } finally {
    console.error = original;
  }
}

test("해시는 비밀값을 섞은 64자 hex이고 평문 SHA-256과 다르다", () => {
  const raw = "client-a";
  const previous = process.env.SAJU_ACCESS_SECRET;
  process.env.SAJU_ACCESS_SECRET = clientKeySecret;
  try {
    const hash = limit.hashClientKey(raw);
    assert.equal(hash, hmacClientKey(clientKeySecret, raw));
    assert.match(hash, /^[0-9a-f]{64}$/);
    assert.equal(hash, limit.hashClientKey(raw));
    process.env.SAJU_ACCESS_SECRET = otherClientKeySecret;
    const otherSecretHash = limit.hashClientKey(raw);
    assert.equal(otherSecretHash, hmacClientKey(otherClientKeySecret, raw));
    assert.notEqual(otherSecretHash, hash);
    process.env.SAJU_ACCESS_SECRET = clientKeySecret;
    assert.notEqual(hash, createHash("sha256").update(raw).digest("hex"));
    assert.notEqual(
      hash,
      createHmac("sha256", clientKeySecret).update(raw).digest("hex"),
    );
    assert.notEqual(hash, limit.hashClientKey("client-b"));
    const chat = limit.hashChatFreeClientKey(raw);
    assert.equal(chat, hmacClientKey(clientKeySecret, `chat-free:${raw}`));
    assert.match(chat, /^[0-9a-f]{64}$/);
    assert.notEqual(chat, hash);
    assert.equal(hash.includes("."), false);
    assert.equal(source.startsWith('import "server-only";\n'), true);
    assert.match(source, /createHmac\("sha256"/);
    assert.match(source, /"client-key"/);
    assert.match(source, /10분 창이라 곧 사라진다/);
    assert.doesNotMatch(source, /createHash/);
    assert.match(source, /createAdminClient/);
    assert.doesNotMatch(source, /@supabase\/supabase-js|SUPABASE_SECRET_KEY/);
  } finally {
    process.env.SAJU_ACCESS_SECRET = previous;
  }
});

test("비밀값이 없으면 해시를 만들지 않고 조회 제한을 건너뛴다", async () => {
  const previous = process.env.SAJU_ACCESS_SECRET;
  resetMemory();
  const kept = "a".repeat(64);
  memory.rows = times(5, () => attempt(kept, 1));
  try {
    delete process.env.SAJU_ACCESS_SECRET;
    const missing = await captureErrors(() => limit.hashClientKey("client-a"));
    assert.equal(missing.result, null);
    assert.deepEqual(missing.logged, [["client_key_secret_missing"]]);
    assert.equal(JSON.stringify(missing.logged).includes("client-a"), false);
    assert.notEqual(
      missing.result,
      createHash("sha256").update("client-a").digest("hex"),
    );

    process.env.SAJU_ACCESS_SECRET = "   ";
    const blank = await captureErrors(() => limit.hashClientKey("client-a"));
    assert.equal(blank.result, null);
    assert.deepEqual(blank.logged, [["client_key_secret_missing"]]);

    process.env.SAJU_ACCESS_SECRET = "";
    const empty = await captureErrors(() =>
      limit.hashChatFreeClientKey("client-a"),
    );
    assert.equal(empty.result, null);
    assert.deepEqual(empty.logged, [["client_key_secret_missing"]]);

    const callsBefore = memory.calls.length;
    assert.equal(await limit.isLookupLocked(null, now), false);
    await limit.recordLookupFailure(null, now);
    assert.equal(await limit.remainingLookupAttempts(null, now), 5);
    await limit.clearLookupFailures(null);
    assert.equal(memory.calls.length, callsBefore);
    assert.equal(memory.rows.length, 5);
  } finally {
    process.env.SAJU_ACCESS_SECRET = previous;
  }
});

test("x-forwarded-for의 첫 값을 기기 키로 쓴다", () => {
  assert.equal(
    limit.clientKeyFromHeaders(
      new Headers({ "x-forwarded-for": "1.2.3.4, 5.6.7.8" }),
    ),
    "1.2.3.4",
  );
  assert.equal(
    limit.clientKeyFromHeaders(
      new Headers({
        "x-forwarded-for": "1.2.3.4, 5.6.7.8",
        "x-real-ip": "9.9.9.9",
      }),
    ),
    "1.2.3.4",
  );
  assert.equal(
    limit.clientKeyFromHeaders(new Headers({ "x-real-ip": "9.9.9.9" })),
    "9.9.9.9",
  );
});

test("헤더가 없으면 unknown이다", () => {
  assert.equal(limit.clientKeyFromHeaders(new Headers()), "unknown");
  assert.equal(
    limit.clientKeyFromHeaders(
      new Headers({ "x-forwarded-for": " , ", "x-real-ip": " " }),
    ),
    "unknown",
  );
});

test("최근 10분 4건이면 잠기지 않고 5건이면 잠긴다", async () => {
  resetMemory();
  assert.equal(limit.LOOKUP_WINDOW_MINUTES, 10);
  assert.equal(limit.LOOKUP_MAX_FAILURES, 5);
  const hash = limit.hashClientKey("1.2.3.4");
  const other = limit.hashClientKey("5.6.7.8");
  memory.rows = [
    ...times(4, () => attempt(hash, 1)),
    ...times(5, () => attempt(other, 1)),
  ];
  assert.equal(await limit.isLookupLocked(hash, now), false);
  memory.rows.push(attempt(hash, 1));
  assert.equal(await limit.isLookupLocked(hash, now), true);
});

test("11분 전 행은 잠금 횟수에 넣지 않는다", async () => {
  resetMemory();
  const hash = limit.hashClientKey("1.2.3.4");
  memory.rows = [...times(4, () => attempt(hash, 1)), attempt(hash, 11)];
  assert.equal(await limit.isLookupLocked(hash, now), false);
  memory.rows = [...times(4, () => attempt(hash, 1)), attempt(hash, 10)];
  assert.equal(await limit.isLookupLocked(hash, now), true);
  const gte = memory.calls.at(-1).filters.find((filter) => filter.op === "gte");
  assert.deepEqual(gte, {
    op: "gte",
    column: "created_at",
    value: new Date(now.getTime() - 10 * 60 * 1000).toISOString(),
  });
});

test("실패 기록은 예외를 던지지 않는다", async () => {
  resetMemory();
  const hash = limit.hashClientKey("198.51.100.20");
  memory.insertThrow = new Error("insert failed 198.51.100.20");
  const thrown = await captureErrors(() =>
    limit.recordLookupFailure(hash, now),
  );
  assert.equal(thrown.result, undefined);
  assert.deepEqual(thrown.logged, [["UNKNOWN"]]);
  assert.equal(JSON.stringify(thrown.logged).includes("198.51.100.20"), false);
  assert.equal(
    memory.calls.some((call) => call.op === "delete"),
    false,
  );

  resetMemory();
  memory.insertError = {
    code: "23514",
    message: "check violation 198.51.100.20",
  };
  const rejected = await captureErrors(() =>
    limit.recordLookupFailure(hash, now),
  );
  assert.equal(rejected.result, undefined);
  assert.deepEqual(rejected.logged, [["23514"]]);
  assert.equal(
    JSON.stringify(rejected.logged).includes("198.51.100.20"),
    false,
  );
  assert.equal(
    memory.calls.some((call) => call.op === "delete"),
    false,
  );

  resetMemory();
  memory.deleteError = {
    code: "42501",
    message: "delete denied 198.51.100.20",
  };
  const cleanup = await captureErrors(() =>
    limit.recordLookupFailure(hash, now),
  );
  assert.equal(cleanup.result, undefined);
  assert.deepEqual(cleanup.logged, [["42501"]]);
  assert.equal(memory.rows.length, 1);
});

test("하루 지난 같은 해시 행만 지운다", async () => {
  resetMemory();
  const hash = limit.hashClientKey("203.0.113.8");
  const other = limit.hashClientKey("203.0.113.9");
  const cutoff = new Date(now.getTime() - dayMs).toISOString();
  const older = new Date(now.getTime() - dayMs - 1).toISOString();
  const newer = new Date(now.getTime() - dayMs + 1).toISOString();
  memory.rows = [
    { client_key_hash: hash, created_at: older },
    { client_key_hash: hash, created_at: cutoff },
    { client_key_hash: hash, created_at: newer },
    { client_key_hash: other, created_at: older },
  ];
  await limit.recordLookupFailure(hash, now);
  const insertAt = memory.calls.findIndex((call) => call.op === "insert");
  const deleteAt = memory.calls.findIndex((call) => call.op === "delete");
  assert.ok(insertAt >= 0 && deleteAt > insertAt);
  assert.deepEqual(memory.calls[insertAt].payload, {
    client_key_hash: hash,
    created_at: now.toISOString(),
  });
  assert.equal(
    JSON.stringify(memory.calls[insertAt].payload).includes("203.0.113.8"),
    false,
  );
  assert.equal(memory.calls[deleteAt].table, "saju_lookup_attempts");
  assert.deepEqual(memory.calls[deleteAt].filters, [
    { op: "eq", column: "client_key_hash", value: hash },
    { op: "lt", column: "created_at", value: cutoff },
  ]);
  assert.deepEqual(
    memory.rows.map((row) => [row.client_key_hash, row.created_at]),
    [
      [hash, cutoff],
      [hash, newer],
      [other, older],
      [hash, now.toISOString()],
    ],
  );
});

test("조회 성공 뒤에는 그 해시의 실패만 지운다", async () => {
  resetMemory();
  const hash = limit.hashClientKey("203.0.113.8");
  const other = limit.hashClientKey("203.0.113.9");
  const older = new Date(now.getTime() - dayMs - 1).toISOString();
  memory.rows = [
    { client_key_hash: hash, created_at: older },
    { client_key_hash: hash, created_at: now.toISOString() },
    { client_key_hash: other, created_at: older },
  ];
  await limit.clearLookupFailures(hash);
  assert.deepEqual(memory.rows, [
    { client_key_hash: other, created_at: older },
  ]);
  assert.equal(memory.calls.length, 1);
  assert.equal(memory.calls[0].op, "delete");
  assert.equal(memory.calls[0].table, "saju_lookup_attempts");
  assert.deepEqual(memory.calls[0].filters, [
    { op: "eq", column: "client_key_hash", value: hash },
  ]);
});

test("남은 횟수는 최근 10분 실패를 빼고 조회 오류면 5다", async () => {
  resetMemory();
  const hash = limit.hashClientKey("1.2.3.4");
  assert.equal(await limit.remainingLookupAttempts(hash, now), 5);
  for (let count = 1; count <= 5; count += 1) {
    memory.rows.push(attempt(hash, 1));
    assert.equal(await limit.remainingLookupAttempts(hash, now), 5 - count);
  }
  memory.rows.push(attempt(hash, 1));
  assert.equal(await limit.remainingLookupAttempts(hash, now), 0);

  memory.rows = [attempt(hash, 11), attempt(hash, 11)];
  assert.equal(await limit.remainingLookupAttempts(hash, now), 5);
  memory.rows = [attempt(hash, 10)];
  assert.equal(await limit.remainingLookupAttempts(hash, now), 4);

  memory.rows = times(5, () => attempt(hash, 1));
  memory.selectError = {
    code: "42501",
    message: "permission denied for table saju_lookup_attempts",
  };
  const failed = await captureErrors(() =>
    limit.remainingLookupAttempts(hash, now),
  );
  assert.equal(failed.result, limit.LOOKUP_MAX_FAILURES);
  assert.deepEqual(failed.logged, [["42501"]]);
  assert.equal(JSON.stringify(failed.logged).includes("permission"), false);

  resetMemory();
  memory.selectThrow = new Error("lookup failed 1.2.3.4");
  const thrown = await captureErrors(() =>
    limit.remainingLookupAttempts(hash, now),
  );
  assert.equal(thrown.result, 5);
  assert.deepEqual(thrown.logged, [["UNKNOWN"]]);
  assert.equal(JSON.stringify(thrown.logged).includes("1.2.3.4"), false);
});

test("조회 오류면 잠그지 않는다", async () => {
  resetMemory();
  const hash = limit.hashClientKey("1.2.3.4");
  memory.rows = times(5, () => attempt(hash, 1));
  memory.selectError = {
    code: "42501",
    message: "permission denied for table saju_lookup_attempts",
  };
  const failed = await captureErrors(() => limit.isLookupLocked(hash, now));
  assert.equal(failed.result, false);
  assert.deepEqual(failed.logged, [["42501"]]);
  assert.equal(JSON.stringify(failed.logged).includes("permission"), false);

  resetMemory();
  memory.rows = times(5, () => attempt(hash, 1));
  memory.selectThrow = new Error("lookup failed 1.2.3.4");
  const thrown = await captureErrors(() => limit.isLookupLocked(hash, now));
  assert.equal(thrown.result, false);
  assert.deepEqual(thrown.logged, [["UNKNOWN"]]);
  assert.equal(JSON.stringify(thrown.logged).includes("1.2.3.4"), false);
});
