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
  "id, order_no, product_name, target_year, customer_name, gender, birth_input, chart, personal_purged_at, payment_method, payment_status, paid_at, expires_at, report_status, product_id, user_id";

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
        if (name.startsWith("node:") || name === "lunar-javascript")
          return require(name);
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
const { buildReportVisualData, resolveReportChart } = load(
  "../lib/ai-saju/report/visual-data.ts",
  { "server-only": {} },
);
const {
  calculateSaju,
  calculateDaeun,
  currentDaeun,
  chartTenGods,
  monthFlows,
  tenGodOfStem,
  tenGodOfBranch,
} = load("../lib/saju/index.ts");
const {
  splitReportBody,
  firstTermMentions,
  reportSummaryText,
  omitCounselorIntro,
  omitReportCounselorIntro,
} = load("../lib/ai-saju/report/prose.ts");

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
    payment_method: "portone_test",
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
    paymentMethod: "portone_test",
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
    monthCells: null,
    quarterCells: null,
    visuals: null,
  };
}

const monthLabels = [
  "2월",
  "3월",
  "4월",
  "5월",
  "6월",
  "7월",
  "8월",
  "9월",
  "10월",
  "11월",
  "12월",
  "이듬해 1월",
];

const quarterLabels = ["1분기", "2분기", "3분기", "4분기"];

function monthList(count, keyword = "시작", tone = "good") {
  return Array.from({ length: count }, () => ({ keyword, tone }));
}

function quarterList() {
  return [
    { task: "배울 것 하나 정하기" },
    { task: "시작한 일 기록해 두기" },
    { task: "쉬는 날 미리 달력에 잡기" },
    { task: "한 해 정리하기" },
  ];
}

function v2Section(overrides = {}) {
  return {
    heading: "달마다의 흐름",
    body: "3월은 시작하기 좋은 달이다.",
    highlight: "시작하기 좋은 달",
    question: "어느 달이 좋아요?",
    answer: "3월에 시작해 보세요.",
    ...overrides,
  };
}

function v2Content(overrides = {}) {
  return {
    title: "홍길동님의 2027년",
    headline: "올해는 받는 해다",
    summary: "그래서 올해는 사람과 배움에서 힘을 얻는 해다.",
    summary_highlight: "사람과 배움에서 힘을 얻는 해",
    sections: [v2Section()],
    months: Array.from({ length: 12 }, (_, index) => ({
      keyword: ["봄", "준비완료", "시작", "쉼"][index % 4],
      tone: ["good", "steady", "care"][index % 3],
    })),
    quarters: quarterList(),
    closing: "참고용입니다",
    ...overrides,
  };
}

async function openedReport(content, slug = "love-marriage") {
  resetMemory();
  allowCookie();
  memory.order = orderRow();
  memory.product = { ...productRow(), slug };
  memory.report = { order_id: orderId, content };
  return viewApi.getSajuReportView(orderId);
}

test("결과지 보기는 서버 전용이고 연락처 칸을 읽지 않는다", () => {
  const source = readFileSync(
    new URL("../lib/ai-saju/report-view.ts", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  assert.equal(source.startsWith('import "server-only";\n'), true);
  assert.equal(source.includes("customer_phone"), false);
  assert.match(source, /hasSajuAccess/);
  assert.match(source, /getUser/);
  assert.match(source, /character_key/);
  assert.match(source, /\btoc\b/);
  assert.match(source, /\bslug\b/);
});

test("화면 자료는 저장 명식을 우선하고, 빈 명식은 다시 계산한다", async () => {
  const birth = orderRow().birth_input;
  const stored = orderRow().chart;
  const calculated = calculateSaju(birth).chart;
  assert.equal(resolveReportChart(stored, birth), stored);
  assert.deepEqual(resolveReportChart(null, birth), calculated);
  assert.equal(resolveReportChart(null, { ...birth, month: 13 }), null);

  await withSecret(async () => {
    resetMemory();
    allowCookie();
    memory.order = orderRow({ chart: null });
    memory.product = {
      ...productRow(),
      slug: "newyear",
      character_key: "mago",
    };
    memory.report = { order_id: orderId, content: v2Content() };
    const result = await viewApi.getSajuReportView(orderId);
    assert.equal(result.ok, true);
    assert.deepEqual(result.view.visuals.elements, calculated.elements);
    assert.equal(result.view.visuals.months.length, 12);
    for (const key of ["birth_input", "calendar", "standardTime", "solar"]) {
      assert.equal(JSON.stringify(result.view.visuals).includes(key), false);
    }
  });
});

test("오행·십신과 월운·대운은 서버 계산값을 화면 라벨로 변환한다", () => {
  const birth = orderRow().birth_input;
  const chart = calculateSaju(birth).chart;
  const input = {
    chart,
    birth,
    gender: "male",
    targetYear: 2027,
    currentYear: 2026,
  };
  const traditional = buildReportVisualData({
    ...input,
    productSlug: "traditional-saju",
  });
  const yearly = buildReportVisualData({ ...input, productSlug: "newyear" });
  assert.deepEqual(traditional.elements, chart.elements);
  assert.equal(traditional.total, 6);
  const allGods = Object.values(chartTenGods(chart))
    .filter(Boolean)
    .flatMap(({ stem, branch }) => [stem, branch])
    .filter((god) => god !== "일간");
  for (const { god, count } of traditional.counts) {
    assert.equal(count, allGods.filter((entry) => entry === god).length);
  }
  assert.equal(
    traditional.wealthCount,
    allGods.filter((god) => /정재|편재/.test(god)).length,
  );
  assert.equal(traditional.keywords.length, 3);
  assert.equal(new Set(traditional.keywords.map(({ label }) => label)).size, 3);
  assert.deepEqual(
    traditional.years.map(({ label }) => label),
    ["2027년", "2028년"],
  );
  assert.deepEqual(traditional.months, []);
  assert.equal(traditional.decades.length, 10);
  const active = currentDaeun(calculateDaeun(birth, "male"), 2026);
  assert.deepEqual(
    traditional.decades
      .filter(({ current }) => current)
      .map(({ startYear }) => startYear),
    [active.startYear],
  );
  assert.deepEqual(yearly.decades, []);
  assert.equal(yearly.months.length, 12);
  assert.equal(yearly.months[0].label, "2월");
  assert.equal(yearly.months.at(-1).label, "이듬해 1월");
  assert.deepEqual(
    yearly.months.map(({ gods }) => gods),
    monthFlows(2027).map(({ pillar }) => [
      tenGodOfStem(chart.day.stem, pillar.stem),
      tenGodOfBranch(chart.day.stem, pillar.branch),
    ]),
  );
});

test("첫 문장, 두 문장씩 두 단락, 펼칠 단락과 첫 용어를 나눈다", () => {
  const body =
    "핵심은 기록입니다. 2.5일이면 됩니다. 다음은 정인입니다. 정인이 또 나옵니다. 정재도 함께 봅니다. 편관은 마지막입니다.";
  assert.deepEqual(splitReportBody(body), {
    lead: "핵심은 기록입니다.",
    preview: [
      "2.5일이면 됩니다. 다음은 정인입니다.",
      "정인이 또 나옵니다. 정재도 함께 봅니다.",
    ],
    more: ["편관은 마지막입니다."],
  });
  assert.deepEqual(splitReportBody("짧은 문장"), {
    lead: "짧은 문장",
    preview: [],
    more: [],
  });
  const seen = new Set();
  assert.deepEqual(
    firstTermMentions("긍정인 사람과 정인·편인, 정인을 봅니다.", seen).map(
      ({ term }) => term,
    ),
    ["정인", "편인"],
  );
  assert.deepEqual(
    firstTermMentions("편인과 비견을 봅니다.", seen).map(({ term }) => term),
    ["비견"],
  );
});

test("이전 총평의 독립된 자기소개 문장만 화면에서 숨긴다", () => {
  assert.equal(
    reportSummaryText(
      "저는 AI가 만든 가상 상담사 쪽집게도사입니다. 차근차근 해 보세요.",
    ),
    "차근차근 해 보세요.",
  );
  assert.equal(
    reportSummaryText("저는 기록을 먼저 해 보시길 권합니다."),
    "저는 기록을 먼저 해 보시길 권합니다.",
  );
  assert.equal(
    omitCounselorIntro(
      "힘을 한곳에 모으면 일이 풀립니다. 나는 이 명식을 바탕으로 이야기하는 AI 가상 상담사 마고할매다.",
    ),
    "힘을 한곳에 모으면 일이 풀립니다.",
  );
  assert.equal(
    omitCounselorIntro("AI 상담사 마고할머니예요. 오늘은 한 가지만 정하세요."),
    "오늘은 한 가지만 정하세요.",
  );
  assert.equal(
    omitCounselorIntro("가상 상담사입니다. 기록을 먼저 남겨 보세요."),
    "기록을 먼저 남겨 보세요.",
  );
  const kept = "올해는 천천히 가면 돼요.";
  assert.equal(omitCounselorIntro(kept), kept);
  const report = {
    summary: "요점입니다. 나는 AI 가상 상담사 마고할매다.",
    closing: "가상 상담사입니다.",
    sections: [
      {
        body: "핵심입니다. AI 상담사 쪽집게도사예요.",
        answer: "답입니다.",
      },
    ],
  };
  assert.deepEqual(omitReportCounselorIntro(report), {
    summary: "요점입니다.",
    closing: "",
    sections: [{ body: "핵심입니다.", answer: "답입니다." }],
  });
});

test("원국과 십신 묶음은 화면 용어로 한 번씩 푼다", () => {
  const seen = new Set();
  assert.deepEqual(
    firstTermMentions(
      "원국의 비겁과 식상, 관성과 인성을 타고난 사주에서 봅니다. 원국은 다시 보지 않습니다.",
      seen,
    ).map(({ term, meaning }) => [term, meaning]),
    [
      ["원국", "타고난 사주"],
      ["비겁", "나와 비슷한 사람과 겨루는 힘"],
      ["식상", "표현하고 일을 펼치는 힘"],
      ["관성", "규칙과 책임을 맡는 힘"],
      ["인성", "배우고 도움을 받는 힘"],
    ],
  );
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

test("정통 종합사주 주문은 권한을 확인한 뒤 도사의 저장 결과지를 읽는다", async () => {
  await withSecret(async () => {
    resetMemory();
    memory.order = orderRow({ product_name: "정통 종합사주", user_id: null });
    const toc = [
      "기질과 강점",
      "직업·사업",
      "재물과 소비",
      "계약·문서",
      "올해 흐름과 실천 조언",
    ];
    memory.product = {
      ...productRow(),
      slug: "traditional-saju",
      character_key: "dosa",
      toc,
    };
    const sections = toc.map((heading) => v2Section({ heading }));
    const content = v2Content({ title: "정통 종합사주", sections });
    memory.report = { order_id: orderId, content };

    const denied = await captureErrors(() =>
      viewApi.getSajuReportView(orderId),
    );
    assert.deepEqual(denied.result, { ok: false, error: "no_access" });
    assert.deepEqual(
      memory.calls.map(({ table }) => table),
      ["saju_orders"],
    );

    allowCookie();
    const opened = await viewApi.getSajuReportView(orderId);
    assert.equal(opened.ok, true);
    assert.equal(opened.view.characterKey, "dosa");
    assert.equal(opened.view.report.summary, content.summary);
    assert.deepEqual(opened.view.report.sections, sections);
    assert.equal(opened.view.monthCells, null);
    assert.equal(opened.view.quarterCells, null);

    memory.product.character_key = "mago";
    const wrongCharacter = await captureErrors(() =>
      viewApi.getSajuReportView(orderId),
    );
    assert.deepEqual(wrongCharacter.result, { ok: false, error: "invalid" });

    memory.product = { ...productRow(), character_key: "dosa" };
    const wrongProduct = await captureErrors(() =>
      viewApi.getSajuReportView(orderId),
    );
    assert.deepEqual(wrongProduct.result, { ok: false, error: "invalid" });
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
    memory.order = orderRow({
      payment_status: "refunded",
    });
    const refunded = await viewApi.getSajuReportView(orderId);
    assert.deepEqual(refunded, { ok: false, error: "refunded" });

    resetMemory();
    memory.order = orderRow({
      payment_status: "refunded",
      user_id: userId,
    });
    const hidden = await viewApi.getSajuReportView(orderId);
    assert.deepEqual(hidden, { ok: false, error: "no_access" });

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

test("무통장 결과지는 미결제·만료·타인 주문이면 본문 조회 전에 차단한다", async () => {
  await withSecret(async () => {
    for (const [changes, error] of [
      [
        { payment_status: "pending", paid_at: null, expires_at: null },
        "not_paid",
      ],
      [
        { payment_status: "cancelled", paid_at: null, expires_at: null },
        "not_paid",
      ],
      [{ expires_at: new Date().toISOString() }, "expired"],
      [{ user_id: otherUserId }, "no_access"],
    ]) {
      resetMemory();
      signIn(userId);
      allowCookie();
      memory.order = orderRow({
        user_id: userId,
        payment_method: "bank_transfer",
        ...changes,
      });
      assert.deepEqual(
        (await captureErrors(() => viewApi.getSajuReportView(orderId))).result,
        { ok: false, error },
      );
      assert.deepEqual(
        memory.calls.map(({ table }) => table),
        ["saju_orders"],
      );
    }
  });
});

test("KCP 두 수단과 기존 수단 모두 결제·열람 조건을 충족하면 결과지를 연다", async () => {
  await withSecret(async () => {
    for (const paymentMethod of [
      "kcp_test",
      "kcp_live",
      "portone_test",
      "portone_live",
      "bank_transfer",
    ]) {
      resetMemory();
      allowCookie();
      memory.order = orderRow({ payment_method: paymentMethod, user_id: null });
      memory.product = productRow();
      const { result } = await captureErrors(() =>
        viewApi.getSajuReportView(orderId),
      );
      assert.equal(result.ok, true, paymentMethod);
      assert.equal(result.view.paymentMethod, paymentMethod);
    }

    for (const [changes, error] of [
      [{ payment_status: "pending" }, "not_paid"],
      [{ payment_status: "refunded" }, "refunded"],
      [{ expires_at: "2000-01-01T00:00:00Z" }, "expired"],
    ]) {
      resetMemory();
      allowCookie();
      memory.order = orderRow({ payment_method: "kcp_live", ...changes });
      const { result } = await captureErrors(() =>
        viewApi.getSajuReportView(orderId),
      );
      assert.deepEqual(result, { ok: false, error });
      assert.deepEqual(
        memory.calls.map(({ table }) => table),
        ["saju_orders"],
      );
    }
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

test("v2 저장본은 한 줄 풀이와 핵심 문구, 달·분기 이름을 읽는다", async () => {
  await withSecret(async () => {
    const content = v2Content();
    const result = await openedReport(content, "newyear");
    assert.equal(result.ok, true);
    assert.equal(result.view.productSlug, "newyear");
    assert.equal(result.view.report.headline, "올해는 받는 해다");
    assert.equal(
      result.view.report.summaryHighlight,
      "사람과 배움에서 힘을 얻는 해",
    );
    assert.equal(result.view.report.sections[0].highlight, "시작하기 좋은 달");
    assert.equal("summary_highlight" in result.view.report, false);
    assert.equal("months" in result.view.report, false);
    assert.equal("quarters" in result.view.report, false);
    assert.deepEqual(
      result.view.monthCells.map((cell) => cell.label),
      monthLabels,
    );
    assert.equal(result.view.monthCells[0].label, "2월");
    assert.equal(result.view.monthCells[0].keyword, "봄");
    assert.equal(result.view.monthCells[0].tone, "good");
    assert.equal(result.view.monthCells[1].keyword, "준비완료");
    assert.equal(result.view.monthCells[1].tone, "steady");
    assert.equal(result.view.monthCells[2].tone, "care");
    assert.equal(result.view.monthCells[11].label, "이듬해 1월");
    assert.deepEqual(
      result.view.quarterCells.map((cell) => ({
        label: cell.label,
        task: cell.task,
      })),
      quarterLabels.map((label, index) => ({
        label,
        task: content.quarters[index].task,
      })),
    );
    assert.equal(result.view.quarterCells[0].label, "1분기");
    assert.equal(result.view.quarterCells[3].label, "4분기");
  });
});

test("핵심 문구가 본문에 없으면 그 칸만 빼고 결과지는 연다", async () => {
  await withSecret(async () => {
    const result = await openedReport(
      v2Content({
        headline: 1,
        summary: "총평 본문입니다.",
        summary_highlight: "없는 문구",
        sections: [
          v2Section({
            body: "본문만 있는 달이다.",
            highlight: "시작하기 좋은 달",
          }),
        ],
      }),
      "newyear",
    );
    assert.equal(result.ok, true);
    assert.equal("headline" in result.view.report, false);
    assert.equal("summaryHighlight" in result.view.report, false);
    assert.deepEqual(result.view.report.sections[0], {
      heading: "달마다의 흐름",
      body: "본문만 있는 달이다.",
      question: "어느 달이 좋아요?",
      answer: "3월에 시작해 보세요.",
    });
    assert.equal(result.view.monthCells.length, 12);
  });
});

test("예전 저장본은 새 칸 없이 그대로 열리고 달·분기는 비운다", async () => {
  await withSecret(async () => {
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
    const legacy = await openedReport(content);
    assert.equal(legacy.ok, true);
    assert.deepEqual(legacy.view.report, content);
    assert.equal(legacy.view.monthCells, null);
    assert.equal(legacy.view.quarterCells, null);

    const newyear = await openedReport(content, "newyear");
    assert.equal(newyear.ok, true);
    assert.deepEqual(newyear.view.report, content);
    assert.equal(newyear.view.monthCells, null);
    assert.equal(newyear.view.quarterCells, null);
  });
});

test("달 칸이 12개가 아니거나 값이 맞지 않으면 monthCells는 null이다", async () => {
  await withSecret(async () => {
    const short = await openedReport(
      v2Content({ months: monthList(11) }),
      "newyear",
    );
    assert.equal(short.ok, true);
    assert.equal(short.view.monthCells, null);
    assert.equal(short.view.quarterCells.length, 4);

    const badTone = v2Content();
    badTone.months[3] = { keyword: "시작", tone: "bad" };
    const tone = await openedReport(badTone, "newyear");
    assert.equal(tone.ok, true);
    assert.equal(tone.view.monthCells, null);

    const longKeyword = v2Content();
    longKeyword.months[11] = { keyword: "다섯글자야", tone: "care" };
    const keyword = await openedReport(longKeyword, "newyear");
    assert.equal(keyword.ok, true);
    assert.equal(keyword.view.monthCells, null);
  });
});

test("연애·결혼 상품은 달·분기 자료가 있어도 칸을 만들지 않는다", async () => {
  await withSecret(async () => {
    const result = await openedReport(v2Content(), "love-marriage");
    assert.equal(result.ok, true);
    assert.equal(result.view.monthCells, null);
    assert.equal(result.view.quarterCells, null);
    assert.equal("months" in result.view.report, false);
    assert.equal("quarters" in result.view.report, false);
    assert.equal(result.view.report.headline, "올해는 받는 해다");
  });
});
