import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const counselorId = "10000000-0000-4000-8000-0000000000aa";
const productId = "20000000-0000-4000-8000-0000000000bb";
const blockedMessage =
  "예약을 확인하지 못했어요. 잠시 후 예약하기를 한 번 더 눌러 주세요.";
const limitMessage =
  "결제 대기 중인 예약이 2건 있어요. 결제하거나 기존 예약을 정리한 뒤 다시 예약해 주세요. 문의 0507-1498-0232";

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
        if (name === "react") return { cache: (fn) => fn };
        if (name.startsWith("node:")) return require(name);
        if (name.startsWith(".") || name.startsWith("@/"))
          return instantiate(resolveFile(name, parent));
        throw new Error(`Unexpected dependency: ${name}`);
      },
      commonjs.exports,
      commonjs,
    );
    return commonjs.exports;
  }
  return instantiate(resolveFile(specifier, import.meta.url));
}

const guard = loadTree("../lib/reservations/abuse-guard.ts");
const { bookingConfig } = loadTree("../lib/booking-config.ts");
const { bookingDates, calculateSlots } = loadTree("../lib/booking-time.ts");
const expiry = loadTree("../lib/reservations/deposit-expiry.ts");
const duplicateMessage =
  "방금 다른 예약이 들어온 시간이에요. 다른 시간을 골라 주세요.";
const state = { rows: [], inserts: [], cutoff: "", updates: [] };

function overlapsHold(row, insert) {
  return (
    (row.status === "pending_payment" || row.status === "confirmed") &&
    row.counselor_id === insert.counselor_id &&
    typeof row.starts_at === "string" &&
    typeof row.ends_at === "string" &&
    row.starts_at < insert.ends_at &&
    row.ends_at > insert.starts_at
  );
}

function matchesFilters(row, filters) {
  return filters.every((filter) => {
    const value = row[filter.column];
    if (filter.op === "eq") return value === filter.value;
    if (filter.op === "in") return filter.value.includes(value);
    if (typeof value !== "string" || typeof filter.value !== "string")
      return false;
    if (filter.op === "lt") return value < filter.value;
    if (filter.op === "lte") return value <= filter.value;
    if (filter.op === "gt") return value > filter.value;
    if (filter.op === "gte") return value >= filter.value;
    return false;
  });
}

function answer(query) {
  if (query.table === "counselors")
    return { data: { id: counselorId, name: "상담사 A" }, error: null };
  if (query.table === "consult_products")
    return {
      data: {
        id: productId,
        name: "테스트 상담 30분",
        minutes: 30,
        price: 30000,
      },
      error: null,
    };
  if (query.table === "reservations" && query.update) {
    const matched = state.rows.filter((row) =>
      matchesFilters(row, query.filters),
    );
    for (const row of matched) Object.assign(row, query.update);
    state.updates.push({
      patch: structuredClone(query.update),
      count: matched.length,
    });
    return {
      data: matched.map((row) => ({ id: row.id ?? null })),
      error: null,
    };
  }
  if (query.table === "reservations" && query.insert) {
    if (state.rows.some((row) => overlapsHold(row, query.insert)))
      return { data: null, error: { code: "23P01", message: "conflict" } };
    state.inserts.push(structuredClone(query.insert));
    return {
      data: {
        reservation_no: "R-20261127-0001",
        product_name: query.insert.product_name,
        starts_at: query.insert.starts_at,
        ends_at: query.insert.ends_at,
        price: query.insert.price,
      },
      error: null,
    };
  }
  if (query.table === "reservations" && query.columns.includes("starts_at"))
    return { data: [], error: null };
  if (query.table !== "reservations")
    return { data: null, error: { code: "XX000", message: query.table } };
  const status = query.filters.find(
    (filter) => filter.op === "eq" && filter.column === "status",
  );
  const created = query.filters.find(
    (filter) => filter.op === "gte" && filter.column === "created_at",
  );
  if (created) state.cutoff = created.value;
  return {
    data: state.rows
      .filter((row) => {
        if (status && row.status !== status.value) return false;
        if (created && row.created_at < created.value) return false;
        return true;
      })
      .map((row) =>
        Object.fromEntries(
          query.columns.split(",").map((column) => [column, row[column]]),
        ),
      ),
    error: null,
  };
}

function createAdminClient() {
  return {
    from(table) {
      const query = {
        table,
        columns: "",
        filters: [],
        insert: null,
        update: null,
      };
      const api = {
        select(columns = "") {
          query.columns = columns;
          return api;
        },
        insert(payload) {
          query.insert = payload;
          return api;
        },
        update(payload) {
          query.update = payload;
          return api;
        },
        eq(column, value) {
          query.filters.push({ op: "eq", column, value });
          return api;
        },
        in(column, value) {
          query.filters.push({ op: "in", column, value });
          return api;
        },
        lt(column, value) {
          query.filters.push({ op: "lt", column, value });
          return api;
        },
        lte(column, value) {
          query.filters.push({ op: "lte", column, value });
          return api;
        },
        gt(column, value) {
          query.filters.push({ op: "gt", column, value });
          return api;
        },
        gte(column, value) {
          query.filters.push({ op: "gte", column, value });
          return api;
        },
        maybeSingle() {
          return Promise.resolve(answer(query));
        },
        single() {
          return Promise.resolve(answer(query));
        },
        then(resolve, reject) {
          return Promise.resolve(answer(query)).then(resolve, reject);
        },
      };
      return api;
    },
  };
}

const { createReservation } = loadTree("../lib/reservations/actions.ts", {
  "@/lib/email/notify-admin": { scheduleAdminNotice() {} },
  "@/lib/supabase/admin": { createAdminClient },
  "@/lib/supabase/server": {
    async createClient() {
      return {
        auth: {
          async getClaims() {
            return {
              data: null,
              error: { name: "AuthSessionMissingError" },
            };
          },
        },
      };
    },
  },
});

const start = bookingDates(new Date())
  .slice(1)
  .flatMap((date) => calculateSlots(date, 30, []))
  .find((slot) => slot.available)?.startsAt;
assert.ok(start, "예약 테스트에 쓸 빈 시간이 있어야 한다");

function reservation(patch = {}) {
  return {
    status: "pending_payment",
    payment_method: "bank_transfer",
    kcp_hold_until: null,
    created_at: new Date().toISOString(),
    customer_phone: "010-1234-5678",
    customer_email: "guest@example.invalid",
    ...patch,
  };
}

function form(patch = {}) {
  const values = {
    counselorSlug: "counselor-a",
    productId,
    displayedPrice: "30000",
    startsAt: start,
    paymentMethod: "bank_transfer",
    name: "테스트",
    phone: "010-1234-5678",
    email: "guest@example.invalid",
    depositor: "테스트",
    refundConsent: "on",
    privacyConsent: "on",
    [guard.elapsedMsField]: "10000",
    [guard.honeypotField]: "",
    ...patch,
  };
  const data = new FormData();
  for (const [key, value] of Object.entries(values))
    data.set(key, String(value));
  return data;
}

function reset(rows = []) {
  state.rows = rows;
  state.inserts = [];
  state.cutoff = "";
  state.updates = [];
}

function blockingHold(patch = {}) {
  const startsAt = new Date(start).toISOString();
  return reservation({
    counselor_id: counselorId,
    starts_at: startsAt,
    ends_at: new Date(Date.parse(startsAt) + 30 * 60000).toISOString(),
    customer_phone: "010-0000-1111",
    customer_email: "other@example.invalid",
    ...patch,
  });
}

async function reserve(patch) {
  const logged = [];
  const original = console.error;
  console.error = (...args) => logged.push(args);
  try {
    const result = await createReservation({}, form(patch));
    assert.deepEqual(logged, []);
    return result;
  } finally {
    console.error = original;
  }
}

test("한도 숫자와 안내 문구는 예약 설정에서 온다", () => {
  assert.equal(bookingConfig.maxPendingPerContact, 2);
  assert.equal(bookingConfig.minSubmitSeconds, 3);
  assert.equal(bookingConfig.depositHours, 24);
  assert.equal(guard.pendingLimitMessage(), limitMessage);
});

test("휴대폰은 하이픈을 빼고, 이메일은 소문자로 같은 연락처인지 본다", () => {
  assert.equal(
    guard.samePendingContact(
      { customer_phone: "01012345678", customer_email: "a@example.invalid" },
      "010-1234-5678",
      "guest@example.invalid",
    ),
    true,
  );
  assert.equal(
    guard.samePendingContact(
      {
        customer_phone: "010-0000-1111",
        customer_email: "Guest@Example.invalid",
      },
      "010-1234-5678",
      "guest@example.invalid",
    ),
    true,
  );
  assert.equal(
    guard.samePendingContact(
      {
        customer_phone: "010-9999-8888",
        customer_email: "other@example.invalid",
      },
      "010-1234-5678",
      "guest@example.invalid",
    ),
    false,
  );
});

test("제출 경과 시간은 설정값 이상인 안전한 정수여야 한다", () => {
  const minMs = bookingConfig.minSubmitSeconds * 1000;
  for (const value of [
    "",
    "-1",
    "NaN",
    "Infinity",
    "3e3",
    "3000.5",
    "9007199254740992",
    String(minMs - 1),
  ]) {
    assert.equal(
      guard.isSubmitTooFast(form({ [guard.elapsedMsField]: value })),
      true,
      value,
    );
  }
  assert.equal(
    guard.isSubmitTooFast(form({ [guard.elapsedMsField]: minMs })),
    false,
  );
  assert.equal(guard.isSubmitTooFast(new FormData()), true);
});

test("숨은 칸에 입력된 값이 있는지 확인한다", () => {
  const honeypot = new FormData();
  honeypot.set(guard.honeypotField, " https://spam.example ");
  assert.equal(guard.isHoneypotTripped(honeypot), true);
  assert.equal(guard.isHoneypotTripped(new FormData()), false);
});

test("같은 연락처의 입금 대기가 1건이면 예약한다", async () => {
  reset([
    reservation({
      customer_phone: "01012345678",
      customer_email: "other@example.invalid",
    }),
    reservation({ status: "confirmed" }),
  ]);
  const result = await reserve();
  assert.equal(result.success.reservationNo, "R-20261127-0001");
  assert.equal(result.message, undefined);
  assert.equal(state.inserts.length, 1);
  assert.equal(state.inserts[0].customer_phone, "010-1234-5678");
  assert.equal(state.inserts[0].customer_email, "guest@example.invalid");
  assert.equal(Object.hasOwn(state.inserts[0], guard.honeypotField), false);
  assert.equal(Object.hasOwn(state.inserts[0], guard.elapsedMsField), false);
});

test("같은 연락처의 입금 대기가 2건이면 세 번째 예약은 거절한다", async () => {
  reset([
    reservation({
      customer_phone: "01012345678",
      customer_email: "a@example.invalid",
    }),
    reservation({
      customer_phone: "010-1234-5678",
      customer_email: "b@example.invalid",
    }),
  ]);
  const byPhone = await reserve();
  assert.equal(byPhone.success, undefined);
  assert.equal(byPhone.message, limitMessage);
  assert.equal(state.inserts.length, 0);

  reset([
    reservation({
      customer_phone: "010-0000-1111",
      customer_email: "Guest@Example.invalid",
    }),
    reservation({
      customer_phone: "010-0000-2222",
      customer_email: "guest@example.invalid",
    }),
  ]);
  const byEmail = await reserve();
  assert.equal(byEmail.success, undefined);
  assert.equal(byEmail.message, limitMessage);
  assert.equal(state.inserts.length, 0);
});

test("다른 번호와 이메일의 입금 대기는 한도에 넣지 않는다", async () => {
  reset([
    reservation({
      customer_phone: "010-9999-8888",
      customer_email: "other-a@example.invalid",
    }),
    reservation({
      customer_phone: "01099998888",
      customer_email: "other-b@example.invalid",
    }),
  ]);
  const result = await reserve();
  assert.equal(result.success.reservationNo, "R-20261127-0001");
  assert.equal(state.inserts.length, 1);
});

test("같은 연락처의 만료된 카드 대기 2건은 무통장 예약을 막지 않는다", async () => {
  const expired = new Date(Date.now() - 60_000).toISOString();
  reset([
    reservation({ payment_method: "kcp_test", kcp_hold_until: expired }),
    reservation({ payment_method: "kcp_live", kcp_hold_until: expired }),
  ]);
  const result = await reserve();
  assert.equal(result.success.paymentMethod, "bank_transfer");
  assert.equal(state.inserts.length, 1);
});

test("같은 연락처의 유효한 카드 대기 2건은 무통장 예약을 막는다", async () => {
  const active = new Date(Date.now() + 60_000).toISOString();
  reset([
    reservation({ payment_method: "kcp_test", kcp_hold_until: active }),
    reservation({ payment_method: "kcp_live", kcp_hold_until: active }),
  ]);
  const result = await reserve();
  assert.equal(result.success, undefined);
  assert.equal(result.message, limitMessage);
  assert.equal(state.inserts.length, 0);
});

test("입금 기한이 지난 입금 대기는 세지 않는다", async () => {
  const expired = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
  reset([
    reservation({ created_at: expired }),
    reservation({
      created_at: expired,
      customer_email: "guest@example.invalid",
    }),
  ]);
  const result = await reserve();
  assert.equal(result.success.reservationNo, "R-20261127-0001");
  assert.equal(state.inserts.length, 1);
  const age = Date.now() - Date.parse(state.cutoff);
  assert.ok(Math.abs(age - bookingConfig.depositHours * 60 * 60 * 1000) < 5000);
});

test("기한이 지난 입금 대기가 시간을 잡고 있으면 취소한 뒤 예약한다", async () => {
  const held = blockingHold({
    created_at: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(),
  });
  reset([held]);
  const result = await reserve();
  assert.equal(result.success.reservationNo, "R-20261127-0001");
  assert.equal(state.inserts.length, 1);
  assert.equal(state.updates.filter((update) => update.count === 1).length, 1);
  assert.equal(held.status, "cancelled");
  assert.equal(held.cancel_reason, expiry.depositExpiredReason);
  assert.equal(typeof held.cancelled_at, "string");
});

test("무통장 저장도 겹친 만료 카드 대기를 취소하고 다시 저장한다", async () => {
  const held = blockingHold({
    payment_method: "kcp_live",
    kcp_hold_until: new Date(Date.now() - 60_000).toISOString(),
  });
  reset([held]);
  const result = await reserve();
  assert.equal(result.success.paymentMethod, "bank_transfer");
  assert.equal(state.inserts.length, 1);
  assert.equal(held.status, "cancelled");
  assert.equal(held.cancel_reason, expiry.kcpHoldExpiredReason);
  assert.equal(held.kcp_hold_until, null);
});

test("확정된 예약은 입금 기한이 지나도 취소하지 않고 그 시간을 막는다", async () => {
  const held = blockingHold({
    status: "confirmed",
    created_at: new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString(),
    confirmed_at: new Date().toISOString(),
  });
  reset([held]);
  const result = await reserve();
  assert.equal(result.success, undefined);
  assert.equal(result.message, duplicateMessage);
  assert.equal(state.inserts.length, 0);
  assert.equal(held.status, "confirmed");
  assert.equal(held.cancel_reason, undefined);
  assert.equal(state.updates[0].count, 0);
});

test("기한 안의 입금 대기는 취소하지 않고 그 시간을 막는다", async () => {
  const held = blockingHold({ created_at: new Date().toISOString() });
  reset([held]);
  const result = await reserve();
  assert.equal(result.success, undefined);
  assert.equal(result.message, duplicateMessage);
  assert.equal(state.inserts.length, 0);
  assert.equal(held.status, "pending_payment");
  assert.equal(state.updates[0].count, 0);
});

test("숨은 칸에 값이 있으면 재시도를 안내하고 차단 이유만 기록한다", async (t) => {
  reset();
  const warn = t.mock.method(console, "warn", () => {});
  const result = await reserve({
    [guard.honeypotField]: "https://spam.example",
  });
  assert.equal(result.success, undefined);
  assert.equal(result.errors, undefined);
  assert.equal(result.message, blockedMessage);
  assert.equal(state.inserts.length, 0);
  assert.deepEqual(
    warn.mock.calls.map((call) => call.arguments),
    [["Reservation blocked", { reason: "hidden_field" }]],
  );
});

test("경과 시간이 3초 미만이거나 없으면 재시도를 안내하고 차단 이유만 기록한다", async (t) => {
  reset();
  const warn = t.mock.method(console, "warn", () => {});
  const result = await reserve({
    [guard.elapsedMsField]: "2999",
  });
  assert.equal(result.success, undefined);
  assert.equal(result.errors, undefined);
  assert.equal(result.message, blockedMessage);
  assert.equal(state.inserts.length, 0);

  const missing = form();
  missing.delete(guard.elapsedMsField);
  const omitted = await createReservation({}, missing);
  assert.equal(omitted.message, blockedMessage);
  assert.equal(omitted.success, undefined);
  assert.equal(state.inserts.length, 0);
  assert.deepEqual(
    warn.mock.calls.map((call) => call.arguments),
    [
      ["Reservation blocked", { reason: "too_fast" }],
      ["Reservation blocked", { reason: "too_fast" }],
    ],
  );
});

test("예약 화면은 연락처와 동의를 유지하고 숨은 칸과 경과 시간을 제출한다", () => {
  const source = readFileSync(
    new URL("../components/booking/booking-form.tsx", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const callback = source.slice(
    source.indexOf("useActionState"),
    source.indexOf("const [contact"),
  );
  assert.equal(callback.includes("setContact"), false);
  assert.equal(callback.includes("setConsent"), false);
  assert.match(source, /value=\{contact\.phone\}/);
  assert.match(source, /value=\{contact\[field\.name\]\}/);
  assert.match(source, /value=\{contact\.depositor\}/);
  const [honeypot] = source.match(/<div hidden>\s*<input[\s\S]*?<\/div>/) ?? [];
  assert.ok(honeypot);
  assert.match(honeypot, /id=\{honeypotField\}/);
  assert.match(honeypot, /tabIndex=\{-1\}/);
  assert.match(honeypot, /name=\{honeypotField\}/);
  assert.match(honeypot, /autoComplete="off"/);
  assert.match(honeypot, /data-1p-ignore/);
  assert.match(honeypot, /data-bwignore/);
  assert.match(honeypot, /data-lpignore="true"/);
  assert.match(honeypot, /data-form-type="other"/);
  assert.doesNotMatch(honeypot, /<label|웹사이트/);
  assert.match(source, /name=\{elapsedMsField\}/);
  assert.match(source, /formStartedAt\.current = performance\.now\(\)/);
  assert.match(
    source,
    /Math\.floor\(performance\.now\(\) - formStartedAt\.current\)/,
  );
});
