import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const root = new URL("../", import.meta.url);
const read = (file) => readFileSync(new URL(file, root), "utf8");

const cronValue = "cron-test-value";
const orderId = "40000000-0000-4000-8000-000000000001";
const userId = "10000000-0000-4000-8000-000000000002";
const retentionMessage =
  "개인정보 보관 기간이 끝나 결과지를 다시 만들 수 없어요.";
const countKeys = [
  "lookup_attempts_deleted",
  "unpaid_orders_deleted",
  "personal_purged",
  "old_orders_deleted",
];
const chatCountKeys = [
  "chat_threads_deleted",
  "unpaid_passes_deleted",
  "old_passes_deleted",
  "free_attempts_deleted",
];
const responseKeys = [...countKeys, ...chatCountKeys];

function loadTree(specifier, adapters = {}) {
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

function NextResponse(body, init = {}) {
  this.status = init.status ?? 200;
  this.body = body;
  this.headers = init.headers ?? {};
}
NextResponse.json = (data, init = {}) => {
  const response = new NextResponse(JSON.stringify(data), init);
  response.data = data;
  return response;
};

const rpcState = {
  clients: 0,
  calls: [],
  deletes: [],
  deleteResult: { error: null },
  deleteExplode: null,
  result: { data: null, error: null },
  byName: null,
  explode: null,
  explodeOn: null,
};

function createRpcClient() {
  rpcState.clients += 1;
  return {
    rpc(name, args) {
      rpcState.calls.push({ name, args });
      if (
        rpcState.explode &&
        (rpcState.explodeOn == null || rpcState.explodeOn === name)
      ) {
        return Promise.reject(rpcState.explode);
      }
      return Promise.resolve(rpcState.byName?.[name] ?? rpcState.result);
    },
    from(table) {
      const api = {
        delete() {
          return api;
        },
        lt(column, value) {
          rpcState.deletes.push({ table, column, value });
          if (rpcState.deleteExplode) {
            return Promise.reject(rpcState.deleteExplode);
          }
          return Promise.resolve(rpcState.deleteResult);
        },
      };
      return api;
    },
  };
}

const { GET } = loadTree("../app/api/cron/saju-retention/route.ts", {
  "next/server": { NextResponse },
  "@/lib/supabase/admin": { createAdminClient: createRpcClient },
});

function resetRpc(result = { data: null, error: null }) {
  rpcState.clients = 0;
  rpcState.calls = [];
  rpcState.deletes = [];
  rpcState.deleteResult = { error: null };
  rpcState.deleteExplode = null;
  rpcState.result = result;
  rpcState.byName = null;
  rpcState.explode = null;
  rpcState.explodeOn = null;
}

const reportCounts = {
  lookup_attempts_deleted: 4,
  unpaid_orders_deleted: 3,
  personal_purged: 2,
  old_orders_deleted: 1,
};

const chatCounts = {
  chat_threads_deleted: 6,
  unpaid_passes_deleted: 5,
  old_passes_deleted: 0,
  free_attempts_deleted: 7,
};

function reportPayload(extra = {}) {
  return {
    data: {
      ...reportCounts,
      customer_name: "홍길동",
      customer_phone: "010-1234-5678",
      birth_input: { year: 1990 },
      ...extra,
    },
    error: null,
  };
}

function assertIntegerCounts(data) {
  assert.deepEqual(Object.keys(data), responseKeys);
  for (const value of Object.values(data)) {
    assert.equal(typeof value, "number");
    assert.equal(Number.isSafeInteger(value), true);
    assert.equal(value >= 0, true);
  }
}

async function capture(fn) {
  const logged = [];
  const methods = ["error", "info", "log", "warn", "debug"];
  const previous = new Map();
  for (const method of methods) {
    previous.set(method, console[method]);
    console[method] = (...args) => {
      logged.push([method, ...args]);
    };
  }
  try {
    return { result: await fn(), logged };
  } finally {
    for (const method of methods) console[method] = previous.get(method);
  }
}

function assertNoPersonal(value) {
  const text = JSON.stringify(value);
  assert.equal(text.includes("customer_name"), false);
  assert.equal(text.includes("customer_phone"), false);
  assert.equal(text.includes("birth"), false);
  assert.equal(text.includes("홍길동"), false);
  assert.equal(text.includes("010-"), false);
  assert.equal(text.includes("1990"), false);
}

test("비밀값이 없거나 다르면 401이고 함수를 부르지 않는다", async () => {
  const previous = process.env.CRON_SECRET;
  const url = "http://localhost/api/cron/saju-retention";
  try {
    for (const [secret, header] of [
      [undefined, null],
      ["", "Bearer cron-test-value"],
      [cronValue, null],
      [cronValue, "Bearer wrong-value"],
      [cronValue, "bearer cron-test-value"],
    ]) {
      resetRpc();
      if (secret === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = secret;
      const response = await GET(
        new Request(url, {
          headers: header ? { authorization: header } : undefined,
        }),
      );
      assert.equal(response.status, 401);
      assert.equal(response.body, null);
      assert.equal(response.headers["Cache-Control"], "no-store");
      assert.equal(rpcState.clients, 0);
      assert.equal(rpcState.calls.length, 0);
    }
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
});

test("파기 건수를 기록하고 타로 상담에는 한국 시간 기준 1년 전을 넘긴다", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date("2028-02-29T04:12:34.567+09:00"),
  });
  const previous = process.env.CRON_SECRET;
  process.env.CRON_SECRET = cronValue;
  resetRpc();
  rpcState.byName = {
    purge_saju_retention: reportPayload({ leaked_text: "본문" }),
    purge_saju_chat_retention: {
      data: {
        ...chatCounts,
        customer_name: "홍길동",
        customer_phone: "010-1234-5678",
        note: "본문 1990",
      },
      error: null,
    },
    purge_order_consult_requests: { data: 0, error: null },
  };
  try {
    const { result, logged } = await capture(() =>
      GET(
        new Request("http://localhost/api/cron/saju-retention", {
          headers: { authorization: `Bearer ${cronValue}` },
        }),
      ),
    );
    const counts = { ...reportCounts, ...chatCounts };
    assert.equal(result.status, 200);
    assert.equal(chatCountKeys.length, 4);
    assert.equal(responseKeys.length, 8);
    assertIntegerCounts(result.data);
    assert.deepEqual(result.data, counts);
    assert.equal(result.headers["Cache-Control"], "no-store");
    assert.deepEqual(rpcState.calls, [
      { name: "purge_saju_retention", args: undefined },
      { name: "purge_saju_chat_retention", args: undefined },
      {
        name: "purge_order_consult_requests",
        args: { p_before: "2027-02-27T19:12:34.567Z" },
      },
    ]);
    assert.equal(rpcState.clients, 1);
    assert.deepEqual(logged, [
      [
        "info",
        "saju_retention_purge",
        { ...counts, order_consult_requests_deleted: 0 },
      ],
    ]);
    assertNoPersonal(logged);
    assertNoPersonal(result.data);
    assert.equal(JSON.stringify(result.data).includes("본문"), false);
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
});

test("타로 상담 파기만 실패하면 사주 파기 건수와 오류 코드만 남기고 500을 돌려준다", async () => {
  const previous = process.env.CRON_SECRET;
  process.env.CRON_SECRET = cronValue;
  const request = new Request("http://localhost/api/cron/saju-retention", {
    headers: { authorization: `Bearer ${cronValue}` },
  });
  const counts = { ...reportCounts, ...chatCounts };
  try {
    for (const [payload, code] of [
      [
        { data: null, error: { code: "PGRST202", message: "홍길동" } },
        "PGRST202",
      ],
      [
        { data: null, error: { code: "57014", details: "010-9999-0000" } },
        "57014",
      ],
      [{ data: -1, error: null }, "failed"],
      [new Error("홍길동"), "failed"],
    ]) {
      resetRpc();
      rpcState.byName = {
        purge_saju_retention: reportPayload(),
        purge_saju_chat_retention: { data: chatCounts, error: null },
        purge_order_consult_requests: payload,
      };
      if (payload instanceof Error) {
        rpcState.explode = payload;
        rpcState.explodeOn = "purge_order_consult_requests";
      }
      const { result, logged } = await capture(() => GET(request));
      assert.equal(result.status, 500);
      assert.equal(result.body, null);
      assert.equal(result.headers["Cache-Control"], "no-store");
      assert.deepEqual(
        rpcState.calls.map((call) => call.name),
        [
          "purge_saju_retention",
          "purge_saju_chat_retention",
          "purge_order_consult_requests",
        ],
      );
      assert.deepEqual(logged, [
        [
          "error",
          "saju_retention_purge_failed",
          "purge_order_consult_requests",
          code,
        ],
        ["info", "saju_retention_purge", counts],
      ]);
    }
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
});

test("결과지 파기가 실패해도 타로 파기를 실행하고 500을 돌려준다", async () => {
  const previous = process.env.CRON_SECRET;
  process.env.CRON_SECRET = cronValue;
  const url = "http://localhost/api/cron/saju-retention";
  const header = { authorization: `Bearer ${cronValue}` };
  try {
    for (const [payload, code] of [
      [
        {
          data: null,
          error: {
            code: "PGRST202",
            message: "홍길동 010-9999-0000 birth 1990",
            details: "customer_name",
          },
        },
        "PGRST202",
      ],
      [reportPayload({ lookup_attempts_deleted: 1.5 }), "failed"],
      [new Error("customer_name 홍길동 birth 1990-05-13"), "failed"],
    ]) {
      resetRpc(payload);
      rpcState.byName = {
        purge_order_consult_requests: { data: 2, error: null },
      };
      if (payload instanceof Error) {
        rpcState.explode = payload;
        rpcState.explodeOn = "purge_saju_retention";
      }
      const { result, logged } = await capture(() =>
        GET(new Request(url, { headers: header })),
      );
      assert.equal(result.status, 500);
      assert.equal(result.body, null);
      assert.deepEqual(
        rpcState.calls.map((call) => call.name),
        ["purge_saju_retention", "purge_order_consult_requests"],
      );
      assert.deepEqual(logged, [
        ["error", "saju_retention_purge_failed", "purge_saju_retention", code],
        ["info", "saju_retention_purge", { order_consult_requests_deleted: 2 }],
      ]);
      assertNoPersonal(logged);
    }
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
});

test("대화 파기가 실패해도 타로 파기를 실행하고 성공한 건수를 남긴다", async () => {
  const previous = process.env.CRON_SECRET;
  process.env.CRON_SECRET = cronValue;
  const url = "http://localhost/api/cron/saju-retention";
  const header = { authorization: `Bearer ${cronValue}` };
  const expectedLog = (code) => [
    ["error", "saju_retention_purge_failed", "purge_saju_chat_retention", code],
    [
      "info",
      "saju_retention_purge",
      { ...reportCounts, order_consult_requests_deleted: 2 },
    ],
  ];
  try {
    resetRpc({ data: 2, error: null });
    rpcState.byName = {
      purge_saju_retention: reportPayload(),
      purge_saju_chat_retention: {
        data: null,
        error: {
          code: "PGRST202",
          message: "홍길동 010-9999-0000 birth 1990",
          details: "customer_name",
        },
      },
    };
    const missing = await capture(() =>
      GET(new Request(url, { headers: header })),
    );
    assert.equal(missing.result.status, 500);
    assert.deepEqual(missing.result.data, { code: "chat_purge_failed" });
    assert.equal(missing.result.headers["Cache-Control"], "no-store");
    assert.deepEqual(missing.logged, expectedLog("PGRST202"));
    assert.deepEqual(
      rpcState.calls.map((call) => call.name),
      [
        "purge_saju_retention",
        "purge_saju_chat_retention",
        "purge_order_consult_requests",
      ],
    );
    assertNoPersonal(missing.logged);
    assertNoPersonal(missing.result.data);
    assert.equal(
      JSON.stringify(missing.result.data).includes("PGRST202"),
      false,
    );

    resetRpc({ data: 2, error: null });
    rpcState.byName = {
      purge_saju_retention: reportPayload(),
      purge_saju_chat_retention: {
        data: {
          chat_threads_deleted: 1.5,
          unpaid_passes_deleted: "2",
          old_passes_deleted: -1,
          customer_phone: "010-0000-0000",
          note: "본문",
        },
        error: null,
      },
    };
    const bad = await capture(() => GET(new Request(url, { headers: header })));
    assert.equal(bad.result.status, 500);
    assert.deepEqual(bad.result.data, { code: "chat_purge_failed" });
    assert.deepEqual(bad.logged, expectedLog("failed"));
    for (const value of Object.values(bad.logged[1][2])) {
      assert.equal(Number.isSafeInteger(value), true);
    }
    assertNoPersonal(bad.logged);
    assert.equal(JSON.stringify(bad.result.data).includes("본문"), false);

    resetRpc({ data: 2, error: null });
    rpcState.byName = {
      purge_saju_retention: reportPayload(),
    };
    rpcState.explode = new Error("customer_name 홍길동 birth 1990-05-13");
    rpcState.explodeOn = "purge_saju_chat_retention";
    const thrown = await capture(() =>
      GET(new Request(url, { headers: header })),
    );
    assert.equal(thrown.result.status, 500);
    assert.deepEqual(thrown.result.data, { code: "chat_purge_failed" });
    assert.deepEqual(thrown.logged, expectedLog("failed"));
    assert.deepEqual(
      rpcState.calls.map((call) => call.name),
      [
        "purge_saju_retention",
        "purge_saju_chat_retention",
        "purge_order_consult_requests",
      ],
    );
    assertNoPersonal(thrown.logged);
    assertNoPersonal(thrown.result.data);
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
});

test("대화와 타로 파기가 모두 실패하면 두 오류 코드와 결과지 건수를 남긴다", async () => {
  const previous = process.env.CRON_SECRET;
  process.env.CRON_SECRET = cronValue;
  try {
    resetRpc();
    rpcState.byName = {
      purge_saju_retention: reportPayload(),
      purge_saju_chat_retention: {
        data: null,
        error: { code: "PGRST202", message: "홍길동" },
      },
      purge_order_consult_requests: {
        data: null,
        error: { code: "57014", details: "010-9999-0000" },
      },
    };
    const { result, logged } = await capture(() =>
      GET(
        new Request("http://localhost/api/cron/saju-retention", {
          headers: { authorization: `Bearer ${cronValue}` },
        }),
      ),
    );
    assert.equal(result.status, 500);
    assert.deepEqual(logged, [
      [
        "error",
        "saju_retention_purge_failed",
        "purge_saju_chat_retention",
        "PGRST202",
      ],
      [
        "error",
        "saju_retention_purge_failed",
        "purge_order_consult_requests",
        "57014",
      ],
      ["info", "saju_retention_purge", reportCounts],
    ]);
    assertNoPersonal(logged);
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
});

test("24시간이 지난 이메일 발송 기록을 지우고 실패하면 코드만 남긴다", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date("2026-12-14T15:00:00.000Z"),
  });
  const previous = process.env.CRON_SECRET;
  process.env.CRON_SECRET = cronValue;
  const url = "http://localhost/api/cron/saju-retention";
  const header = { authorization: `Bearer ${cronValue}` };
  const ready = {
    purge_saju_retention: reportPayload(),
    purge_saju_chat_retention: { data: chatCounts, error: null },
    purge_order_consult_requests: { data: 0, error: null },
  };
  try {
    resetRpc();
    const denied = await GET(new Request(url));
    assert.equal(denied.status, 401);
    assert.equal(rpcState.clients, 0);
    assert.equal(rpcState.deletes.length, 0);

    resetRpc();
    rpcState.byName = ready;
    const ok = await capture(() => GET(new Request(url, { headers: header })));
    assert.equal(ok.result.status, 200);
    assert.deepEqual(Object.keys(ok.result.data), responseKeys);
    assert.equal("email_sends_deleted" in ok.result.data, false);
    assert.deepEqual(rpcState.deletes, [
      {
        table: "saju_email_sends",
        column: "created_at",
        value: "2026-12-13T15:00:00.000Z",
      },
    ]);
    assert.deepEqual(ok.logged, [
      [
        "info",
        "saju_retention_purge",
        { ...reportCounts, ...chatCounts, order_consult_requests_deleted: 0 },
      ],
    ]);
    assert.match(
      read("lib/ai-saju/email-send.ts"),
      /\.from\(sendTable\)\s*\.delete\(\)\s*\.lt\("created_at", isoBefore\(now, dayMs\)\)/,
    );

    for (const [payload, code] of [
      [
        { error: { code: "42501", message: "guest@example.com 홍길동" } },
        "42501",
      ],
      [null, "failed"],
    ]) {
      resetRpc();
      rpcState.byName = ready;
      if (payload) rpcState.deleteResult = payload;
      else rpcState.deleteExplode = new Error("010-9999-0000 birth 1990");
      const failed = await capture(() =>
        GET(new Request(url, { headers: header })),
      );
      assert.equal(failed.result.status, 500);
      assert.equal(failed.result.body, null);
      assert.equal(failed.result.headers["Cache-Control"], "no-store");
      assert.deepEqual(
        rpcState.calls.map((call) => call.name),
        [
          "purge_saju_retention",
          "purge_saju_chat_retention",
          "purge_order_consult_requests",
        ],
      );
      assert.equal(rpcState.deletes.length, 1);
      assert.deepEqual(failed.logged, [
        [
          "error",
          "saju_retention_purge_failed",
          "purge_saju_email_sends",
          code,
        ],
        [
          "info",
          "saju_retention_purge",
          {
            ...reportCounts,
            ...chatCounts,
            order_consult_requests_deleted: 0,
          },
        ],
      ]);
      assertNoPersonal(failed.logged);
      assert.equal(
        JSON.stringify(failed.logged).includes("guest@example.com"),
        false,
      );
    }
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
});

test("사주 파기 크론은 매일 한국 새벽 4시에 실행된다", () => {
  const config = JSON.parse(read("vercel.json"));
  assert.deepEqual(
    config.crons.filter(({ path }) => path === "/api/cron/saju-retention"),
    [{ path: "/api/cron/saju-retention", schedule: "0 19 * * *" }],
  );
  const route = read("app/api/cron/saju-retention/route.ts").replace(
    /\r\n/g,
    "\n",
  );
  assert.equal(route.includes("free_attempts_deleted"), true);
  assert.equal(
    /export const (dynamic|revalidate|runtime|maxDuration)/.test(route),
    false,
  );
  for (const word of ["customer_name", "customer_phone", "birth"]) {
    assert.equal(route.includes(word), false, word);
  }
});

const viewCalls = [];
let viewOrder = null;

function viewAdmin() {
  return {
    from(table) {
      const query = { table, columns: "" };
      const api = {
        select(columns) {
          query.columns = columns;
          return api;
        },
        eq() {
          return api;
        },
        maybeSingle() {
          viewCalls.push({ table: query.table, columns: query.columns });
          if (table === "saju_orders") {
            return Promise.resolve({
              data: structuredClone(viewOrder),
              error: null,
            });
          }
          return Promise.resolve({
            data: { content: { title: "유출", summary: "1990-05-13 홍길동" } },
            error: null,
          });
        },
      };
      return api;
    },
  };
}

const viewApi = loadTree("../lib/ai-saju/report-view.ts", {
  "server-only": {},
  "next/headers": {
    async cookies() {
      return { get() {}, set() {} };
    },
  },
  "@/lib/supabase/admin": { createAdminClient: viewAdmin },
  "@/lib/supabase/server": {
    async createClient() {
      return {
        auth: {
          async getUser() {
            return { data: { user: { id: userId } }, error: null };
          },
        },
      };
    },
  },
});

function paidOrder(overrides) {
  return {
    id: orderId,
    order_no: "A-20261203-0001",
    product_name: "연애·결혼 사주",
    target_year: 2027,
    customer_name: "홍길동",
    gender: "male",
    birth_input: {
      calendar: "solar",
      year: 1990,
      month: 5,
      day: 13,
      hour: null,
      minute: null,
    },
    chart: { year: { stem: "甲", branch: "子" } },
    personal_purged_at: null,
    payment_method: "portone_test",
    payment_status: "paid",
    paid_at: "2026-12-03T01:00:00.000Z",
    expires_at: "2027-12-03T01:00:00.000Z",
    report_status: "ready",
    product_id: "20000000-0000-4000-8000-000000000001",
    user_id: userId,
    ...overrides,
  };
}

test("파기된 주문 보기는 본문을 읽지 않고 만료로 끝난다", async () => {
  const previous = process.env.SAJU_ACCESS_SECRET;
  process.env.SAJU_ACCESS_SECRET = "saju-access-test-secret-32chars!!";
  try {
    for (const overrides of [
      { personal_purged_at: "2026-12-04T19:00:00.000Z" },
      {
        personal_purged_at: null,
        birth_input: null,
        chart: null,
        gender: null,
      },
    ]) {
      viewCalls.length = 0;
      viewOrder = paidOrder(overrides);
      const { result, logged } = await capture(() =>
        viewApi.getSajuReportView(orderId),
      );
      assert.deepEqual(result, { ok: false, error: "expired" });
      assert.equal(
        viewCalls.some((call) => call.table === "saju_reports"),
        false,
      );
      assert.equal(
        viewCalls.some((call) => call.table === "saju_products"),
        false,
      );
      assert.match(
        viewCalls.find((call) => call.table === "saju_orders").columns,
        /personal_purged_at/,
      );
      assertNoPersonal(logged);
    }
  } finally {
    if (previous === undefined) delete process.env.SAJU_ACCESS_SECRET;
    else process.env.SAJU_ACCESS_SECRET = previous;
  }
});

const generateCalls = [];
let generateOrder = null;

function generateAdmin() {
  return {
    from(table) {
      const query = { table, columns: "" };
      const api = {
        select(columns) {
          query.columns = columns;
          generateCalls.push({ table, columns });
          return api;
        },
        eq() {
          return api;
        },
        maybeSingle() {
          if (table !== "saju_orders") {
            throw new Error(`unexpected table ${table}`);
          }
          return Promise.resolve({
            data: structuredClone(generateOrder),
            error: null,
          });
        },
        update() {
          throw new Error("purged order must not be updated");
        },
      };
      return api;
    },
  };
}

const { generateSajuReport } = loadTree("../lib/ai-saju/report/generate.ts", {
  "@/lib/supabase/admin": { createAdminClient: generateAdmin },
  "@/lib/ai": {
    generateJson() {
      throw new Error("purged order must not call AI");
    },
  },
  "@/lib/ai-saju/usage-log": {
    recordAiUsage() {
      throw new Error("purged order must not record usage");
    },
    isMonthlyLimitReached() {
      return false;
    },
  },
});

const { buildReportRequest } = loadTree(
  "../lib/ai-saju/report/build-request.ts",
);

test("파기된 주문은 AI를 부르지 않고 purged로 끝난다", async () => {
  const rows = [
    {
      personal_purged_at: "2026-12-04T19:00:00.000Z",
      customer_name: "홍길동",
      customer_phone: "010-9999-0000",
    },
    {
      personal_purged_at: null,
      gender: null,
      birth_input: null,
      chart: null,
      customer_name: "홍길동",
      customer_phone: "010-9999-0000",
    },
  ];
  for (const extra of rows) {
    generateCalls.length = 0;
    generateOrder = {
      id: orderId,
      product_id: "20000000-0000-4000-8000-000000000001",
      payment_status: "paid",
      report_status: "failed",
      chart: { solar: { year: 1990 } },
      gender: "male",
      birth_input: { year: 1990, month: 5, day: 13 },
      target_year: 2027,
      updated_at: "2026-12-03T00:00:00.000Z",
      ...extra,
    };
    const { result, logged } = await capture(() => generateSajuReport(orderId));
    assert.deepEqual(result, { ok: false, error: "purged" });
    assert.deepEqual(
      generateCalls.map((call) => call.table),
      ["saju_orders"],
    );
    assert.equal(generateCalls[0].columns.includes("customer_name"), false);
    assert.equal(generateCalls[0].columns.includes("customer_phone"), false);
    assert.match(generateCalls[0].columns, /personal_purged_at/);
    assert.match(generateCalls[0].columns, /birth_input/);
    assertNoPersonal(logged);
  }

  assert.deepEqual(
    buildReportRequest({
      productSlug: "newyear",
      characterKey: "mago",
      toc: ["가", "나", "다", "라", "마"],
      chart: null,
      gender: null,
      targetYear: 2027,
      birthYear: 1990,
    }),
    { ok: false, error: "purged" },
  );
});

test("다시 만들기와 관리자 상세는 파기 문구를 보여 준다", async () => {
  const { retrySajuReport } = loadTree("../lib/ai-saju/report-actions.ts", {
    "@/lib/supabase/admin": {
      createAdminClient() {
        return viewAdmin();
      },
    },
    "@/lib/supabase/server": {
      async createClient() {
        return {
          auth: {
            async getUser() {
              return { data: { user: { id: userId } }, error: null };
            },
          },
        };
      },
    },
    "./access": {
      async hasSajuAccess() {
        return true;
      },
      async grantSajuAccess() {},
    },
    "./order-actions": {
      async confirmSajuPayment() {
        throw new Error("unused");
      },
    },
    "./report": {
      async generateSajuReport() {
        assert.fail("파기된 사용자 주문의 재생성은 호출하면 안 된다");
      },
    },
  });
  viewOrder = paidOrder({ personal_purged_at: "2026-12-04T19:00:00.000Z" });
  const guest = await capture(() => retrySajuReport(orderId));
  assert.deepEqual(guest.result, { ok: false, message: retentionMessage });
  assert.deepEqual(guest.logged, [
    ["error", "saju_report_action", { orderId, code: "purged" }],
  ]);

  const admin = loadTree("../lib/admin/saju-order-actions.ts", {
    "next/cache": { revalidatePath() {} },
    "@/lib/ai-saju/report": {
      async generateSajuReport() {
        return { ok: false, error: "purged" };
      },
    },
    "@/lib/supabase/admin": { createAdminClient() {} },
    "@/lib/supabase/server": {
      async createClient() {
        throw new Error("unused");
      },
    },
    "./auth": {
      async requireAdmin() {
        return true;
      },
    },
  });
  assert.deepEqual(await admin.retrySajuReport(orderId), {
    success: false,
    message: retentionMessage,
  });

  const page = read("app/admin/(panel)/saju-orders/[id]/page.tsx").replace(
    /\r\n/g,
    "\n",
  );
  assert.equal(page.includes("개인정보 파기됨"), true);
  assert.equal(page.includes("formatTime(row.personal_purged_at)"), true);
  assert.equal(page.includes("row.personal_purged_at != null"), true);
  assert.equal(page.includes("row.birth_input == null"), true);
  assert.equal(page.includes("row.chart == null"), true);
  const orders = read("lib/admin/saju-orders.ts").replace(/\r\n/g, "\n");
  const summary = orders.match(/const summaryColumns =\s*"([^"]+)"/);
  assert.ok(summary);
  assert.equal(summary[1].includes("personal_purged_at"), true);
  const detail = orders.match(/const detailColumns =\s*"([^"]+)"/);
  assert.ok(detail);
  assert.equal(detail[1].includes("personal_purged_at"), true);
  const lookup = read("lib/ai-saju/lookup-actions.ts").replace(/\r\n/g, "\n");
  assert.equal(lookup.includes("birth_input"), false);
  assert.equal(lookup.includes("personal_purged_at"), false);
});
