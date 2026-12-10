import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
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
    const found = [path, `${path}.ts`, `${path}.tsx`, `${path}/index.ts`].find(
      (item) => existsSync(item) && statSync(item).isFile(),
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
        if (name === "lunar-javascript") return require(name);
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

const ORDER_ID = "11111111-1111-4111-8111-111111111111";
const PRODUCT_ID = "22222222-2222-4222-8222-222222222222";
const MINUTE_MS = 60 * 1000;

const NEWYEAR_TOC = [
  "달마다의 흐름",
  "재물과 소비",
  "직업·학업·이직",
  "대인관계와 귀인",
  "개운과 분기별 할 일",
];

const LOVE_TOC = [
  "배우자 상과 끌리는 이성",
  "인연이 오는 시기",
  "반복되는 갈등과 해결",
  "결혼 준비",
  "궁합과 관계 흐름",
];

const state = {
  orders: new Map(),
  products: new Map(),
  reports: new Map(),
  updates: [],
  inserts: [],
  clients: 0,
  insertError: null,
  characterNames: [],
  characterReadFails: false,
};

const ai = { calls: [], results: [], useRealMock: false };
const usage = { entries: [], limited: false };

function reset() {
  state.orders = new Map();
  state.products = new Map();
  state.reports = new Map();
  state.updates = [];
  state.inserts = [];
  state.clients = 0;
  state.insertError = null;
  state.characterNames = [];
  state.characterReadFails = false;
  ai.calls = [];
  ai.results = [];
  ai.useRealMock = false;
  usage.entries = [];
  usage.limited = false;
}

function splitTop(expression) {
  const parts = [];
  let current = "";
  let depth = 0;
  let quoted = false;
  for (const char of expression) {
    if (char === '"') quoted = !quoted;
    if (!quoted && char === "(") depth += 1;
    if (!quoted && char === ")") depth -= 1;
    if (!quoted && depth === 0 && char === ",") {
      parts.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  if (current !== "") parts.push(current);
  return parts;
}

function matchClause(row, clause) {
  if (clause.startsWith("and(") && clause.endsWith(")")) {
    return splitTop(clause.slice(4, -1)).every((part) =>
      matchClause(row, part),
    );
  }
  const matched = /^([a-z_]+)\.(eq|lte|lt|gte|gt)\.(.*)$/.exec(clause);
  if (!matched) throw new Error(`bad claim filter: ${clause}`);
  const column = matched[1];
  const op = matched[2];
  const raw = matched[3];
  const value =
    raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1) : raw;
  const actual = row[column];
  if (op === "eq") return actual === value;
  if (typeof actual !== "string") return false;
  if (op === "lte") return actual <= value;
  if (op === "lt") return actual < value;
  if (op === "gte") return actual >= value;
  if (op === "gt") return actual > value;
  return false;
}

function rowList(table) {
  if (table === "saju_orders") return [...state.orders.values()];
  if (table === "saju_products") return [...state.products.values()];
  if (table === "saju_reports") return [...state.reports.values()];
  return null;
}

function project(row, columns) {
  if (!columns || columns === "*") return structuredClone(row);
  const copy = {};
  for (const key of columns.split(",").map((item) => item.trim())) {
    copy[key] = structuredClone(row[key]);
  }
  return copy;
}

function matchingRows(query) {
  const rows = rowList(query.table);
  if (!rows) return null;
  return rows.filter((row) => {
    const filtersMatch = query.filters.every(
      (filter) => row[filter.column] === filter.value,
    );
    if (!filtersMatch) return false;
    if (!query.or) return true;
    return splitTop(query.or).some((part) => matchClause(row, part));
  });
}

function run(query) {
  const matched = matchingRows(query);
  if (!matched) return { data: null, error: { code: "42P01" } };
  if (query.op === "select") {
    if (matched.length > 1) return { data: null, error: { code: "PGRST116" } };
    return {
      data: matched.length === 1 ? project(matched[0], query.columns) : null,
      error: null,
    };
  }
  if (query.op === "update") {
    state.updates.push({
      table: query.table,
      payload: structuredClone(query.payload),
      filters: query.filters.map((filter) => ({ ...filter })),
      or: query.or,
      matched: matched.length,
    });
    for (const row of matched) {
      Object.assign(row, structuredClone(query.payload));
      if (query.table === "saju_orders") {
        row.updated_at = new Date().toISOString();
      }
    }
    return {
      data: matched.map((row) => ({ id: row.id ?? row.order_id })),
      error: null,
    };
  }
  if (query.op === "insert") {
    state.inserts.push(structuredClone(query.payload));
    if (state.insertError) return { data: null, error: state.insertError };
    if (query.table !== "saju_reports") {
      return { data: null, error: { code: "42P01" } };
    }
    const orderId = query.payload.order_id;
    if (state.reports.has(orderId)) {
      return { data: null, error: { code: "23505" } };
    }
    state.reports.set(orderId, structuredClone(query.payload));
    return { data: null, error: null };
  }
  return { data: null, error: { code: "XX000" } };
}

function createAdminClient() {
  state.clients += 1;
  return {
    from(table) {
      const query = {
        table,
        op: "select",
        filters: [],
        or: null,
        payload: null,
        columns: "*",
      };
      const api = {
        select(columns) {
          if (query.op !== "update") query.op = "select";
          query.columns = columns;
          return api;
        },
        insert(payload) {
          query.op = "insert";
          query.payload = payload;
          return api;
        },
        update(payload) {
          query.op = "update";
          query.payload = payload;
          return api;
        },
        eq(column, value) {
          query.filters.push({ op: "eq", column, value });
          return api;
        },
        or(expression) {
          query.or = expression;
          return api;
        },
        maybeSingle() {
          return Promise.resolve(run({ ...query, op: "select" }));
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

function generateJson(request) {
  ai.calls.push(request);
  if (ai.useRealMock) return realAi.generateJson(request);
  const next = ai.results.shift();
  if (!next) throw new Error("missing scripted response");
  return Promise.resolve(next);
}

function withMockProvider(fn) {
  const previous = process.env.AI_PROVIDER;
  process.env.AI_PROVIDER = "mock";
  realAi.setMockResponder(null);
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      realAi.setMockResponder(null);
      if (previous === undefined) delete process.env.AI_PROVIDER;
      else process.env.AI_PROVIDER = previous;
    });
}

async function captureErrors(fn) {
  const logs = [];
  const previous = console.error;
  console.error = (...args) => {
    logs.push(args);
  };
  try {
    return { result: await fn(), logs };
  } finally {
    console.error = previous;
  }
}

function assertStoredReport(row) {
  assert.equal(row.provider, "mock");
  assert.equal(typeof row.model, "string");
  assert.equal(row.model.length >= 1 && row.model.length <= 100, true);
  assert.equal(
    Number.isInteger(row.input_tokens) && row.input_tokens >= 0,
    true,
  );
  assert.equal(
    Number.isInteger(row.output_tokens) && row.output_tokens >= 0,
    true,
  );
  assert.equal(
    row.cost_usd === null ||
      (typeof row.cost_usd === "number" && row.cost_usd >= 0),
    true,
  );
  assert.equal(typeof row.prompt_version, "string");
  assert.equal(
    row.prompt_version.length >= 1 && row.prompt_version.length <= 40,
    true,
  );
  assert.equal(Array.isArray(row.content), false);
  assert.equal(row.content !== null && typeof row.content === "object", true);
}

function recordAiUsage(entry) {
  usage.entries.push(entry);
  return Promise.resolve();
}

function isMonthlyLimitReached() {
  return Promise.resolve(usage.limited);
}

const { calculateSaju } = loadTree("../lib/saju/index.ts");
const realAi = loadTree("../lib/ai/index.ts");
const { REPORT_SCHEMA, TRADITIONAL_SAJU_TOC, validateReportContent } = loadTree(
  "../lib/ai-saju/report/schema.ts",
);
const traditionalProduct = {
  slug: "traditional-saju",
  character_key: "dosa",
  toc: [...TRADITIONAL_SAJU_TOC],
};
const { validateJsonSchema } = loadTree("../lib/ai/validate.ts");
const { generateSajuReport } = loadTree("../lib/ai-saju/report/generate.ts", {
  "next/cache": { cacheLife() {}, cacheTag() {} },
  "@/lib/supabase/admin": { createAdminClient },
  "@/lib/supabase/public": {
    createPublicClient: () => ({
      from(table) {
        assert.equal(table, "saju_characters");
        return {
          async select(columns) {
            assert.equal(columns, "key, name");
            return state.characterReadFails
              ? { data: null, error: { code: "read_failed" } }
              : { data: state.characterNames, error: null };
          },
        };
      },
    }),
  },
  "@/lib/ai": { generateJson },
  "@/lib/ai-saju/usage-log": { recordAiUsage, isMonthlyLimitReached },
});

function chartOf() {
  const result = calculateSaju({
    calendar: "solar",
    year: 2000,
    month: 1,
    day: 1,
    hour: 12,
    minute: 0,
  });
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error(result.error);
  return result.chart;
}

const chart = chartOf();

function section(heading) {
  const highlight = "핵심";
  return {
    heading,
    body: highlight + "가".repeat(200 - highlight.length),
    highlight,
    question: "이 흐름은 어떤가요?",
    answer: "답".repeat(80),
  };
}

function contentFor(headings) {
  const newyear = headings[0] === "달마다의 흐름";
  const summaryHighlight = "요점";
  return {
    title: "신년 종합 결과",
    headline: "올해는 천천히 간다",
    summary: summaryHighlight + "요".repeat(48),
    summary_highlight: summaryHighlight,
    sections: headings.map((heading) => section(heading)),
    months: newyear
      ? Array.from({ length: 12 }, () => ({
          keyword: "준비",
          tone: "steady",
        }))
      : [],
    quarters: newyear
      ? Array.from({ length: 4 }, () => ({ task: "한 가지 정하기" }))
      : [],
    closing: "올해는 천천히 가면 돼요.",
  };
}

function okResult(content, usageOverride = {}) {
  return {
    ok: true,
    data: content,
    usage: {
      inputTokens: 1200,
      outputTokens: 800,
      costUsd: 0.011,
      ...usageOverride,
    },
    provider: "mock",
    model: "mock-report",
    latencyMs: 30,
  };
}

function aiFailure(message) {
  return {
    ok: false,
    error: "timeout",
    message,
    provider: "mock",
    model: "mock-report",
    latencyMs: 30,
  };
}

function seed(overrides = {}) {
  const product = {
    id: PRODUCT_ID,
    slug: "newyear",
    character_key: "mago",
    toc: NEWYEAR_TOC,
    ...overrides.product,
  };
  const order = {
    id: ORDER_ID,
    product_id: PRODUCT_ID,
    payment_status: "paid",
    report_status: "none",
    chart,
    gender: "male",
    target_year: 2027,
    updated_at: new Date().toISOString(),
    customer_name: "홍길동",
    customer_phone: "010-9999-0000",
    ...overrides.order,
  };
  state.products.set(PRODUCT_ID, product);
  state.orders.set(ORDER_ID, order);
}

function orderRow() {
  return state.orders.get(ORDER_ID);
}

test.beforeEach(() => {
  reset();
});

test("결제된 주문의 결과지를 저장하고 준비 상태로 바꾼다", async () => {
  seed();
  const content = contentFor(NEWYEAR_TOC);
  ai.results.push(okResult(content));

  const result = await generateSajuReport(ORDER_ID);

  assert.deepEqual(result, { ok: true, status: "ready" });
  assert.equal(orderRow().report_status, "ready");
  assert.equal(ai.calls.length, 1);
  assert.equal(ai.calls[0].schemaName, "saju_report");
  assert.equal(ai.calls[0].maxOutputTokens, 6000);
  assert.equal(usage.entries.length, 1);
  assert.equal(usage.entries[0].kind, "report");
  assert.equal(usage.entries[0].orderId, ORDER_ID);
  assert.equal(usage.entries[0].promptVersion, "report-v6");
  assert.equal(usage.entries[0].result.ok, true);
  assert.deepEqual(state.inserts, [
    {
      order_id: ORDER_ID,
      content,
      provider: "mock",
      model: "mock-report",
      input_tokens: 1200,
      output_tokens: 800,
      cost_usd: 0.011,
      prompt_version: "report-v6",
    },
  ]);
  assert.deepEqual(
    state.updates.map((update) => update.payload.report_status),
    ["generating", "ready"],
  );
  assert.equal(state.updates[0].matched, 1);
  assert.equal(
    state.updates[0].filters.some(
      (filter) => filter.column === "id" && filter.value === ORDER_ID,
    ),
    true,
  );
  assert.match(state.updates[0].or, /report_status\.eq\.none/);
  assert.match(state.updates[0].or, /report_status\.eq\.failed/);
  assert.match(state.updates[0].or, /report_status\.eq\.generating/);
  assert.match(state.updates[0].or, /updated_at\.lte/);
  assert.equal(JSON.stringify(ai.calls[0]).includes("홍길동"), false);
  assert.equal(JSON.stringify(ai.calls[0]).includes("010-9999-0000"), false);
});

test("저장 직전에 자기소개 문장을 빼도 생성은 성공이다", async () => {
  seed();
  const content = contentFor(NEWYEAR_TOC);
  const intro =
    "나는 이 명식을 바탕으로 이야기하는 AI 가상 상담사 마고할매다.";
  content.summary = `${content.summary}. ${intro}`;
  content.sections[0].body = `${content.sections[0].body}. AI 상담사 마고할머니예요.`;
  content.sections[0].answer = `가상 상담사입니다. ${content.sections[0].answer}`;
  content.closing = `가상 상담사입니다. ${content.closing}`;
  ai.results.push(okResult(content));

  const result = await generateSajuReport(ORDER_ID);

  assert.deepEqual(result, { ok: true, status: "ready" });
  const saved = state.inserts[0].content;
  assert.equal(JSON.stringify(saved).includes("가상 상담사"), false);
  assert.equal(JSON.stringify(saved).includes("AI 상담사"), false);
  assert.equal(saved.summary.includes(content.summary.slice(0, 8)), true);
  assert.equal(saved.closing, "올해는 천천히 가면 돼요.");
  assert.equal(saved.sections[0].answer.startsWith("답"), true);
});

test("연애 상품과 선녀 캐릭터도 결과지를 만든다", async () => {
  state.characterNames = [{ key: "seonnyeo", name: "달빛 상담사" }];
  seed({
    product: {
      slug: "love-marriage",
      character_key: "seonnyeo",
      toc: LOVE_TOC,
    },
    order: { target_year: 2026 },
  });
  ai.results.push(okResult(contentFor(LOVE_TOC)));

  const result = await generateSajuReport(ORDER_ID);

  assert.deepEqual(result, { ok: true, status: "ready" });
  assert.equal(usage.entries.length, 1);
  assert.equal(state.inserts.length, 1);
  assert.equal(state.inserts[0].prompt_version, "report-v6");
  assert.match(ai.calls[0].messages[0].content, /캐릭터: 달빛 상담사\./);
  assert.doesNotMatch(ai.calls[0].messages[0].content, /선녀보살/);
});

test("결제된 정통 종합사주는 도사 결과지 5장을 저장하고 재시도해도 1건만 유지한다", async () => {
  await withMockProvider(async () => {
    state.characterReadFails = true;
    seed({ product: traditionalProduct });
    ai.useRealMock = true;

    const result = await generateSajuReport(ORDER_ID);

    assert.deepEqual(result, { ok: true, status: "ready" });
    assert.equal(orderRow().report_status, "ready");
    assert.equal(ai.calls.length, 1);
    assert.match(ai.calls[0].messages[0].content, /캐릭터: 쪽집게도사\./);
    assert.match(ai.calls[0].messages[0].content, /상품: 정통 종합사주/);
    const row = state.reports.get(ORDER_ID);
    assertStoredReport(row);
    assert.deepEqual(
      row.content.sections.map((section) => section.heading),
      TRADITIONAL_SAJU_TOC,
    );
    assert.deepEqual(row.content.months, []);
    assert.deepEqual(row.content.quarters, []);

    const retried = await generateSajuReport(ORDER_ID);

    assert.deepEqual(retried, { ok: true, status: "already_ready" });
    assert.equal(orderRow().report_status, "ready");
    assert.equal(ai.calls.length, 1);
    assert.equal(state.inserts.length, 1);
    assert.equal(state.reports.size, 1);
  });
});

test("결제 전 정통 종합사주 주문은 AI를 호출하지 않는다", async () => {
  seed({ product: traditionalProduct, order: { payment_status: "pending" } });

  const result = await generateSajuReport(ORDER_ID);

  assert.deepEqual(result, { ok: false, error: "not_paid" });
  assert.equal(orderRow().report_status, "none");
  assert.equal(ai.calls.length, 0);
  assert.equal(state.inserts.length, 0);
});

for (const [slug, character_key, toc] of [
  ["traditional-saju", "mago", TRADITIONAL_SAJU_TOC],
  ["traditional-saju", "seonnyeo", TRADITIONAL_SAJU_TOC],
  ["newyear", "dosa", NEWYEAR_TOC],
  ["love-marriage", "dosa", LOVE_TOC],
  ["unknown", "dosa", TRADITIONAL_SAJU_TOC],
]) {
  test(`잘못된 상품·캐릭터 조합(${slug}, ${character_key})은 AI를 호출하지 않는다`, async () => {
    seed({ product: { slug, character_key, toc } });

    const { result } = await captureErrors(() => generateSajuReport(ORDER_ID));

    assert.deepEqual(result, { ok: false, error: "unsupported_product" });
    assert.equal(orderRow().report_status, "failed");
    assert.equal(ai.calls.length, 0);
    assert.equal(state.inserts.length, 0);
  });
}

test("강조 문구와 달 칸이 어긋나도 받은 JSON 그대로 저장한다", async () => {
  seed();
  const content = contentFor(NEWYEAR_TOC);
  content.sections[0].highlight = "나".repeat(44);
  content.months = content.months.slice(0, 11);
  ai.results.push(okResult(content));

  const result = await generateSajuReport(ORDER_ID);

  assert.deepEqual(result, { ok: true, status: "ready" });
  assert.equal(ai.calls.length, 1);
  assert.deepEqual(state.inserts[0].content, content);
  assert.equal(orderRow().report_status, "ready");
});

test("신년운세 목차 제목이나 순서가 다르면 생성 전에 거절하고 코드를 남긴다", async () => {
  for (const toc of [
    ["다른 제목", ...NEWYEAR_TOC.slice(1)],
    [...NEWYEAR_TOC].reverse(),
  ]) {
    seed({ product: { toc } });
    const { result, logs } = await captureErrors(() =>
      generateSajuReport(ORDER_ID),
    );

    assert.deepEqual(result, { ok: false, error: "invalid_output" });
    assert.equal(orderRow().report_status, "failed");
    assert.equal(ai.calls.length, 0);
    assert.equal(state.inserts.length, 0);
    assert.match(JSON.stringify(logs), /heading_mismatch/);
  }
});

test("첫 응답이 목차와 다르면 한 번 더 시도한다", async () => {
  seed();
  const invalid = contentFor(NEWYEAR_TOC);
  invalid.sections[0].heading = "다른 제목";
  const content = contentFor(NEWYEAR_TOC);
  ai.results.push(okResult(invalid), okResult(content));

  const result = await generateSajuReport(ORDER_ID);

  assert.deepEqual(result, { ok: true, status: "ready" });
  assert.equal(ai.calls.length, 2);
  assert.equal(usage.entries.length, 2);
  assert.equal(state.inserts.length, 1);
  assert.deepEqual(state.inserts[0].content, content);
  assert.equal(orderRow().report_status, "ready");
});

test("두 번 다 응답 검사가 실패하면 실패 상태로 남긴다", async () => {
  seed();
  const invalid = contentFor(NEWYEAR_TOC);
  invalid.sections[0].heading = "다른 제목";
  ai.results.push(okResult(invalid), okResult(invalid));

  const result = await generateSajuReport(ORDER_ID);

  assert.deepEqual(result, { ok: false, error: "invalid_output" });
  assert.equal(orderRow().report_status, "failed");
  assert.equal(usage.entries.length, 2);
  assert.equal(state.inserts.length, 0);
  assert.equal(state.reports.size, 0);
});

test("두 번 다 AI가 실패하면 실패 상태로 남긴다", async () => {
  seed();
  ai.results.push(aiFailure("timeout-1"), aiFailure("timeout-2"));

  const result = await generateSajuReport(ORDER_ID);

  assert.deepEqual(result, { ok: false, error: "ai_failed" });
  assert.equal(orderRow().report_status, "failed");
  assert.equal(usage.entries.length, 2);
  assert.equal(usage.entries[0].result.error, "timeout");
  assert.equal(state.inserts.length, 0);
});

test("결제 전 주문은 결과지를 만들지 않는다", async () => {
  seed({ order: { payment_status: "pending" } });

  const result = await generateSajuReport(ORDER_ID);

  assert.deepEqual(result, { ok: false, error: "not_paid" });
  assert.equal(orderRow().report_status, "none");
  assert.equal(ai.calls.length, 0);
  assert.equal(state.updates.length, 0);
});

test("결과지가 이미 있으면 상태를 맞추고 다시 만들지 않는다", async () => {
  seed({ order: { report_status: "generating" } });
  state.reports.set(ORDER_ID, {
    order_id: ORDER_ID,
    content: { title: "기존 결과" },
  });

  const result = await generateSajuReport(ORDER_ID);

  assert.deepEqual(result, { ok: true, status: "already_ready" });
  assert.equal(orderRow().report_status, "ready");
  assert.equal(ai.calls.length, 0);
  assert.deepEqual(
    state.updates.map((update) => update.payload.report_status),
    ["ready"],
  );
});

test("월 한도를 넘으면 AI를 호출하지 않고 실패로 남긴다", async () => {
  seed();
  usage.limited = true;
  ai.results.push(okResult(contentFor(NEWYEAR_TOC)));

  const result = await generateSajuReport(ORDER_ID);

  assert.deepEqual(result, { ok: false, error: "limit_reached" });
  assert.equal(orderRow().report_status, "failed");
  assert.equal(ai.calls.length, 0);
  assert.equal(usage.entries.length, 0);
  assert.deepEqual(
    state.updates.map((update) => update.payload.report_status),
    ["failed"],
  );
});

test("다른 생성이 진행 중이면 AI를 호출하지 않는다", async () => {
  seed({
    order: {
      report_status: "generating",
      updated_at: new Date().toISOString(),
    },
  });

  const result = await generateSajuReport(ORDER_ID);

  assert.deepEqual(result, { ok: false, error: "in_progress" });
  assert.equal(orderRow().report_status, "generating");
  assert.equal(ai.calls.length, 0);
  assert.equal(state.updates.length, 1);
  assert.equal(state.updates[0].matched, 0);
});

test("5분이 지난 생성 중 상태는 다시 선점한다", async () => {
  seed({
    order: {
      report_status: "generating",
      updated_at: new Date(Date.now() - 6 * MINUTE_MS).toISOString(),
    },
  });
  ai.results.push(okResult(contentFor(NEWYEAR_TOC)));

  const result = await generateSajuReport(ORDER_ID);

  assert.deepEqual(result, { ok: true, status: "ready" });
  assert.equal(state.updates[0].matched, 1);
  assert.equal(state.updates[0].payload.report_status, "generating");
  assert.equal(ai.calls.length, 1);
  assert.equal(orderRow().report_status, "ready");
});

test("실패한 주문은 다시 선점한다", async () => {
  seed({ order: { report_status: "failed" } });
  ai.results.push(okResult(contentFor(NEWYEAR_TOC)));

  const result = await generateSajuReport(ORDER_ID);

  assert.deepEqual(result, { ok: true, status: "ready" });
  assert.equal(state.updates[0].matched, 1);
  assert.equal(ai.calls.length, 1);
});

test("지원하지 않는 상품은 실패로 남기고 AI를 호출하지 않는다", async () => {
  seed({ product: { character_key: "todak" } });

  const result = await generateSajuReport(ORDER_ID);

  assert.deepEqual(result, { ok: false, error: "unsupported_product" });
  assert.equal(orderRow().report_status, "failed");
  assert.equal(ai.calls.length, 0);
  assert.deepEqual(
    state.updates.map((update) => update.payload.report_status),
    ["generating", "failed"],
  );
});

test("결과지 저장이 중복이면 이미 있는 것으로 보고 준비 상태로 둔다", async () => {
  seed();
  const content = contentFor(NEWYEAR_TOC);
  ai.results.push(okResult(content));
  state.insertError = {
    code: "23505",
    message: "duplicate 누설본문표식 무오 홍길동",
  };

  const result = await generateSajuReport(ORDER_ID);

  assert.deepEqual(result, { ok: true, status: "ready" });
  assert.equal(orderRow().report_status, "ready");
  assert.equal(state.reports.size, 0);
  assert.deepEqual(state.inserts[0].content, content);
  assert.equal(usage.entries.length, 1);
});

test("로그에 본문과 명식과 연락처를 남기지 않는다", async () => {
  const logs = [];
  const methods = ["error", "log", "info", "warn", "debug"];
  const previous = new Map();
  for (const method of methods) {
    previous.set(method, console[method]);
    console[method] = (...args) => {
      logs.push(args);
    };
  }
  try {
    seed();
    const invalid = contentFor(NEWYEAR_TOC);
    invalid.sections[0].heading = "다른 제목";
    invalid.sections[0].body = "누설본문표식";
    ai.results.push(okResult(invalid), okResult(invalid));
    const invalidResult = await generateSajuReport(ORDER_ID);
    assert.deepEqual(invalidResult, { ok: false, error: "invalid_output" });
    const requestText = JSON.stringify(ai.calls[0]);
    assert.match(requestText, /무오/);
    assert.match(requestText, /\[명식 자료\]/);

    reset();
    seed();
    ai.results.push(
      aiFailure("응답누설 무오 홍길동 010-9999-0000"),
      aiFailure("응답누설 무오 홍길동 010-9999-0000"),
    );
    const failedResult = await generateSajuReport(ORDER_ID);
    assert.deepEqual(failedResult, { ok: false, error: "ai_failed" });
  } finally {
    for (const method of methods) console[method] = previous.get(method);
  }

  const serialized = JSON.stringify(logs);
  assert.match(serialized, new RegExp(ORDER_ID));
  assert.match(serialized, /heading_mismatch/);
  assert.match(serialized, /timeout/);
  assert.equal(serialized.includes("누설본문표식"), false);
  assert.equal(serialized.includes("무오"), false);
  assert.equal(serialized.includes("[명식 자료]"), false);
  assert.equal(serialized.includes("홍길동"), false);
  assert.equal(serialized.includes("010-9999-0000"), false);
  assert.equal(serialized.includes("戊午"), false);
});

test("주문을 찾지 못하면 AI를 호출하지 않는다", async () => {
  const malformed = await generateSajuReport("not-a-uuid");
  assert.deepEqual(malformed, { ok: false, error: "not_found" });
  assert.equal(state.clients, 0);

  const missing = await generateSajuReport(ORDER_ID);
  assert.deepEqual(missing, { ok: false, error: "not_found" });
  assert.equal(ai.calls.length, 0);
});

test("생성 함수는 서버 전용이고 의존 함수를 그대로 부른다", () => {
  const source = readFileSync(
    new URL("../lib/ai-saju/report/generate.ts", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const index = readFileSync(
    new URL("../lib/ai-saju/report/index.ts", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  assert.match(source, /import "server-only"/);
  assert.match(source, /from "@\/lib\/ai"/);
  assert.match(source, /from "@\/lib\/ai-saju\/usage-log"/);
  assert.match(source, /from "@\/lib\/supabase\/admin"/);
  assert.equal(source.includes("customer_name"), false);
  assert.equal(source.includes("customer_phone"), false);
  assert.equal(source.includes("export const maxDuration"), false);
  assert.match(index, /export \{ generateSajuReport \} from "\.\/generate";/);
  assert.match(source, /report_invalid/);
  assert.match(source, /report_insert_failed/);
});

function chartOfBirth() {
  const result = calculateSaju({
    calendar: "solar",
    year: 1990,
    month: 5,
    day: 15,
    hour: 10,
    minute: 0,
  });
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error(result.error);
  return result.chart;
}

test("mock 고정 답은 신년 결과지 검사를 통과하고 저장 제약을 만족한다", async () => {
  await withMockProvider(async () => {
    seed({
      order: {
        gender: "female",
        target_year: 2027,
        chart: chartOfBirth(),
      },
    });
    ai.useRealMock = true;

    const result = await generateSajuReport(ORDER_ID);

    assert.deepEqual(result, { ok: true, status: "ready" });
    assert.equal(orderRow().report_status, "ready");
    assert.equal(ai.calls.length, 1);
    assert.equal(ai.calls[0].schemaName, "saju_report");
    const requestText = JSON.stringify(ai.calls[0]);
    assert.equal(requestText.includes("1990-05-15"), false);
    assert.equal(requestText.includes("1990"), false);
    assert.equal(requestText.includes("홍길동"), false);
    assert.equal(requestText.includes("010-9999-0000"), false);
    assert.equal(state.inserts.length, 1);
    const row = state.inserts[0];
    assertStoredReport(row);
    assert.equal(row.prompt_version, "report-v6");
    assert.equal(validateJsonSchema(REPORT_SCHEMA, row.content), null);
    assert.deepEqual(
      validateReportContent(row.content, NEWYEAR_TOC, "newyear"),
      { ok: true, warnings: [] },
    );
    assert.deepEqual(
      row.content.sections.map((section) => section.heading),
      NEWYEAR_TOC,
    );
    assert.equal(row.content.months.length, 12);
    assert.equal(row.content.quarters.length, 4);
    assert.match(row.content.quarters[0].task, /2~4월/);
    assert.match(row.content.quarters[1].task, /5~7월/);
    assert.match(row.content.quarters[2].task, /8~10월/);
    assert.match(row.content.quarters[3].task, /11월~1월/);
    for (const text of [
      row.content.title,
      row.content.headline,
      row.content.summary,
      row.content.summary_highlight,
      row.content.closing,
    ]) {
      assert.equal(text.startsWith("[mock]"), true);
    }
    for (const section of row.content.sections) {
      assert.equal(section.body.startsWith("[mock]"), true);
      assert.equal(section.highlight.startsWith("[mock]"), true);
      assert.equal(section.body.includes(section.highlight), true);
      assert.equal(section.question.startsWith("[mock]"), true);
      assert.equal(section.answer.startsWith("[mock]"), true);
    }
    for (const quarter of row.content.quarters) {
      assert.equal(quarter.task.startsWith("[mock]"), true);
    }
    assert.equal(
      row.content.summary.includes(row.content.summary_highlight),
      true,
    );
  });
});

test("mock 고정 답은 연애 상품이면 달과 분기를 비운다", async () => {
  await withMockProvider(async () => {
    seed({
      product: {
        slug: "love-marriage",
        character_key: "seonnyeo",
        toc: LOVE_TOC,
      },
      order: { target_year: 2026 },
    });
    ai.useRealMock = true;

    const result = await generateSajuReport(ORDER_ID);

    assert.deepEqual(result, { ok: true, status: "ready" });
    const row = state.inserts[0];
    assertStoredReport(row);
    assert.equal(validateJsonSchema(REPORT_SCHEMA, row.content), null);
    assert.deepEqual(
      validateReportContent(row.content, LOVE_TOC, "love-marriage"),
      { ok: true, warnings: [] },
    );
    assert.deepEqual(row.content.months, []);
    assert.deepEqual(row.content.quarters, []);
  });
});

test("응답 검사가 두 번 실패하면 report_invalid를 로그에 남긴다", async () => {
  seed();
  const invalid = contentFor(NEWYEAR_TOC);
  invalid.sections[0].heading = "다른 제목";
  invalid.sections[0].body = "누설본문표식";
  ai.results.push(okResult(invalid), okResult(invalid));

  const { result, logs } = await captureErrors(() =>
    generateSajuReport(ORDER_ID),
  );

  assert.deepEqual(result, { ok: false, error: "invalid_output" });
  assert.equal(orderRow().report_status, "failed");
  assert.equal(state.inserts.length, 0);
  const serialized = JSON.stringify(logs);
  assert.match(serialized, /report_invalid/);
  assert.match(serialized, /heading_mismatch/);
  assert.equal(serialized.includes("누설본문표식"), false);
});

test("결과지 저장이 실패하면 report_insert_failed를 로그에 남긴다", async () => {
  seed();
  ai.results.push(okResult(contentFor(NEWYEAR_TOC)));
  state.insertError = { code: "23514", message: "누설본문표식" };

  const { result, logs } = await captureErrors(() =>
    generateSajuReport(ORDER_ID),
  );

  assert.deepEqual(result, { ok: false, error: "db_error" });
  assert.equal(orderRow().report_status, "failed");
  const serialized = JSON.stringify(logs);
  assert.match(serialized, /report_insert_failed/);
  assert.match(serialized, /23514/);
  assert.equal(serialized.includes("누설본문표식"), false);
  assert.equal(serialized.includes("홍길동"), false);
});
