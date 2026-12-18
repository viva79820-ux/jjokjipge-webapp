import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");

const secret = "saju-access-test-secret-32chars!!";
process.env.SAJU_ACCESS_SECRET = secret;
const orderId = "40000000-0000-4000-8000-000000000001";
const lockedMessage =
  "입력이 여러 번 틀려서 10분 동안 조회할 수 없어요. 잠시 뒤 다시 시도해 주세요.";
const retryMessage = "잠시 뒤 다시 시도해 주세요.";
const memberId = "11111111-1111-4111-8111-111111111111";
const otherId = "22222222-2222-4222-8222-222222222222";
const bank = {
  status: "confirmed",
  bankName: "가상 은행",
  accountNumber: "000-000-0000",
  holder: "가상 예금주",
};

function attemptMessage(remaining) {
  return `주문할 때 입력한 이름과 번호를 확인해 주세요. (남은 시도 ${remaining}번)`;
}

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

function uuid(number) {
  return `40000000-0000-4000-8000-${number.toString(16).padStart(12, "0")}`;
}

const memory = {
  orders: [],
  attempts: [],
  calls: [],
  orderError: null,
  orderThrow: null,
  userId: null,
  authError: null,
  accountReads: 0,
};

const jar = {
  value: null,
  options: null,
  sets: 0,
};

function resetMemory() {
  memory.orders = [];
  memory.attempts = [];
  memory.calls = [];
  memory.orderError = null;
  memory.orderThrow = null;
  memory.userId = null;
  memory.authError = null;
  memory.accountReads = 0;
  jar.value = null;
  jar.options = null;
  jar.sets = 0;
}

function matches(row, filters) {
  return filters.every((filter) => {
    const value = row[filter.column];
    if (filter.op === "eq" || filter.op === "is") return value === filter.value;
    if (typeof value !== "string" || typeof filter.value !== "string") {
      return false;
    }
    if (filter.op === "gte") return value >= filter.value;
    if (filter.op === "lt") return value < filter.value;
    return false;
  });
}

function snapshot(query) {
  memory.calls.push({
    op: query.op,
    table: query.table,
    columns: query.columns,
    filters: query.filters.map((filter) => ({ ...filter })),
    payload: query.payload == null ? null : structuredClone(query.payload),
    limit: query.limit,
    order: query.order.map((item) => ({ ...item })),
    or: query.or,
  });
}

function run(query) {
  snapshot(query);
  if (query.table === "saju_lookup_attempts") return runAttempts(query);
  if (query.table === "saju_orders") return runOrders(query);
  return { data: null, count: null, error: { code: "42P01" } };
}

function runAttempts(query) {
  if (query.op === "select") {
    const matched = memory.attempts.filter((row) =>
      matches(row, query.filters),
    );
    return { data: null, count: matched.length, error: null };
  }
  if (query.op === "insert") {
    memory.attempts.push(structuredClone(query.payload));
    return { data: null, error: null };
  }
  if (query.op === "delete") {
    memory.attempts = memory.attempts.filter(
      (row) => !matches(row, query.filters),
    );
    return { data: null, error: null };
  }
  return { data: null, count: null, error: { code: "XX000" } };
}

function runOrders(query) {
  if (memory.orderThrow) throw memory.orderThrow;
  if (memory.orderError) return { data: null, error: memory.orderError };
  const expiry = /expires_at\.gt\.([^,)]+)/.exec(query.or)?.[1];
  assert(expiry);
  assert(
    query.or.includes(
      "and(payment_method.eq.bank_transfer,payment_status.eq.cancelled)",
    ),
  );
  assert(
    query.or.includes(
      "and(payment_method.eq.bank_transfer,payment_status.eq.pending,deposit_due_at.not.is.null)",
    ),
  );
  let rows = memory.orders.filter((row) => {
    if (!matches(row, query.filters)) return false;
    if (row.payment_status === "paid") return row.expires_at > expiry;
    if (row.payment_method !== "bank_transfer") return false;
    return (
      row.payment_status === "cancelled" ||
      (row.payment_status === "pending" && row.deposit_due_at !== null)
    );
  });
  for (const { column, ascending, nullsFirst } of [...query.order].reverse()) {
    rows.sort((left, right) => {
      if (left[column] === right[column]) return 0;
      if (left[column] == null) return nullsFirst ? -1 : 1;
      if (right[column] == null) return nullsFirst ? 1 : -1;
      return (left[column] < right[column] ? -1 : 1) * (ascending ? 1 : -1);
    });
  }
  if (query.limit != null) rows = rows.slice(0, query.limit);
  return { data: rows.map((row) => structuredClone(row)), error: null };
}

function createAdminClient() {
  return {
    from(table) {
      const query = {
        table,
        op: "select",
        filters: [],
        payload: null,
        columns: "",
        limit: null,
        order: [],
        or: "",
      };
      const api = {
        select(columns, options) {
          query.op = "select";
          query.columns = columns;
          query.head = options?.head === true;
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
        is(column, value) {
          query.filters.push({ op: "is", column, value });
          return api;
        },
        or(filters) {
          query.or = filters;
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
        order(column, options) {
          query.order.push({
            column,
            ascending: options?.ascending === true,
            nullsFirst: options?.nullsFirst,
          });
          return api;
        },
        limit(count) {
          query.limit = count;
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

const headersApi = {
  async headers() {
    return new Headers({ "x-forwarded-for": "203.0.113.10" });
  },
  async cookies() {
    return {
      get(name) {
        if (name !== "saju_access" || jar.value == null) return undefined;
        return { name, value: jar.value };
      },
      set(name, value, options) {
        jar.sets += 1;
        jar.value = value;
        jar.options = { name, ...options };
      },
    };
  },
};

const access = load("../lib/ai-saju/access.ts", {
  "server-only": {},
  "next/headers": headersApi,
});
const limit = load("../lib/ai-saju/lookup-limit.ts", {
  "server-only": {},
  "@/lib/supabase/admin": { createAdminClient },
});
const lookup = load("../lib/ai-saju/lookup-actions.ts", {
  "server-only": {},
  "next/headers": headersApi,
  "@/lib/supabase/admin": { createAdminClient },
  "@/lib/supabase/server": {
    async createClient() {
      return {
        auth: {
          async getUser() {
            return {
              data: { user: memory.userId ? { id: memory.userId } : null },
              error: memory.authError,
            };
          },
        },
      };
    },
  },
  "@/lib/payments/bank-account": {
    readBankTransferAccount() {
      memory.accountReads += 1;
      return bank;
    },
  },
});

function orderRow(overrides = {}) {
  return {
    id: orderId,
    order_no: "A-20261203-0001",
    product_name: "연애·결혼 사주",
    paid_at: "2026-12-03T01:00:00.000Z",
    report_status: "ready",
    payment_method: "portone_test",
    payment_status: "paid",
    expires_at: "2027-12-03T01:00:00.000Z",
    customer_name: "홍길동",
    customer_phone: "010-1234-5678",
    birth_input: { year: 1990 },
    chart: { year: "갑자" },
    user_id: null,
    created_at: "2026-12-03T00:00:00.000Z",
    ...overrides,
  };
}

function form(name = "홍길동", phone = "01012345678") {
  const data = new FormData();
  data.set("name", name);
  data.set("phone", phone);
  return data;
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

function withSecret(value) {
  const previous = process.env.SAJU_ACCESS_SECRET;
  if (value === undefined) delete process.env.SAJU_ACCESS_SECRET;
  else process.env.SAJU_ACCESS_SECRET = value;
  return () => {
    if (previous === undefined) delete process.env.SAJU_ACCESS_SECRET;
    else process.env.SAJU_ACCESS_SECRET = previous;
  };
}

function orderCalls() {
  return memory.calls.filter((call) => call.table === "saju_orders");
}

test("서명 왕복과 변조, 만료를 가린다", () => {
  const source = readFileSync(
    new URL("../lib/ai-saju/access.ts", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  assert.match(source, /SAJU_ACCESS_SECRET/);
  assert.match(source, /32자 이상 임의 문자열/);
  assert.match(source, /\.env\.local/);
  assert.match(source, /Vercel Production·Preview/);
  assert.equal(access.SAJU_ACCESS_COOKIE, "saju_access");
  assert.equal(access.SAJU_ACCESS_HOURS, 24);
  const exp = 1_700_000_000_000;
  const token = access.signAccess(
    { ids: [orderId, "not-a-uuid", orderId], exp },
    secret,
  );
  assert.deepEqual(access.verifyAccess(token, secret, exp - 1), {
    ids: [orderId],
  });
  assert.equal(token.split(".").length, 2);
  assert.equal(
    JSON.parse(Buffer.from(token.split(".")[0], "base64url")).ids.length,
    1,
  );
  const tampered = `${token.slice(0, -1)}${token.endsWith("a") ? "b" : "a"}`;
  assert.equal(access.verifyAccess(tampered, secret, exp - 1), null);
  assert.equal(access.verifyAccess(token, secret, exp), null);
  assert.equal(access.verifyAccess(token, `${secret}x`, exp - 1), null);
});

test("비밀값이 없으면 쿠키를 쓰지 않고 열람은 거절한다", async () => {
  resetMemory();
  const restore = withSecret("too-short");
  const originalNow = Date.now;
  try {
    const logged = await captureErrors(async () => {
      await access.grantSajuAccess([orderId]);
      return access.hasSajuAccess(orderId);
    });
    assert.equal(logged.result, false);
    assert.equal(jar.sets, 0);
    assert.equal(jar.value, null);
    assert.deepEqual(logged.logged, [
      ["saju-access", "missing_secret"],
      ["saju-access", "missing_secret"],
    ]);
    assert.equal(JSON.stringify(logged.logged).includes("too-short"), false);
  } finally {
    Date.now = originalNow;
    restore();
  }
});

test("기존 쿠키와 합치고 최근 20개만 남긴다", async () => {
  resetMemory();
  const fixed = 1_700_000_000_000;
  const originalNow = Date.now;
  Date.now = () => fixed;
  const restore = withSecret(secret);
  try {
    const existing = Array.from({ length: 20 }, (_, index) => uuid(index + 1));
    jar.value = access.signAccess(
      { ids: existing, exp: fixed + 60_000 },
      secret,
    );
    await access.grantSajuAccess([uuid(21), "not-a-uuid", uuid(21)]);
    const granted = access.verifyAccess(jar.value, secret, fixed);
    assert.equal(granted.ids.length, 20);
    assert.equal(granted.ids[0], uuid(21));
    assert.equal(granted.ids.includes(uuid(1)), true);
    assert.equal(granted.ids.includes(uuid(20)), false);
    assert.equal(granted.ids.filter((id) => id === uuid(21)).length, 1);
    assert.equal(
      JSON.parse(Buffer.from(jar.value.split(".")[0], "base64url")).exp,
      fixed + 24 * 60 * 60 * 1000,
    );
    assert.equal(jar.options.httpOnly, true);
    assert.equal(jar.options.sameSite, "lax");
    assert.equal(jar.options.path, "/");
    assert.equal(jar.options.maxAge, 24 * 60 * 60);
    assert.equal(jar.options.secure, process.env.NODE_ENV === "production");
    assert.equal(await access.hasSajuAccess(uuid(21)), true);
    assert.equal(await access.hasSajuAccess(uuid(20)), false);
    assert.equal(await access.hasSajuAccess("not-a-uuid"), false);
  } finally {
    Date.now = originalNow;
    restore();
  }
});

test("잠긴 기기에는 잠금 문구를 돌려주고 주문을 조회하지 않는다", async () => {
  resetMemory();
  const hash = limit.hashClientKey("203.0.113.10");
  const createdAt = new Date().toISOString();
  memory.attempts = Array.from({ length: 5 }, () => ({
    client_key_hash: hash,
    created_at: createdAt,
  }));
  memory.orders = [orderRow()];
  const result = await lookup.lookupSajuOrders(null, form());
  assert.deepEqual(result, { ok: false, message: lockedMessage });
  assert.equal(orderCalls().length, 0);
  assert.equal(memory.attempts.length, 5);
  assert.equal(jar.sets, 0);
});

test("주문이 없거나 형식이 틀리면 남은 횟수를 안내한다", async () => {
  resetMemory();
  const missed = await captureErrors(() =>
    lookup.lookupSajuOrders(null, form("홍길동", "01099990000")),
  );
  assert.deepEqual(missed.result, {
    ok: false,
    message: attemptMessage(4),
  });
  assert.equal(memory.attempts.length, 1);
  assert.deepEqual(Object.keys(memory.attempts[0]).sort(), [
    "client_key_hash",
    "created_at",
  ]);
  assert.equal(JSON.stringify(memory.attempts).includes("01099990000"), false);
  assert.equal(JSON.stringify(missed.logged).includes("홍길동"), false);
  assert.equal(jar.sets, 0);

  const before = memory.attempts.length;
  const invalid = await lookup.lookupSajuOrders(null, form("", "1234"));
  assert.deepEqual(invalid, { ok: false, message: attemptMessage(3) });
  assert.equal(memory.attempts.length, before + 1);
});

test("다섯 번째 실패는 잠금 문구를 돌려준다", async () => {
  resetMemory();
  const hash = limit.hashClientKey("203.0.113.10");
  memory.attempts = Array.from({ length: 4 }, () => ({
    client_key_hash: hash,
    created_at: new Date().toISOString(),
  }));
  const result = await lookup.lookupSajuOrders(null, form("", "1234"));
  assert.deepEqual(result, { ok: false, message: lockedMessage });
  assert.equal(memory.attempts.length, 5);
  assert.equal(orderCalls().length, 0);
  assert.equal(jar.sets, 0);
});

test("조회에 성공하면 실패 기록을 지우고 열람 쿠키를 남긴다", async () => {
  resetMemory();
  const restore = withSecret(secret);
  try {
    const hash = limit.hashClientKey("203.0.113.10");
    memory.attempts = [
      { client_key_hash: hash, created_at: new Date().toISOString() },
    ];
    memory.orders = [
      orderRow({
        id: uuid(2),
        order_no: "A-20261203-0002",
        paid_at: "2026-12-03T02:00:00.000Z",
        product_name: "신년 종합운",
      }),
      orderRow(),
    ];
    const logged = await captureErrors(() =>
      lookup.lookupSajuOrders(null, form(" 홍길동 ", "010-1234-5678")),
    );
    assert.equal(logged.result.ok, true);
    assert.deepEqual(
      logged.result.orders.map((order) => order.id),
      [uuid(2), orderId],
    );
    assert.deepEqual(logged.result.orders[1], {
      id: orderId,
      orderNo: "A-20261203-0001",
      productName: "연애·결혼 사주",
      paymentMethod: "portone_test",
      paymentStatus: "paid",
      paidAt: "2026-12-03T01:00:00.000Z",
      reportStatus: "ready",
      expiresAt: "2027-12-03T01:00:00.000Z",
    });
    // 조회 시각(밀리초)의 숫자를 주문 개인정보로 오인하지 않는다.
    const serializedOrders = JSON.stringify(logged.result.orders);
    assert.doesNotMatch(serializedOrders, /010-1234-5678|01012345678/);
    assert.equal(serializedOrders.includes("1990"), false);
    assert.equal(serializedOrders.includes("갑자"), false);
    assert.equal(JSON.stringify(logged.logged).includes("홍길동"), false);
    assert.equal(JSON.stringify(logged.logged).includes(jar.value), false);
    const orderCall = orderCalls()[0];
    assert.equal(
      orderCall.columns,
      "id, order_no, product_name, payment_method, payment_status, paid_at, report_status, expires_at, deposit_due_at, depositor_name, amount",
    );
    assert.equal(orderCall.columns.includes("customer_"), false);
    assert.equal(orderCall.columns.includes("birth"), false);
    assert.equal(orderCall.columns.includes("chart"), false);
    assert.equal(orderCall.limit, 20);
    assert.deepEqual(orderCall.order, [
      { column: "paid_at", ascending: false, nullsFirst: false },
      { column: "created_at", ascending: false, nullsFirst: undefined },
    ]);
    assert.equal(
      orderCall.filters.some(
        (filter) =>
          filter.column === "customer_phone" &&
          filter.value === "010-1234-5678",
      ),
      true,
    );
    assert.equal(memory.attempts.length, 0);
    assert.equal(jar.sets, 1);
    assert.deepEqual(access.verifyAccess(jar.value, secret).ids, [
      uuid(2),
      orderId,
    ]);
    assert.equal(await access.hasSajuAccess(orderId), true);
  } finally {
    restore();
  }
});

test("DB 오류는 다시 시도 문구만 돌려주고 코드만 남긴다", async () => {
  resetMemory();
  memory.orders = [orderRow()];
  memory.orderError = {
    code: "42501",
    message: "permission denied 홍길동 010-1234-5678",
  };
  const failed = await captureErrors(() =>
    lookup.lookupSajuOrders(null, form()),
  );
  assert.deepEqual(failed.result, { ok: false, message: retryMessage });
  assert.deepEqual(failed.logged, [["saju-lookup", "42501"]]);
  assert.equal(JSON.stringify(failed.logged).includes("홍길동"), false);
  assert.equal(JSON.stringify(failed.logged).includes("010-1234-5678"), false);
  assert.equal(memory.attempts.length, 0);
  assert.equal(jar.sets, 0);

  resetMemory();
  memory.orderThrow = new Error("db down 홍길동 010-1234-5678");
  const thrown = await captureErrors(() =>
    lookup.lookupSajuOrders(null, form()),
  );
  assert.deepEqual(thrown.result, { ok: false, message: retryMessage });
  assert.deepEqual(thrown.logged, [["saju-lookup", "unknown"]]);
  assert.equal(JSON.stringify(thrown.logged).includes("홍길동"), false);
  assert.equal(
    jar.value == null ||
      JSON.stringify(thrown.logged).includes(jar.value) === false,
    true,
  );
});

function bankOrder(index, overrides = {}) {
  return orderRow({
    id: uuid(index),
    order_no: `A-20261209-${String(index).padStart(4, "0")}`,
    customer_name: "가상 손님",
    customer_phone: "010-0000-0001",
    payment_method: "bank_transfer",
    payment_status: "pending",
    report_status: "none",
    paid_at: null,
    expires_at: null,
    deposit_due_at: new Date(Date.now() + 60_000).toISOString(),
    depositor_name: "가상 입금자",
    amount: 1200,
    ...overrides,
  });
}

const paidBank = {
  payment_status: "paid",
  report_status: "ready",
  paid_at: "2026-12-09T10:00:00.000Z",
  expires_at: "2099-12-09T10:00:00.000Z",
};

test("회원 조회와 새로고침은 본인 주문만 표시하고 열람은 본인 세션을 쓴다", async () => {
  resetMemory();
  memory.userId = memberId;
  const waiting = bankOrder(1, { user_id: memberId });
  const late = bankOrder(2, {
    user_id: memberId,
    deposit_due_at: "2000-01-01T00:00:00.000Z",
  });
  const cancelled = bankOrder(3, {
    user_id: memberId,
    payment_status: "cancelled",
  });
  const confirmed = bankOrder(4, { user_id: memberId, ...paidBank });
  const portone = bankOrder(5, {
    user_id: memberId,
    ...paidBank,
    payment_method: "portone_test",
  });
  memory.orders = [
    waiting,
    late,
    cancelled,
    confirmed,
    portone,
    bankOrder(6, { user_id: otherId }),
    bankOrder(7),
    bankOrder(8, {
      user_id: memberId,
      ...paidBank,
      expires_at: "2000-01-01T00:00:00.000Z",
    }),
    bankOrder(9, { user_id: memberId, payment_status: "refunded" }),
    bankOrder(10, { user_id: memberId, deposit_due_at: null }),
  ];
  const result = await lookup.getSajuMemberOrders();
  assert(result.ok);
  assert.deepEqual(
    result.orders.map(({ id, paymentStatus }) => [id, paymentStatus]),
    [
      [confirmed.id, "paid"],
      [portone.id, "paid"],
      [waiting.id, "pending"],
      [late.id, "pending"],
      [cancelled.id, "cancelled"],
    ],
  );
  assert(Date.parse(result.orders[2].deposit.dueAt) > result.checkedAt);
  assert.deepEqual(result.bank, bank);
  assert.equal(result.orders[3].deposit, null);
  assert.deepEqual(orderCalls()[0].filters, [
    { op: "eq", column: "user_id", value: memberId },
  ]);
  const refreshed = await lookup.lookupSajuOrders(null, form("다른 가상 이름"));
  assert(refreshed.ok);
  assert.deepEqual(refreshed.orders, result.orders);
  assert.equal(jar.sets, 0);
});

test("비회원은 이름·번호가 맞는 비회원 주문만 조회하고 결제가 유효한 건만 쿠키를 받는다", async () => {
  resetMemory();
  const waiting = bankOrder(1);
  const cancelled = bankOrder(2, { payment_status: "cancelled" });
  const confirmed = bankOrder(3, paidBank);
  const portone = bankOrder(4, { ...paidBank, payment_method: "portone_test" });
  memory.orders = [
    waiting,
    cancelled,
    confirmed,
    portone,
    bankOrder(5, { user_id: otherId, ...paidBank }),
    bankOrder(6, { ...paidBank, expires_at: "2000-01-01T00:00:00.000Z" }),
    bankOrder(7, { customer_name: "다른 가상 이름" }),
  ];
  const input = form(waiting.customer_name, waiting.customer_phone);
  const result = await lookup.lookupSajuOrders(null, input);
  assert(result.ok);
  assert.deepEqual(
    result.orders.map(({ id }) => id),
    [confirmed.id, portone.id, waiting.id, cancelled.id],
  );
  assert.deepEqual(result.bank, bank);
  assert.deepEqual(result.orders[2].deposit, {
    dueAt: waiting.deposit_due_at,
    depositorName: waiting.depositor_name,
    amount: waiting.amount,
  });
  assert(
    result.orders
      .filter((order) => order.paymentStatus !== "pending")
      .every((order) => !("deposit" in order)),
  );
  assert.deepEqual(access.verifyAccess(jar.value, secret)?.ids, [
    confirmed.id,
    portone.id,
  ]);

  resetMemory();
  memory.orders = [waiting, cancelled];
  assert((await lookup.lookupSajuOrders(null, input)).ok);
  assert.equal(jar.sets, 0);

  resetMemory();
  const late = bankOrder(5, {
    deposit_due_at: new Date(Date.now()).toISOString(),
  });
  memory.orders = [late, cancelled];
  const withoutPayableOrders = await lookup.lookupSajuOrders(null, input);
  assert(withoutPayableOrders.ok);
  assert.equal(withoutPayableOrders.bank, null);
  assert.equal(
    withoutPayableOrders.orders.find(({ id }) => id === late.id).deposit,
    null,
  );
  assert.equal(memory.accountReads, 0);
  assert.equal(jar.sets, 0);
});

test("로그인 확인에 실패하면 비회원 주문을 조회하지 않는다", async () => {
  resetMemory();
  memory.authError = { name: "AuthRetryableFetchError" };
  const { result } = await captureErrors(() =>
    lookup.lookupSajuOrders(null, form()),
  );
  assert.equal(result.ok, false);
  assert.equal(orderCalls().length, 0);
});
