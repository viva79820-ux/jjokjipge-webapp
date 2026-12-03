import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");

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

const state = {
  inserts: [],
  queries: [],
  rows: [],
  insertError: null,
  insertThrow: null,
  readError: null,
  clientThrow: null,
};

function reset() {
  state.inserts = [];
  state.queries = [];
  state.rows = [];
  state.insertError = null;
  state.insertThrow = null;
  state.readError = null;
  state.clientThrow = null;
}

function createAdminClient() {
  if (state.clientThrow) throw state.clientThrow;
  return {
    from(table) {
      if (table !== "ai_usage_log")
        throw new Error(`unexpected table ${table}`);
      const query = { columns: "", gte: null, lt: null, range: null };
      const api = {
        insert(row) {
          if (state.insertThrow) throw state.insertThrow;
          state.inserts.push(structuredClone(row));
          return Promise.resolve({ data: null, error: state.insertError });
        },
        select(columns) {
          query.columns = columns;
          return api;
        },
        gte(column, value) {
          if (column !== "created_at") throw new Error(column);
          query.gte = value;
          return api;
        },
        lt(column, value) {
          if (column !== "created_at") throw new Error(column);
          query.lt = value;
          return api;
        },
        order() {
          return api;
        },
        range(from, to) {
          query.range = [from, to];
          return api;
        },
        then(resolve, reject) {
          state.queries.push({
            columns: query.columns,
            gte: query.gte,
            lt: query.lt,
            range: query.range,
          });
          const rows = state.rows.filter((row) => {
            if (query.gte != null && row.created_at < query.gte) return false;
            if (query.lt != null && row.created_at >= query.lt) return false;
            return true;
          });
          const page = query.range
            ? rows.slice(query.range[0], query.range[1] + 1)
            : rows;
          const result = state.readError
            ? { data: null, error: state.readError }
            : {
                data: page.map((row) => ({ cost_usd: row.cost_usd })),
                error: null,
              };
          return Promise.resolve(result).then(resolve, reject);
        },
      };
      return api;
    },
  };
}

const usage = loadTree("../lib/ai-saju/usage-log.ts", {
  "@/lib/supabase/admin": { createAdminClient },
});

const secret = "DO_NOT_LOG_BODY_OR_KEY";
const decNow = new Date("2026-12-31T14:30:00.000Z");
const janNow = new Date("2026-12-31T15:10:00.000Z");
const midDecember = new Date("2026-12-15T03:00:00.000Z");

function seoulLabel(date) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Seoul",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

async function withLimit(value, fn) {
  const previous = process.env.AI_MONTHLY_LIMIT_USD;
  if (value === undefined) delete process.env.AI_MONTHLY_LIMIT_USD;
  else process.env.AI_MONTHLY_LIMIT_USD = value;
  try {
    return await fn();
  } finally {
    if (previous === undefined) delete process.env.AI_MONTHLY_LIMIT_USD;
    else process.env.AI_MONTHLY_LIMIT_USD = previous;
  }
}

async function captureErrors(fn) {
  const previous = console.error;
  const calls = [];
  console.error = (...args) => {
    calls.push(args);
  };
  try {
    return { result: await fn(), calls };
  } finally {
    console.error = previous;
  }
}

test("성공 결과는 토큰과 비용을 한 행으로 넣는다", async () => {
  reset();
  const { calls } = await captureErrors(() =>
    usage.recordAiUsage({
      kind: "report",
      orderId: "11111111-1111-4111-8111-111111111111",
      promptVersion: "report-v1",
      result: {
        ok: true,
        data: { summary: secret },
        usage: { inputTokens: 120, outputTokens: 80, costUsd: 0.012 },
        provider: "gemini",
        model: "gemini-2.5-flash",
        latencyMs: 340,
      },
    }),
  );
  assert.deepEqual(state.inserts, [
    {
      kind: "report",
      order_id: "11111111-1111-4111-8111-111111111111",
      provider: "gemini",
      model: "gemini-2.5-flash",
      ok: true,
      error_code: null,
      input_tokens: 120,
      output_tokens: 80,
      cost_usd: 0.012,
      latency_ms: 340,
      prompt_version: "report-v1",
    },
  ]);
  assert.equal(JSON.stringify(state.inserts).includes(secret), false);
  assert.deepEqual(calls, []);
});

test("모델이 빈 문자열이면 unknown으로 넣는다", async () => {
  reset();
  await usage.recordAiUsage({
    kind: "eval",
    result: {
      ok: true,
      data: {},
      usage: { inputTokens: 1, outputTokens: 1, costUsd: null },
      provider: "mock",
      model: "",
      latencyMs: 1,
    },
  });
  assert.equal(state.inserts[0].model, "unknown");
  assert.equal(state.inserts[0].cost_usd, null);
});

test("실패 결과는 토큰 0과 오류 코드를 넣는다", async () => {
  reset();
  await usage.recordAiUsage({
    kind: "chat",
    result: {
      ok: false,
      error: "timeout",
      message: secret,
      provider: "openai",
      model: "gpt-4o-mini",
      latencyMs: 60000,
    },
  });
  assert.deepEqual(state.inserts, [
    {
      kind: "chat",
      order_id: null,
      provider: "openai",
      model: "gpt-4o-mini",
      ok: false,
      error_code: "timeout",
      input_tokens: 0,
      output_tokens: 0,
      cost_usd: null,
      latency_ms: 60000,
      prompt_version: null,
    },
  ]);
  assert.equal(JSON.stringify(state.inserts).includes(secret), false);
});

test("기록에 실패해도 예외를 던지지 않는다", async () => {
  reset();
  state.insertError = { code: "42501", message: secret };
  const first = await captureErrors(() =>
    usage.recordAiUsage({
      kind: "report",
      result: {
        ok: false,
        error: "provider_error",
        message: "ignored",
        provider: "gemini",
        model: "gemini-2.5-flash",
        latencyMs: 5,
      },
    }),
  );
  assert.deepEqual(first.calls, [["ai_usage_log", { code: "42501" }]]);

  state.insertError = null;
  state.insertThrow = Object.assign(new Error(secret), { code: "08006" });
  const second = await captureErrors(() =>
    usage.recordAiUsage({
      kind: "report",
      result: {
        ok: false,
        error: "invalid_json",
        message: "ignored",
        provider: "openai",
        model: "gpt-4o-mini",
        latencyMs: 5,
      },
    }),
  );
  assert.deepEqual(second.calls, [["ai_usage_log", { code: "08006" }]]);

  state.insertThrow = new Error(secret);
  const third = await captureErrors(() =>
    usage.recordAiUsage({
      kind: "eval",
      result: {
        ok: false,
        error: "config_missing",
        message: "ignored",
        provider: "mock",
        model: "mock",
        latencyMs: 0,
      },
    }),
  );
  assert.deepEqual(third.calls, [["ai_usage_log", { code: "unknown" }]]);
  assert.equal(JSON.stringify(first.calls).includes(secret), false);
  assert.equal(JSON.stringify(second.calls).includes(secret), false);
  assert.equal(JSON.stringify(third.calls).includes(secret), false);
});

test("한국 시간 월 경계에서 이번 달 범위만 더한다", async () => {
  reset();
  assert.equal(seoulLabel(decNow), "2026-12-31 23:30");
  assert.equal(seoulLabel(janNow), "2027-01-01 00:10");
  const decemberStart = new Date("2026-12-01T00:00:00+09:00").toISOString();
  const januaryStart = new Date("2027-01-01T00:00:00+09:00").toISOString();
  const februaryStart = new Date("2027-02-01T00:00:00+09:00").toISOString();
  state.rows = [
    { created_at: "2026-11-30T14:59:59.999Z", cost_usd: 100 },
    { created_at: decemberStart, cost_usd: 1 },
    { created_at: "2026-12-10T00:00:00.000Z", cost_usd: null },
    { created_at: "2026-12-31T14:30:00.000Z", cost_usd: "2.000000" },
    { created_at: "2026-12-31T14:59:59.999Z", cost_usd: 4 },
    { created_at: januaryStart, cost_usd: 8 },
    { created_at: "2026-12-31T15:10:00.000Z", cost_usd: 16 },
    { created_at: februaryStart, cost_usd: 32 },
  ];

  assert.equal(await usage.getMonthlyCostUsd(decNow), 7);
  assert.deepEqual(state.queries[0], {
    columns: "cost_usd",
    gte: decemberStart,
    lt: januaryStart,
    range: [0, 999],
  });

  assert.equal(await usage.getMonthlyCostUsd(janNow), 24);
  assert.deepEqual(state.queries[1], {
    columns: "cost_usd",
    gte: januaryStart,
    lt: februaryStart,
    range: [0, 999],
  });
});

test("기본 한도 50에서 49.99는 미만이고 50은 도달이다", async () => {
  reset();
  await withLimit(undefined, async () => {
    state.rows = [
      { created_at: "2026-12-02T00:00:00.000Z", cost_usd: "49.990000" },
    ];
    assert.equal(await usage.isMonthlyLimitReached(midDecember), false);
    state.rows = [
      { created_at: "2026-12-02T00:00:00.000Z", cost_usd: "50.000000" },
    ];
    assert.equal(await usage.isMonthlyLimitReached(midDecember), true);
  });
});

test("AI_MONTHLY_LIMIT_USD가 30이면 그 한도를 쓴다", async () => {
  reset();
  await withLimit("30", async () => {
    state.rows = [
      { created_at: "2026-12-02T00:00:00.000Z", cost_usd: "29.990000" },
    ];
    assert.equal(await usage.isMonthlyLimitReached(midDecember), false);
    state.rows = [{ created_at: "2026-12-02T00:00:00.000Z", cost_usd: "30" }];
    assert.equal(await usage.isMonthlyLimitReached(midDecember), true);
  });
});

test("한도 환경변수가 잘못되면 50을 쓴다", async () => {
  reset();
  await withLimit("not-a-number", async () => {
    state.rows = [
      { created_at: "2026-12-02T00:00:00.000Z", cost_usd: "49.990000" },
    ];
    assert.equal(await usage.isMonthlyLimitReached(midDecember), false);
    state.rows = [{ created_at: "2026-12-02T00:00:00.000Z", cost_usd: "50" }];
    assert.equal(await usage.isMonthlyLimitReached(midDecember), true);
  });
});

test("비용 조회가 실패하면 한도에 도달한 것으로 본다", async () => {
  reset();
  state.readError = { code: "57014", message: secret };
  const read = await captureErrors(async () => {
    await assert.rejects(
      () => usage.getMonthlyCostUsd(midDecember),
      (error) => {
        assert.equal(String(error).includes(secret), false);
        return true;
      },
    );
    assert.equal(await usage.isMonthlyLimitReached(midDecember), true);
  });
  assert.equal(JSON.stringify(read.calls).includes(secret), false);

  reset();
  state.clientThrow = new Error(secret);
  const thrown = await captureErrors(() =>
    usage.isMonthlyLimitReached(midDecember),
  );
  assert.equal(thrown.result, true);
  assert.equal(JSON.stringify(thrown.calls).includes(secret), false);
});
