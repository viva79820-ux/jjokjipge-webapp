import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");

const requestKey = "30000000-0000-4000-8000-000000000001";
const userId = "10000000-0000-4000-8000-000000000002";
const browserUserId = "10000000-0000-4000-8000-000000000099";
const productId = "20000000-0000-4000-8000-000000000001";
const orderId = "40000000-0000-4000-8000-000000000001";
const orderNo = "A-20261203-0001";
const kcpOrderNo = `r${orderId.replaceAll("-", "")}`;
const kcpTno = "KCP00000000001";
const actionAsyncStorage = new AsyncLocalStorage();
const depositDueAt = "2026-12-04T04:00:00.000Z";
const bankAccount = {
  status: "confirmed",
  bankName: "모형은행",
  accountNumber: "0000-0000-0000",
  holder: "모형예금주",
};
const phone = "010-1234-5678";
const productName = "연애·결혼 사주";
const productMessage = "상품을 다시 골라 주세요.";
const amountMessage = "결제 금액이 주문과 달라요. 고객센터로 문의해 주세요.";
const slowMessage = "결제 확인이 늦어지고 있어요. 잠시 뒤 다시 시도해 주세요.";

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

const { sajuPaymentId } = load("../lib/payments/portone.ts", {
  "server-only": {},
});
const { expiresAtFrom, PAYMENT_METHOD_DEFAULT, targetYearFor } = load(
  "../lib/ai-saju/order-data.ts",
  { "server-only": {} },
);
const { SAJU_CONSENT_VERSION, parseSajuOrderForm } = load(
  "../lib/ai-saju/order-rules.ts",
);

let db = null;
let session = {
  data: { user: null },
  error: { name: "AuthSessionMissingError" },
};
let verifyImpl = async () => {
  throw new Error("verify should not run");
};
let account = bankAccount;

function createAdminClient() {
  if (!db) throw new Error("db was not set");
  return db;
}

async function createClient() {
  const current = session;
  return {
    auth: {
      async getUser() {
        return current;
      },
    },
  };
}

const { createSajuOrder, confirmSajuPayment, confirmSajuKcpPayment } = load(
  "../lib/ai-saju/order-actions.ts",
  {
    "server-only": {},
    "next/dist/server/app-render/action-async-storage.external": {
      actionAsyncStorage,
    },
    "@/lib/supabase/admin": { createAdminClient },
    "@/lib/supabase/server": { createClient },
    "@/lib/payments/bank-account": {
      readBankTransferAccount: () => account,
    },
    "@/lib/payments/portone": {
      sajuPaymentId,
      verifyPortonePaid: (...args) => verifyImpl(...args),
    },
  },
);

function fields(overrides = {}) {
  return {
    productSlug: "love-marriage",
    name: " 홍길동 ",
    phone: "01012345678",
    gender: "female",
    calendar: "solar",
    year: "1992",
    month: "8",
    day: "15",
    leapMonth: "on",
    timeUnknown: "false",
    hour: "14",
    minute: "30",
    consent: "on",
    ...overrides,
  };
}

function toForm(values, extra = {}) {
  const form = new FormData();
  for (const [key, value] of Object.entries({ ...values, ...extra })) {
    form.set(key, String(value));
  }
  return form;
}

function orderForm(overrides = {}, extra = {}) {
  return toForm(fields(overrides), {
    requestKey,
    expectedAmount: 39800,
    ...extra,
  });
}

function filterValue(call, column) {
  return call.filters.find((filter) => filter[0] === column)?.[1];
}

function fakeDb(
  handler,
  findByRequestKey = () => ({ data: null, error: null }),
) {
  const calls = [];
  function chain(call) {
    let finished = null;
    const builder = {
      eq(column, value) {
        call.filters.push([column, value]);
        return builder;
      },
      select(columns) {
        call.columns = columns;
        return builder;
      },
      maybeSingle() {
        return settle("maybeSingle");
      },
      single() {
        return settle("single");
      },
      then(onFulfilled, onRejected) {
        return settle("await").then(onFulfilled, onRejected);
      },
    };
    function settle(mode) {
      if (!finished) {
        const snapshot = {
          table: call.table,
          op: call.op,
          columns: call.columns,
          filters: call.filters.map((filter) => [...filter]),
          payload: call.payload === null ? null : structuredClone(call.payload),
          mode,
        };
        calls.push(snapshot);
        const selectByRequestKey =
          snapshot.table === "saju_orders" &&
          snapshot.op === "select" &&
          filterValue(snapshot, "request_key") !== undefined;
        finished = Promise.resolve(
          selectByRequestKey ? findByRequestKey(snapshot) : handler(snapshot),
        );
      }
      return finished;
    }
    return builder;
  }
  const fake = {
    calls,
    from(table) {
      return {
        select(columns) {
          return chain({
            table,
            op: "select",
            columns,
            filters: [],
            payload: null,
          });
        },
        insert(payload) {
          return chain({
            table,
            op: "insert",
            columns: null,
            filters: [],
            payload,
          });
        },
        update(payload) {
          return chain({
            table,
            op: "update",
            columns: null,
            filters: [],
            payload,
          });
        },
      };
    },
  };
  db = fake;
  return fake;
}

function visibleProduct(call, products) {
  const slug = filterValue(call, "slug");
  const visible = filterValue(call, "is_visible");
  const character = filterValue(call, "character_key");
  const product = products.find((item) => {
    if (item.slug !== slug) return false;
    if (character !== undefined && item.character_key !== character)
      return false;
    if (visible === true) return item.is_visible === true;
    if (visible === false) return item.is_visible === false;
    return true;
  });
  if (!product) return { data: null, error: null };
  return {
    data: {
      id: product.id,
      slug: product.slug,
      name: product.name,
      price: product.price,
    },
    error: null,
  };
}

function productRow(overrides = {}) {
  return {
    id: productId,
    slug: "love-marriage",
    name: productName,
    character_key: "seonnyeo",
    price: 39800,
    is_visible: true,
    ...overrides,
  };
}

function savedRow(overrides = {}) {
  return {
    id: orderId,
    order_no: orderNo,
    amount: 39800,
    product_name: productName,
    request_key: requestKey,
    payment_method: "bank_transfer",
    payment_status: "pending",
    depositor_name: "홍길동",
    deposit_due_at: depositDueAt,
    ...overrides,
  };
}

function useSession(id) {
  session = id
    ? { data: { user: { id } }, error: null }
    : { data: { user: null }, error: { name: "AuthSessionMissingError" } };
}

async function withConsole(run) {
  const logs = [];
  const methods = ["debug", "error", "info", "log", "warn"];
  const saved = new Map();
  for (const method of methods) {
    saved.set(method, console[method]);
    console[method] = (...args) => {
      logs.push([method, ...args]);
    };
  }
  try {
    await run();
  } finally {
    for (const [method, original] of saved) console[method] = original;
  }
  return logs;
}

test("9월 30일 23시 59분에는 신년과 연애 상품 모두 올해다", () => {
  const now = new Date("2026-09-30T23:59:00+09:00");
  assert.equal(targetYearFor("newyear", now), 2026);
  assert.equal(targetYearFor("love-marriage", now), 2026);
  assert.match(
    readFileSync(
      new URL("../lib/ai-saju/order-data.ts", import.meta.url),
      "utf8",
    ).replace(/\r\n/g, "\n"),
    /^import "server-only";/,
  );
});

test("10월 1일 0시부터 신년 상품은 다음 해다", () => {
  const now = new Date("2026-10-01T00:00:00+09:00");
  assert.equal(targetYearFor("newyear", now), 2027);
  assert.equal(targetYearFor("love-marriage", now), 2026);
});

test("12월 31일 신년 상품은 다음 해다", () => {
  const now = new Date("2026-12-31T12:00:00+09:00");
  assert.equal(targetYearFor("newyear", now), 2027);
  assert.equal(targetYearFor("love-marriage", now), 2026);
});

for (const [seoulTime, expectedCurrentYear] of [
  ["2026-12-31T23:59:59+09:00", 2026],
  ["2027-01-01T00:00:00+09:00", 2027],
]) {
  test(`한국 시간 ${seoulTime}에 상품별 풀이 연도를 저장한다`, async (t) => {
    const now = new Date(seoulTime);
    t.mock.timers.enable({ apis: ["Date"], now });
    useSession(null);

    for (const [slug, character_key, name, expectedYear] of [
      ["newyear", "mago", "신년 종합운", 2027],
      ["traditional-saju", "dosa", "정통 종합사주", expectedCurrentYear],
      ["love-marriage", "seonnyeo", productName, expectedCurrentYear],
    ]) {
      await t.test(name, async () => {
        assert.equal(targetYearFor(slug, now), expectedYear);
        const fake = fakeDb((call) => {
          if (call.table === "saju_products") {
            return visibleProduct(call, [
              productRow({ slug, character_key, name }),
            ]);
          }
          if (call.table === "saju_orders" && call.op === "insert") {
            return { data: savedRow(call.payload), error: null };
          }
          throw new Error(`unexpected ${call.table} ${call.op}`);
        });

        const result = await createSajuOrder(
          null,
          orderForm({ productSlug: slug }),
        );
        assert.equal(result.ok, true);
        const [insert] = fake.calls.filter(
          (call) => call.table === "saju_orders" && call.op === "insert",
        );
        assert.equal(insert?.payload.target_year, expectedYear);
      });
    }
  });
}

test("만료 시각은 1년 뒤이고 윤년 2월 29일은 2월 28일이 된다", () => {
  assert.equal(
    expiresAtFrom("2028-02-29T00:00:00.000Z"),
    "2029-02-28T00:00:00.000Z",
  );
  assert.equal(
    expiresAtFrom("2028-02-29T15:04:05.006Z"),
    "2029-02-28T15:04:05.006Z",
  );
  assert.equal(
    expiresAtFrom("2026-12-03T01:02:03.000Z"),
    "2027-12-03T01:02:03.000Z",
  );
});

test("요청 키가 없거나 잘못되면 주문을 만들지 않는다", async () => {
  const calls = fakeDb(() => {
    throw new Error("db should not run");
  });
  const missing = await createSajuOrder(null, toForm(fields()));
  const invalid = await createSajuOrder(
    null,
    toForm(fields(), { requestKey: "not-a-uuid" }),
  );
  assert.equal(missing.ok, false);
  assert.equal(invalid.ok, false);
  assert.equal("errors" in missing, false);
  assert.equal("errors" in invalid, false);
  assert.equal(calls.calls.length, 0);
});

test("입력 검사 실패는 errors를 그대로 돌려준다", async () => {
  const values = fields({ phone: "010", consent: "" });
  const parsed = parseSajuOrderForm(values);
  const calls = fakeDb(() => {
    throw new Error("db should not run");
  });
  const result = await createSajuOrder(null, orderForm(values));
  assert.equal(parsed.ok, false);
  assert.equal(result.ok, false);
  assert.deepEqual(result.errors, parsed.errors);
  assert.equal(result.errors.phone, "휴대폰 번호 11자리를 입력해 주세요.");
  assert.equal(result.errors.consent, "개인정보 수집·이용에 동의해 주세요.");
  assert.equal(calls.calls.length, 0);
});

test("잘못된 입금자명으로 새 주문을 만들 수 없다", async () => {
  const fake = fakeDb(() => {
    throw new Error("invalid depositor must not write an order");
  });
  const duplicates = orderForm({ depositorName: "입금자" });
  duplicates.append("depositorName", "다른 이름");
  for (const form of [
    orderForm({ depositorName: " " }),
    orderForm({ depositorName: "\u200b\u3164" }),
    orderForm({ depositorName: "가".repeat(21) }),
    duplicates,
  ]) {
    const result = await createSajuOrder(null, form);
    assert.equal(result.ok, false);
    assert.match(result.errors.depositorName, /입금자명/);
  }
  assert.equal(
    fake.calls.some((call) => call.op === "insert"),
    false,
  );
});

test("계좌 준비 전에는 새 무통장 주문을 받지 않는다", async (t) => {
  t.after(() => {
    account = bankAccount;
  });
  account = { status: "preparing", notice: "모형 계좌 준비 중" };
  const fake = fakeDb((call) => visibleProduct(call, [productRow()]));
  const result = await createSajuOrder(null, orderForm());
  assert.equal(result.ok, false);
  assert.match(result.message, /입금 계좌가 준비 중/);
  assert.equal(
    fake.calls.some((call) => call.op === "insert"),
    false,
  );
});

test("확인 금액은 유효한 원 단위 정수 하나만 받는다", async () => {
  const fake = fakeDb(() => {
    throw new Error("db should not run");
  });
  const missing = orderForm();
  missing.delete("expectedAmount");
  const duplicate = orderForm();
  duplicate.append("expectedAmount", "39800");
  const file = orderForm();
  file.set("expectedAmount", new Blob(["39800"]));

  for (const form of [
    missing,
    duplicate,
    file,
    ...["", "0", "-1", "10000.5", "1e4", "39800\n", "10,000", "10000001"].map(
      (expectedAmount) => orderForm({}, { expectedAmount }),
    ),
  ]) {
    const result = await createSajuOrder(null, form);
    assert.equal(result.ok, false);
    assert.equal("code" in result, false);
  }
  assert.deepEqual(fake.calls, []);
});

test("판매가가 바뀌면 주문을 쓰기 전에 현재 금액을 돌려준다", async () => {
  useSession(null);
  const fake = fakeDb((call) => {
    if (call.op === "insert")
      return { data: savedRow(call.payload), error: null };
    return visibleProduct(call, [productRow({ price: 12000 })]);
  });
  const result = await createSajuOrder(
    null,
    orderForm({}, { expectedAmount: 10000 }),
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, "price_changed");
  assert.equal(result.currentAmount, 12000);
  assert.equal("paymentId" in result, false);
  assert.deepEqual(
    fake.calls.map(({ table, op }) => [table, op]),
    [
      ["saju_orders", "select"],
      ["saju_products", "select"],
    ],
  );
  const confirmed = await createSajuOrder(
    null,
    orderForm({}, { expectedAmount: 12000 }),
  );
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.amount, 12000);
  const [insert] = fake.calls.filter((call) => call.op === "insert");
  assert.equal(insert.payload.request_key, requestKey);
  assert.equal(insert.payload.amount, 12000);
});

test("숨긴 상품과 없는 상품은 다시 고르라고 한다", async () => {
  const hidden = fakeDb((call) => {
    if (call.table === "saju_products") {
      return visibleProduct(call, [
        productRow({
          slug: "traditional-saju",
          character_key: "dosa",
          is_visible: false,
        }),
      ]);
    }
    throw new Error("insert should not run");
  });
  const hiddenResult = await createSajuOrder(
    null,
    orderForm({ productSlug: "traditional-saju" }),
  );
  assert.deepEqual(hiddenResult, { ok: false, message: productMessage });
  assert.equal(
    hidden.calls.some((call) => call.op === "insert"),
    false,
  );

  const missing = fakeDb((call) => {
    if (call.table === "saju_products") return visibleProduct(call, []);
    throw new Error("insert should not run");
  });
  const missingResult = await createSajuOrder(null, orderForm());
  assert.deepEqual(missingResult, { ok: false, message: productMessage });
  assert.equal(
    missing.calls.some((call) => call.op === "insert"),
    false,
  );
});

test("상품과 담당 캐릭터가 맞지 않으면 주문을 만들지 않는다", async () => {
  for (const [slug, character_key] of [
    ["traditional-saju", "mago"],
    ["newyear", "dosa"],
    ["love-marriage", "todak"],
  ]) {
    const fake = fakeDb((call) => {
      if (call.table === "saju_products") {
        return visibleProduct(call, [productRow({ slug, character_key })]);
      }
      throw new Error("insert should not run");
    });
    assert.deepEqual(
      await createSajuOrder(null, orderForm({ productSlug: slug })),
      { ok: false, message: productMessage },
      slug,
    );
    assert.deepEqual(
      fake.calls.map((call) => call.op),
      ["select", "select"],
      slug,
    );
  }
});

test("결과지 상품으로 등록하지 않은 주소는 상품을 읽지 않는다", async () => {
  const fake = fakeDb(() => {
    throw new Error("db should not run");
  });
  assert.deepEqual(
    await createSajuOrder(null, orderForm({ productSlug: "chat-pass" })),
    { ok: false, message: productMessage },
  );
  assert.equal(fake.calls.length, 0);
});

test("정통 종합사주와 신년 상품은 저장된 금액과 입금 정보를 돌려준다", async () => {
  useSession(null);
  for (const [slug, character_key, name, price] of [
    ["traditional-saju", "dosa", "정통 종합사주", 12345],
    ["newyear", "mago", "신년 종합운", 23456],
  ]) {
    const fake = fakeDb((call) => {
      if (call.table === "saju_products") {
        return visibleProduct(call, [
          productRow({ slug, character_key, name, price }),
        ]);
      }
      if (call.op === "insert")
        return { data: savedRow(call.payload), error: null };
      throw new Error(`unexpected ${call.op}`);
    });
    const result = await createSajuOrder(
      null,
      orderForm(
        { productSlug: slug },
        { expectedAmount: price, amount: "1", product_id: "ignored" },
      ),
    );
    const [, product, insert] = fake.calls;
    assert.deepEqual(product.filters, [
      ["slug", slug],
      ["is_visible", true],
      ["character_key", character_key],
    ]);
    assert.equal(insert.payload.product_id, productId);
    assert.equal(insert.payload.product_name, name);
    assert.equal(insert.payload.amount, price);
    assert.equal(insert.payload.target_year, targetYearFor(slug));
    assert.equal(insert.payload.user_id, null);
    assert.equal(insert.payload.payment_method, "bank_transfer");
    assert.deepEqual(result, {
      ok: true,
      orderId,
      orderNo,
      paymentMethod: "bank_transfer",
      paymentStatus: "pending",
      depositorName: "홍길동",
      depositDueAt: insert.payload.deposit_due_at,
      account: bankAccount,
      amount: price,
      orderName: name,
    });
  }
});

test("주문은 데이터베이스 가격과 로그인한 사용자로 저장한다", async () => {
  useSession(userId);
  const parsed = parseSajuOrderForm(fields());
  assert.equal(parsed.ok, true);
  const fake = fakeDb((call) => {
    if (call.table === "saju_products") {
      return visibleProduct(call, [productRow()]);
    }
    if (call.op === "insert")
      return { data: savedRow(call.payload), error: null };
    throw new Error(`unexpected ${call.op}`);
  });
  const result = await createSajuOrder(
    null,
    orderForm(
      { depositorName: " 모형 입금자 " },
      {
        amount: "1",
        user_id: browserUserId,
        deposit_due_at: "2026-01-01T00:00:00.000Z",
        payment_method: "portone_test",
      },
    ),
  );
  const insert = fake.calls.find((call) => call.op === "insert");
  const {
    consent_at: consentAt,
    created_at: createdAt,
    deposit_due_at: dueAt,
    ...payload
  } = insert.payload;
  assert.equal(typeof consentAt, "string");
  assert.ok(Math.abs(Date.parse(consentAt) - Date.now()) < 10_000);
  assert.equal(createdAt, consentAt);
  assert.equal(Date.parse(dueAt) - Date.parse(createdAt), 24 * 60 * 60 * 1000);
  assert.deepEqual(payload, {
    request_key: requestKey,
    product_id: productId,
    product_name: productName,
    amount: 39800,
    target_year: targetYearFor("love-marriage"),
    user_id: userId,
    customer_name: parsed.value.customerName,
    customer_phone: phone,
    gender: "female",
    birth_input: parsed.value.birthInput,
    chart: parsed.value.chart,
    chart_version: parsed.value.chart.version,
    payment_method: "bank_transfer",
    depositor_name: "모형 입금자",
    consent_version: SAJU_CONSENT_VERSION,
  });
  assert.equal(PAYMENT_METHOD_DEFAULT, "bank_transfer");
  assert.equal(payload.user_id === browserUserId, false);
  assert.deepEqual(
    fake.calls.find((call) => call.table === "saju_products").filters,
    [
      ["slug", "love-marriage"],
      ["is_visible", true],
      ["character_key", "seonnyeo"],
    ],
  );
  assert.deepEqual(result, {
    ok: true,
    orderId,
    orderNo,
    paymentMethod: "bank_transfer",
    paymentStatus: "pending",
    depositorName: "모형 입금자",
    depositDueAt: dueAt,
    account: bankAccount,
    amount: 39800,
    orderName: productName,
  });
});

test("동시에 같은 요청 키를 쓰면 먼저 저장된 주문을 돌려준다", async () => {
  useSession(userId);
  const existing = savedRow({ payment_status: "paid" });
  let saved = null;
  const fake = fakeDb(
    (call) => {
      if (call.table === "saju_products") {
        return visibleProduct(call, [productRow()]);
      }
      if (call.op === "insert") {
        saved = existing;
        return { data: null, error: { code: "23505" } };
      }
      throw new Error(`unexpected ${call.op}`);
    },
    () => ({ data: saved, error: null }),
  );
  const result = await createSajuOrder(null, orderForm());
  assert.equal(fake.calls.filter((call) => call.op === "insert").length, 1);
  const lookups = fake.calls.filter(
    (call) => call.op === "select" && call.table === "saju_orders",
  );
  assert.equal(lookups.length, 2);
  for (const lookup of lookups) {
    assert.deepEqual(lookup.filters, [["request_key", requestKey]]);
  }
  assert.equal(result.ok, true);
  assert.equal(result.paymentStatus, "paid");
  assert.equal(result.depositDueAt, depositDueAt);
});

test("재시도는 상품이나 계좌 설정이 바뀌어도 저장된 주문과 기한을 그대로 읽는다", async (t) => {
  useSession(userId);
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date("2026-12-10T00:00:00Z"),
  });
  t.after(() => {
    account = bankAccount;
  });
  account = { status: "preparing", notice: "모형 계좌 준비 중" };
  const existing = savedRow({ payment_status: "cancelled" });
  const fake = fakeDb(
    () => {
      throw new Error(
        "saved order should be returned before reading the product",
      );
    },
    () => ({ data: existing, error: null }),
  );
  const result = await createSajuOrder(
    null,
    orderForm({ depositorName: "바뀐 이름" }),
  );
  assert.deepEqual(result, {
    ok: true,
    orderId,
    orderNo,
    paymentMethod: "bank_transfer",
    paymentStatus: "cancelled",
    depositorName: "홍길동",
    depositDueAt,
    amount: 39800,
    orderName: productName,
    account,
  });
  assert.equal(fake.calls.length, 1);
});

test("입금 정보가 비어 있는 기존 주문은 빈 값과 저장된 상태를 돌려준다", async () => {
  for (const [paymentStatus, dueAt] of [
    ["pending", null],
    ["cancelled", depositDueAt],
    ["paid", depositDueAt],
  ]) {
    const existing = savedRow({
      payment_status: paymentStatus,
      depositor_name: null,
      deposit_due_at: dueAt,
    });
    fakeDb(
      () => {
        throw new Error("existing bank order must not be changed");
      },
      () => ({ data: existing, error: null }),
    );
    const result = await createSajuOrder(null, orderForm());
    assert.equal(result.ok, true);
    assert.equal(result.paymentMethod, "bank_transfer");
    assert.equal(result.paymentStatus, paymentStatus);
    assert.equal(result.depositorName, null);
    assert.equal(result.depositDueAt, dueAt);
  }
});

test("기존 포트원 테스트 주문은 기존 결제 ID를 돌려준다", async () => {
  const existing = savedRow({
    payment_method: "portone_test",
    depositor_name: null,
    deposit_due_at: null,
  });
  fakeDb(
    () => {
      throw new Error("existing card order must not be changed");
    },
    () => ({ data: existing, error: null }),
  );
  assert.deepEqual(await createSajuOrder(null, orderForm()), {
    ok: true,
    orderId,
    orderNo,
    paymentMethod: "portone_test",
    paymentStatus: "pending",
    paymentId: sajuPaymentId(orderId),
    amount: 39800,
    orderName: productName,
  });
});

test("저장된 주문 금액이 확인 금액과 다르면 결제 정보를 돌려주지 않는다", async () => {
  useSession(null);
  const existing = savedRow({ amount: 10000 });
  for (const duplicate of [false, true]) {
    let saved = duplicate ? null : existing;
    const fake = fakeDb(
      (call) => {
        if (call.table === "saju_products")
          return visibleProduct(call, [productRow({ price: 12000 })]);
        if (duplicate && call.op === "insert") {
          saved = existing;
          return { data: null, error: { code: "23505" } };
        }
        throw new Error("unexpected lookup");
      },
      () => ({ data: saved, error: null }),
    );
    const result = await createSajuOrder(
      null,
      orderForm({}, { expectedAmount: 12000 }),
    );
    assert.equal(result.ok, false);
    assert.match(result.message, /저장된 주문 금액이 달라요/);
    assert.equal("paymentId" in result, false);
    assert.deepEqual(
      fake.calls.map((call) => call.op),
      duplicate ? ["select", "select", "insert", "select"] : ["select"],
    );
  }
});

test("로그에 이름, 전화번호, 생년월일을 남기지 않는다", async () => {
  useSession(userId);
  const logs = await withConsole(async () => {
    let duplicate = null;
    fakeDb((call) => {
      if (call.table === "saju_products") {
        return visibleProduct(call, [productRow()]);
      }
      if (call.op === "insert") return { data: savedRow(), error: null };
      throw new Error(`unexpected ${call.op}`);
    });
    await createSajuOrder(null, orderForm());

    fakeDb(
      (call) => {
        if (call.table === "saju_products") {
          return visibleProduct(call, [productRow()]);
        }
        if (call.op === "insert") {
          duplicate = savedRow();
          return {
            data: null,
            error: {
              code: "23505",
              message: `duplicate key ${phone}`,
              details: "01012345678 홍길동 1992-08-15",
            },
          };
        }
        throw new Error(`unexpected ${call.op}`);
      },
      () => ({ data: duplicate, error: null }),
    );
    await createSajuOrder(null, orderForm());
  });
  const text = JSON.stringify(logs);
  assert.equal(text.includes(phone), false);
  assert.equal(text.includes("01012345678"), false);
  assert.equal(text.includes("홍길동"), false);
  assert.equal(text.includes("1992-08-15"), false);
  assert.equal(
    logs.some(
      (entry) =>
        entry[0] === "error" &&
        entry[1] === "saju-order-insert" &&
        entry[2] === "23505",
    ),
    true,
  );
});

function paymentOrder(overrides = {}) {
  return {
    id: orderId,
    amount: 39800,
    payment_status: "pending",
    payment_method: "portone_test",
    ...overrides,
  };
}

function paymentDb(order, onUpdate) {
  return fakeDb((call) => {
    if (call.op === "select") {
      const id = filterValue(call, "id");
      return { data: id === order.id ? order : null, error: null };
    }
    if (call.op === "update") return onUpdate(call);
    throw new Error(`unexpected ${call.op}`);
  });
}

test("이미 결제된 주문은 다시 확인하지 않는다", async () => {
  let verified = 0;
  verifyImpl = async () => {
    verified += 1;
    throw new Error("verify should not run");
  };
  const fake = paymentDb(paymentOrder({ payment_status: "paid" }), () => {
    throw new Error("update should not run");
  });
  const result = await confirmSajuPayment(orderId);
  assert.deepEqual(result, { ok: true, alreadyPaid: true });
  assert.equal(verified, 0);
  assert.equal(
    fake.calls.some((call) => call.op === "update"),
    false,
  );
  assert.equal(
    fake.calls.find((call) => call.op === "select").columns,
    "id, amount, payment_status, payment_method",
  );
});

test("대기 중인 포트원 결제가 맞으면 조건부 업데이트를 한다", async () => {
  const paidAt = "2026-12-03T04:00:00.000Z";
  let seen = null;
  verifyImpl = async (paymentId, amount) => {
    seen = { paymentId, amount };
    return { ok: true, paidAt };
  };
  const fake = paymentDb(paymentOrder(), () => ({
    data: [{ id: orderId }],
    error: null,
  }));
  const result = await confirmSajuPayment(orderId);
  const update = fake.calls.find((call) => call.op === "update");
  assert.deepEqual(seen, {
    paymentId: sajuPaymentId(orderId),
    amount: 39800,
  });
  assert.deepEqual(update.filters, [
    ["id", orderId],
    ["payment_status", "pending"],
    ["payment_method", "portone_test"],
  ]);
  assert.deepEqual(update.payload, {
    payment_status: "paid",
    paid_at: paidAt,
    expires_at: expiresAtFrom(paidAt),
    payment_id: sajuPaymentId(orderId),
  });
  assert.deepEqual(result, { ok: true, alreadyPaid: false });
});

test("결제 금액이 다르면 손님에게 금액 안내를 한다", async () => {
  verifyImpl = async () => ({ ok: false, reason: "amount_mismatch" });
  const fake = paymentDb(paymentOrder(), () => {
    throw new Error("update should not run");
  });
  const result = await confirmSajuPayment(orderId);
  assert.deepEqual(result, { ok: false, message: amountMessage });
  assert.equal(
    fake.calls.some((call) => call.op === "update"),
    false,
  );
});

test("무통장 주문은 입금 대기와 입금 확인 모두 포트원 확인을 거절한다", async () => {
  let verified = 0;
  verifyImpl = async () => {
    verified += 1;
    return { ok: true, paidAt: "2026-12-03T04:00:00.000Z" };
  };
  for (const payment_status of ["pending", "paid"]) {
    const fake = paymentDb(
      paymentOrder({ payment_method: "bank_transfer", payment_status }),
      () => {
        throw new Error("update should not run");
      },
    );
    const result = await confirmSajuPayment(orderId);
    assert.deepEqual(result, {
      ok: false,
      message: "이 주문은 카드 결제로 확인할 수 없어요.",
    });
    assert.equal(
      fake.calls.some((call) => call.op === "update"),
      false,
    );
  }
  assert.equal(verified, 0);
});

test("결제 설정을 찾지 못하면 잠시 뒤 다시 시도하라고 한다", async () => {
  verifyImpl = async () => ({ ok: false, reason: "config_missing" });
  const fake = paymentDb(paymentOrder(), () => {
    throw new Error("update should not run");
  });
  const result = await confirmSajuPayment(orderId);
  assert.deepEqual(result, { ok: false, message: slowMessage });
  assert.equal(
    fake.calls.some((call) => call.op === "update"),
    false,
  );
});

test("주문 액션은 서버 전용이고 결과지 생성 표시를 남기지 않는다", () => {
  const source = readFileSync(
    new URL("../lib/ai-saju/order-actions.ts", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  assert.match(source, /^"use server";/);
  assert.equal(source.includes("TODO"), false);
});

test("KCP 환경에 맞는 주문은 카드 거래등록 값과 저장한 주문번호를 돌려준다", async () => {
  const previousEnv = process.env.KCP_ENV;
  const previousAccount = account;
  account = { status: "unconfigured" };
  useSession(null);
  try {
    for (const env of ["test", "live"]) {
      process.env.KCP_ENV = env;
      const method = `kcp_${env}`;
      let saved = null;
      const fake = fakeDb(
        (call) => {
          if (call.op === "select" && call.table === "saju_products") {
            return visibleProduct(call, [productRow()]);
          }
          assert.equal(call.op, "insert");
          const row = call.payload;
          assert.match(row.id, /^[0-9a-f-]{36}$/);
          assert.match(row.payment_id, /^r[0-9a-f]{32}$/);
          assert.equal(row.payment_id, `r${row.id.replaceAll("-", "")}`);
          assert.equal(row.payment_method, method);
          assert.equal(row.depositor_name, null);
          assert.equal(row.deposit_due_at, null);
          assert.equal(row.amount, 39800);
          saved = savedRow(row);
          return { data: saved, error: null };
        },
        () => ({ data: saved, error: null }),
      );
      const form = orderForm({}, { depositorName: "!" });
      form.append("depositorName", "또 다른 입금자");
      const result = await createSajuOrder(null, form, method);
      assert.deepEqual(result, {
        ok: true,
        orderId: saved.id,
        orderNo: saved.payment_id,
        paymentId: saved.payment_id,
        amount: 39800,
        productName,
        orderName: productName,
        paymentMethod: method,
        paymentStatus: "pending",
      });
      assert.deepEqual(await createSajuOrder(null, form, method), result);
      assert.equal(fake.calls.filter((call) => call.op === "insert").length, 1);
    }

    const fake = fakeDb(() =>
      assert.fail("환경이 다른 주문은 조회하지 않는다"),
    );
    assert.equal(
      (await createSajuOrder(null, orderForm(), "kcp_test")).ok,
      false,
    );
    delete process.env.KCP_ENV;
    assert.equal(
      (await createSajuOrder(null, orderForm(), "kcp_live")).ok,
      false,
    );
    assert.deepEqual(fake.calls, []);
  } finally {
    account = previousAccount;
    if (previousEnv === undefined) delete process.env.KCP_ENV;
    else process.env.KCP_ENV = previousEnv;
  }
});

function confirmKcp(overrides = {}) {
  return actionAsyncStorage.run({ isAppRoute: true }, () =>
    confirmSajuKcpPayment({
      orderNo: kcpOrderNo,
      amount: 39800,
      tno: kcpTno,
      ...overrides,
    }),
  );
}

function kcpPaymentOrder(overrides = {}) {
  return paymentOrder({
    payment_method: "kcp_test",
    kcp_tno: null,
    ...overrides,
  });
}

test("두 KCP 수단의 대기 주문만 조건부 갱신하고 같은 거래의 재호출은 다시 쓰지 않는다", async (t) => {
  const now = new Date("2026-12-18T04:30:00Z");
  t.mock.timers.enable({ apis: ["Date"], now });
  for (const paymentMethod of ["kcp_test", "kcp_live"]) {
    const order = kcpPaymentOrder({ payment_method: paymentMethod });
    const fake = fakeDb((call) => {
      assert.equal(call.table, "saju_orders");
      assert.equal(filterValue(call, "payment_id"), kcpOrderNo);
      if (call.op === "select") return { data: order, error: null };
      assert.equal(call.op, "update");
      Object.assign(order, call.payload);
      return { data: [{ id: orderId }], error: null };
    });
    assert.deepEqual(await confirmKcp(), { ok: true, orderId });
    assert.deepEqual(await confirmKcp(), { ok: true, orderId });
    assert.deepEqual(
      fake.calls.map(({ op }) => op),
      ["select", "update", "select"],
    );
    const update = fake.calls[1];
    assert.deepEqual(Object.fromEntries(update.filters), {
      id: orderId,
      payment_id: kcpOrderNo,
      payment_method: paymentMethod,
      payment_status: "pending",
      amount: 39800,
    });
    assert.deepEqual(update.payload, {
      payment_status: "paid",
      kcp_tno: kcpTno,
      paid_at: now.toISOString(),
      expires_at: expiresAtFrom(now.toISOString()),
    });
  }
});

test("금액 오류·없는 주문·다른 승인·종료 상태·구형 수단은 KCP로 결제 처리하지 않는다", async () => {
  for (const [row, reason] of [
    [kcpPaymentOrder({ amount: 39000 }), "amount_mismatch"],
    [null, "not_found"],
    [
      kcpPaymentOrder({ payment_status: "paid", kcp_tno: "KCP00000000002" }),
      "already_paid_other",
    ],
    [
      kcpPaymentOrder({ payment_status: "refunded", kcp_tno: kcpTno }),
      "failed",
    ],
    [paymentOrder(), "not_found"],
    [paymentOrder({ payment_method: "bank_transfer" }), "not_found"],
  ]) {
    const fake = fakeDb(() => ({ data: row, error: null }));
    assert.deepEqual(await confirmKcp(), { ok: false, reason });
    assert.deepEqual(
      fake.calls.map(({ op }) => op),
      ["select"],
    );
  }
});

test("조건부 갱신을 놓치면 먼저 기록된 거래번호를 다시 확인한다", async () => {
  for (const [storedTno, result] of [
    [kcpTno, { ok: true, orderId }],
    ["KCP00000000002", { ok: false, reason: "already_paid_other" }],
  ]) {
    const order = kcpPaymentOrder();
    const fake = fakeDb((call) => {
      if (call.op === "select") return { data: order, error: null };
      order.payment_status = "paid";
      order.kcp_tno = storedTno;
      return { data: [], error: null };
    });
    assert.deepEqual(await confirmKcp(), result);
    assert.deepEqual(
      fake.calls.map(({ op }) => op),
      ["select", "update", "select"],
    );
  }
});

test("포트원 확인 경로에서 KCP 주문을 읽어도 포트원 조회나 갱신은 하지 않는다", async () => {
  let verifyCalls = 0;
  verifyImpl = async () => {
    verifyCalls += 1;
    return { ok: false, reason: "not_paid" };
  };
  const fake = paymentDb(kcpPaymentOrder(), () =>
    assert.fail("KCP 주문은 포트원으로 갱신하지 않는다"),
  );
  const result = await confirmSajuPayment(orderId);
  assert.equal(result.ok, false);
  assert.equal(result.code, "kcp");
  assert.equal(verifyCalls, 0);
  assert.deepEqual(
    fake.calls.map(({ op }) => op),
    ["select"],
  );
});

test("브라우저 서버 액션에서는 KCP 승인 저장을 실행하지 않는다", async () => {
  const fake = fakeDb(() => assert.fail("DB에 접근하면 안 된다"));
  const result = await actionAsyncStorage.run({ isAction: true }, () =>
    confirmSajuKcpPayment({ orderNo: kcpOrderNo, amount: 39800, tno: kcpTno }),
  );
  assert.deepEqual(result, { ok: false, reason: "failed" });
  assert.deepEqual(fake.calls, []);
});
