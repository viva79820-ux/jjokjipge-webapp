import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");

const secret = "saju-access-test-secret-32chars!!";
const orderId = "40000000-0000-4000-8000-000000000001";
const userId = "10000000-0000-4000-8000-000000000002";
const otherUserId = "10000000-0000-4000-8000-000000000099";
const productId = "20000000-0000-4000-8000-000000000001";
const phone = "010-1234-5678";
const orderColumns =
  "id, order_no, product_name, target_year, customer_name, gender, birth_input, chart, payment_status, paid_at, expires_at, report_status, product_id, user_id";

function load(specifier, adapters = {}) {
  const cache = new Map();
  function resolveFile(name, parent) {
    const raw = name.startsWith("@/")
      ? new URL(`../${name.slice(2)}`, import.meta.url)
      : new URL(name, parent);
    const path = fileURLToPath(raw);
    if (existsSync(path) && statSync(path).isDirectory()) {
      const index = ["index.ts", "index.tsx", "index.js"]
        .map((item) => join(path, item))
        .find((item) => existsSync(item));
      if (index) return index;
    }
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
  order: null,
  product: null,
  report: null,
  calls: [],
  orderError: null,
  orderThrow: null,
};

const jar = { value: null };

let session = {
  data: { user: null },
  error: { name: "AuthSessionMissingError" },
};

function resetMemory() {
  memory.order = null;
  memory.product = null;
  memory.report = null;
  memory.calls = [];
  memory.orderError = null;
  memory.orderThrow = null;
  jar.value = null;
  session = {
    data: { user: null },
    error: { name: "AuthSessionMissingError" },
  };
}

function createAdminClient() {
  return {
    from(table) {
      const query = { table, columns: "", filters: [] };
      const api = {
        select(columns) {
          query.columns = columns;
          return api;
        },
        eq(column, value) {
          query.filters.push({ column, value });
          return api;
        },
        maybeSingle() {
          const snapshot = {
            table: query.table,
            columns: query.columns,
            filters: query.filters.map((filter) => ({ ...filter })),
          };
          memory.calls.push(snapshot);
          if (query.table === "saju_orders" && memory.orderThrow) {
            return Promise.reject(memory.orderThrow);
          }
          return Promise.resolve(run(snapshot));
        },
      };
      return api;
    },
  };
}

function run(query) {
  if (query.table === "saju_orders") {
    if (memory.orderError) return { data: null, error: memory.orderError };
    const id = query.filters.find((filter) => filter.column === "id")?.value;
    if (!memory.order || memory.order.id !== id) {
      return { data: null, error: null };
    }
    return { data: structuredClone(memory.order), error: null };
  }
  if (query.table === "saju_products") {
    const id = query.filters.find((filter) => filter.column === "id")?.value;
    if (!memory.product || memory.product.id !== id) {
      return { data: null, error: null };
    }
    return { data: structuredClone(memory.product), error: null };
  }
  if (query.table === "saju_reports") {
    const id = query.filters.find(
      (filter) => filter.column === "order_id",
    )?.value;
    if (!memory.report || memory.report.order_id !== id) {
      return { data: null, error: null };
    }
    return { data: structuredClone(memory.report), error: null };
  }
  return { data: null, error: { code: "42P01" } };
}

async function createClient() {
  return {
    auth: {
      async getUser() {
        return session;
      },
    },
  };
}

const headersApi = {
  async cookies() {
    return {
      get(name) {
        if (name !== "saju_access" || jar.value == null) return undefined;
        return { name, value: jar.value };
      },
      set() {},
    };
  },
};

const access = load("../lib/ai-saju/access.ts", {
  "server-only": {},
  "next/headers": headersApi,
});
const viewApi = load("../lib/ai-saju/report-view.ts", {
  "server-only": {},
  "next/headers": headersApi,
  "@/lib/supabase/admin": { createAdminClient },
  "@/lib/supabase/server": { createClient },
});

function pillar(stem, branch) {
  return { stem, branch };
}

function productRow() {
  return {
    id: productId,
    slug: "love-marriage",
    character_key: "seonnyeo",
    toc: ["연애", "결혼", "궁합", "시기", "조언"],
  };
}

function orderRow(overrides = {}) {
  return {
    id: orderId,
    order_no: "A-20261203-0001",
    product_name: "연애·결혼 사주",
    target_year: 2027,
    customer_name: "홍길동",
    customer_phone: phone,
    gender: "male",
    birth_input: {
      calendar: "solar",
      year: 1990,
      month: 5,
      day: 13,
      isLeapMonth: false,
      hour: null,
      minute: null,
    },
    chart: {
      hour: null,
      day: pillar("戊", "寅"),
      month: pillar("甲", "子"),
      year: pillar("乙", "亥"),
    },
    payment_status: "paid",
    paid_at: "2026-12-03T01:00:00.000Z",
    expires_at: "2027-12-03T01:00:00.000Z",
    report_status: "ready",
    product_id: productId,
    user_id: otherUserId,
    ...overrides,
  };
}

function allowCookie() {
  jar.value = access.signAccess(
    { ids: [orderId], exp: Date.now() + 60_000 },
    secret,
  );
}

function signIn(id) {
  session = { data: { user: { id } }, error: null };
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

async function withSecret(fn) {
  const previous = process.env.SAJU_ACCESS_SECRET;
  process.env.SAJU_ACCESS_SECRET = secret;
  try {
    return await fn();
  } finally {
    if (previous === undefined) delete process.env.SAJU_ACCESS_SECRET;
    else process.env.SAJU_ACCESS_SECRET = previous;
  }
}

function unknownTimeView(report = null) {
  return {
    orderId,
    orderNo: "A-20261203-0001",
    productSlug: "love-marriage",
    productName: "연애·결혼 사주",
    characterKey: "seonnyeo",
    targetYear: 2027,
    customerName: "홍길동",
    paidAt: "2026-12-03T01:00:00.000Z",
    expiresAt: "2027-12-03T01:00:00.000Z",
    reportStatus: "ready",
    birthLabel: "양력 1990.05.13 · 시간 모름 · 남성",
    pillars: [
      { position: "시주", hanja: null },
      { position: "일주", hanja: "戊寅" },
      { position: "월주", hanja: "甲子" },
      { position: "연주", hanja: "乙亥" },
    ],
    report,
  };
}

test("결과지 보기는 서버 전용이고 연락처 칸을 읽지 않는다", () => {
  const source = readFileSync(
    new URL("../lib/ai-saju/report-view.ts", import.meta.url),
    "utf8",
  );
  assert.equal(source.startsWith('import "server-only";\n'), true);
  assert.equal(source.includes("customer_phone"), false);
  assert.match(source, /hasSajuAccess/);
  assert.match(source, /getUser/);
  assert.match(source, /character_key/);
  assert.match(source, /\btoc\b/);
  assert.match(source, /\bslug\b/);
});

test("쿠키 권한이 있으면 시간 모름 명식과 빈 결과지를 돌려준다", async () => {
  await withSecret(async () => {
    resetMemory();
    allowCookie();
    memory.order = orderRow();
    memory.product = productRow();
    const logged = await captureErrors(() =>
      viewApi.getSajuReportView(orderId),
    );
    assert.deepEqual(logged.result, { ok: true, view: unknownTimeView() });
    assert.equal(JSON.stringify(logged.result).includes(phone), false);
    assert.equal(
      JSON.stringify(logged.result).includes("customer_phone"),
      false,
    );
    assert.deepEqual(logged.logged, []);
    const orderCall = memory.calls.find((call) => call.table === "saju_orders");
    const productCall = memory.calls.find(
      (call) => call.table === "saju_products",
    );
    const reportCall = memory.calls.find(
      (call) => call.table === "saju_reports",
    );
    assert.equal(orderCall.columns, orderColumns);
    assert.equal(orderCall.columns.includes("customer_phone"), false);
    assert.equal(productCall.columns, "character_key, toc, slug");
    assert.equal(reportCall.columns, "content");
    assert.equal(
      memory.calls.some((call) => call.columns.includes("customer_phone")),
      false,
    );
  });
});

test("로그인한 회원 본인이면 쿠키 없이도 허용한다", async () => {
  await withSecret(async () => {
    resetMemory();
    signIn(userId);
    memory.order = orderRow({ user_id: userId });
    memory.product = productRow();
    const result = await viewApi.getSajuReportView(orderId.toUpperCase());
    assert.deepEqual(result, { ok: true, view: unknownTimeView() });
    assert.equal(jar.value, null);
  });
});

test("쿠키도 없고 회원 본인도 아니면 no_access다", async () => {
  await withSecret(async () => {
    resetMemory();
    signIn(otherUserId);
    memory.order = orderRow({ user_id: userId });
    memory.product = productRow();
    const denied = await captureErrors(() =>
      viewApi.getSajuReportView(orderId),
    );
    assert.deepEqual(denied.result, { ok: false, error: "no_access" });
    assert.deepEqual(denied.logged, [
      ["saju-report-view", orderId, "no_access"],
    ]);
    assert.equal(JSON.stringify(denied.logged).includes("홍길동"), false);
    assert.equal(JSON.stringify(denied.logged).includes(phone), false);
    assert.equal(
      memory.calls.some((call) => call.table === "saju_reports"),
      false,
    );

    resetMemory();
    memory.order = orderRow({ user_id: null });
    const guest = await viewApi.getSajuReportView(orderId);
    assert.deepEqual(guest, { ok: false, error: "no_access" });
  });
});

test("결제 전이면 not_paid, 기간이 지났으면 expired다", async () => {
  await withSecret(async () => {
    resetMemory();
    allowCookie();
    memory.order = orderRow({
      payment_status: "pending",
      paid_at: null,
      expires_at: null,
    });
    const unpaid = await viewApi.getSajuReportView(orderId);
    assert.deepEqual(unpaid, { ok: false, error: "not_paid" });

    resetMemory();
    allowCookie();
    memory.order = orderRow({ expires_at: "2020-01-01T00:00:00.000Z" });
    const expired = await viewApi.getSajuReportView(orderId);
    assert.deepEqual(expired, { ok: false, error: "expired" });
    assert.equal(
      memory.calls.some((call) => call.table === "saju_products"),
      false,
    );
  });
});

test("음력 윤달과 태어난 시각은 라벨과 시주에 들어간다", async () => {
  await withSecret(async () => {
    resetMemory();
    allowCookie();
    const content = {
      title: "올해의 흐름",
      summary: "요약입니다",
      sections: [
        {
          heading: "연애",
          body: "본문",
          question: "질문",
          answer: "답변",
        },
      ],
      closing: "참고용입니다",
    };
    memory.order = orderRow({
      gender: "female",
      birth_input: {
        calendar: "lunar",
        year: 1990,
        month: 4,
        day: 1,
        isLeapMonth: true,
        hour: 14,
        minute: 30,
      },
      chart: {
        hour: pillar("丙", "午"),
        day: pillar("戊", "寅"),
        month: pillar("甲", "子"),
        year: pillar("乙", "亥"),
      },
    });
    memory.product = productRow();
    memory.report = { order_id: orderId, content };
    const leap = await viewApi.getSajuReportView(orderId);
    assert.equal(leap.ok, true);
    assert.equal(leap.view.birthLabel, "음력(윤) 1990.04.01 · 14:30 · 여성");
    assert.deepEqual(leap.view.pillars[0], {
      position: "시주",
      hanja: "丙午",
    });
    assert.deepEqual(leap.view.report, content);

    memory.order = orderRow({
      gender: "female",
      birth_input: {
        calendar: "lunar",
        year: 1990,
        month: 4,
        day: 1,
        isLeapMonth: false,
        hour: 14,
        minute: 30,
      },
      chart: memory.order.chart,
    });
    const lunar = await viewApi.getSajuReportView(orderId);
    assert.equal(lunar.view.birthLabel, "음력 1990.04.01 · 14:30 · 여성");
  });
});

test("주문이 없거나 번호가 아니면 해당 오류만 남긴다", async () => {
  await withSecret(async () => {
    resetMemory();
    allowCookie();
    const missing = await viewApi.getSajuReportView(orderId);
    assert.deepEqual(missing, { ok: false, error: "not_found" });

    const leaked = await captureErrors(() => viewApi.getSajuReportView(phone));
    assert.deepEqual(leaked.result, { ok: false, error: "invalid" });
    assert.deepEqual(leaked.logged, [["saju-report-view", "invalid"]]);
    assert.equal(JSON.stringify(leaked.logged).includes(phone), false);
  });
});

test("조회 오류는 invalid와 코드만 남긴다", async () => {
  await withSecret(async () => {
    resetMemory();
    allowCookie();
    memory.order = orderRow();
    memory.orderError = {
      code: "42501",
      message: `permission denied ${phone}`,
    };
    const failed = await captureErrors(() =>
      viewApi.getSajuReportView(orderId),
    );
    assert.deepEqual(failed.result, { ok: false, error: "invalid" });
    assert.deepEqual(failed.logged, [["saju-report-view", orderId, "42501"]]);
    assert.equal(JSON.stringify(failed.logged).includes(phone), false);

    resetMemory();
    allowCookie();
    memory.orderThrow = new Error(`db down ${phone}`);
    const thrown = await captureErrors(() =>
      viewApi.getSajuReportView(orderId),
    );
    assert.deepEqual(thrown.result, { ok: false, error: "invalid" });
    assert.deepEqual(thrown.logged, [["saju-report-view", orderId, "invalid"]]);
    assert.equal(JSON.stringify(thrown.logged).includes(phone), false);
  });
});
