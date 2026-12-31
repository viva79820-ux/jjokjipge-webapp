import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
function loadModule(file, adapters = {}) {
  const compiled = ts.transpileModule(
    readFileSync(new URL(file, import.meta.url), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  const exports = {};
  new Function("require", "exports", compiled)((name) => {
    if (!(name in adapters)) throw new Error(`Unexpected dependency: ${name}`);
    return adapters[name];
  }, exports);
  return exports;
}
const rules = loadModule("../lib/reservations/rules.ts");
const validation = loadModule("../lib/reservations/lookup/validation.ts", {
  "../rules": rules,
});
const bookingConfig = loadModule("../lib/booking-config.ts");
const bookingTime = loadModule("../lib/booking-time.ts", {
  "@/lib/booking-config": bookingConfig,
});
const display = loadModule("../lib/reservations/lookup/display.ts", {
  "@/lib/booking-time": bookingTime,
});
const publicResult = loadModule("../lib/reservations/lookup/public-result.ts", {
  "./types": loadModule("../lib/reservations/lookup/types.ts"),
});
const columns =
  "reservation_no,status,product_name,minutes,price,starts_at,ends_at,payment_method,cancel_reason,counselors(name)";
const email = "test@example.invalid";
const reservationNo = "R-20261102-0001";
function formOf(values) {
  const form = new FormData();
  for (const [key, value] of Object.entries(values)) form.set(key, value);
  return form;
}
function storedRow(patch = {}) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    user_id: "22222222-2222-4222-8222-222222222222",
    counselor_id: "33333333-3333-4333-8333-333333333333",
    product_id: "44444444-4444-4444-8444-444444444444",
    reservation_no: reservationNo,
    customer_name: "테스트비밀이름",
    customer_phone: "010-9999-0000",
    customer_email: email,
    depositor_name: "테스트입금자",
    product_name: "테스트 당시 상품",
    minutes: 30,
    price: 15000,
    starts_at: "2026-11-12T03:00:00.000Z",
    ends_at: "2026-11-12T03:30:00.000Z",
    payment_method: "bank_transfer",
    status: "pending_payment",
    cancel_reason: "테스트 내부 메모",
    confirmed_at: "2026-11-12T00:00:00.000Z",
    counselors: {
      id: "33333333-3333-4333-8333-333333333333",
      name: "테스트 비공개상담사",
      is_active: false,
      approval_status: "rejected",
    },
    consult_products: {
      name: "테스트 현재 상품",
      price: 99000,
      is_active: false,
    },
    ...patch,
  };
}
function harness({
  row = storedRow(),
  error = null,
  throwDb = false,
  throwClient = false,
} = {}) {
  const calls = [];
  let current = [];
  let dbCalls = 0;
  const snapshot = structuredClone(row);
  const query = {
    select(value) {
      calls.push(["select", value]);
      current.push(["select", value]);
      return this;
    },
    eq(key, value) {
      calls.push(["eq", key, value]);
      current.push(["eq", key, value]);
      return this;
    },
    insert() {
      calls.push(["insert"]);
      throw new Error("write");
    },
    update() {
      calls.push(["update"]);
      throw new Error("write");
    },
    delete() {
      calls.push(["delete"]);
      throw new Error("write");
    },
    upsert() {
      calls.push(["upsert"]);
      throw new Error("write");
    },
    ilike() {
      calls.push(["ilike"]);
      throw new Error("pattern");
    },
    or() {
      calls.push(["or"]);
      throw new Error("pattern");
    },
    async maybeSingle() {
      calls.push(["maybeSingle"]);
      const eqs = current.filter((item) => item[0] === "eq");
      current = [];
      if (throwDb) throw new Error(`SECRET_DB ${email}`);
      if (error) return { data: null, error };
      const reservation = eqs.find((item) => item[1] === "reservation_no");
      const mail = eqs.find((item) => item[1] === "customer_email");
      const matches =
        reservation?.[2] === row.reservation_no &&
        mail?.[2] === row.customer_email;
      return { data: matches ? row : null, error: null };
    },
  };
  const actions = loadModule("../lib/reservations/lookup/actions.ts", {
    "server-only": {},
    "./validation": validation,
    "@/lib/lookup-limit": {
      readWithLookupLimit: (_kind, _number, read) => read(),
    },
    "@/lib/supabase/admin": {
      createAdminClient() {
        dbCalls += 1;
        if (throwClient) throw new Error("SECRET_TOKEN");
        return {
          from(table) {
            calls.push(["from", table]);
            current = [];
            return query;
          },
        };
      },
    },
    "./public-result": publicResult,
    "@/lib/payments/bank-account": {
      readBankTransferAccount() {
        return {
          status: "preparing",
          notice: "[입금 계좌 준비 중]",
        };
      },
    },
  });
  return {
    ...actions,
    calls,
    dbCalls: () => dbCalls,
    unchanged: () => assert.deepEqual(row, snapshot),
  };
}
function assertPrivate(state) {
  const text = JSON.stringify(state);
  for (const secret of [
    "11111111-1111-4111-8111-111111111111",
    "22222222-2222-4222-8222-222222222222",
    "33333333-3333-4333-8333-333333333333",
    "44444444-4444-4444-8444-444444444444",
    "테스트비밀이름",
    "010-9999-0000",
    email,
    "테스트입금자",
    "테스트 현재 상품",
    "99000",
    "테스트 내부 메모",
    "rejected",
    "SECRET",
    "relation",
    "XX000",
  ])
    assert.equal(text.includes(secret), false, secret);
}

test("reservation numbers match the trigger and keep long serials", () => {
  for (const value of [
    reservationNo,
    " r-20261102-0001 ",
    "R-20240229-0001",
    "R-20261102-9999",
    "R-20261102-10000",
    " r-20261102-10000 ",
    "R-20261102-2147483647",
  ])
    assert.equal(validation.isValidReservationNo(value), true, value);
  assert.equal(
    validation.normalizeReservationNo(" r-20261102-10000 "),
    "R-20261102-10000",
  );
  for (const value of [
    "",
    "R-20261102-0000",
    "R-20261102-00001",
    "R-20261102-010000",
    "R-20260229-0001",
    "R-20261131-0001",
    "R-20261301-0001",
    "R-00000101-0001",
    "R-20261102-2147483648",
    "R-20261102-9999999999",
    "11111111-1111-4111-8111-111111111111",
    "R-20261102-00\u000101",
    `R-${"1".repeat(80)}`,
  ])
    assert.equal(validation.isValidReservationNo(value), false, value);
});

test("lookup email accepts the same addresses as reservation creation", () => {
  const boundary = `${"a".repeat(242)}@example.com`;
  assert.equal(boundary.length, 254);
  for (const value of [
    email,
    " Test@EXAMPLE.invalid ",
    " Test@EXAMPLE.invalid\n",
    "가@example.com",
    "a..b@example.com",
    "user+tag@sub.example.com",
    boundary,
  ]) {
    assert.equal(rules.isValidEmail(value), true, value);
    assert.equal(validation.isValidLookupEmail(value), true, value);
  }
  assert.equal(
    validation.normalizeLookupEmail(" Test@EXAMPLE.invalid "),
    email,
  );
  for (const value of [
    "",
    "a@localhost",
    "a b@example.com",
    "a\u0001@example.com",
    `${"a".repeat(255)}@example.com`,
    `${"a".repeat(400)}`,
  ])
    assert.equal(validation.isValidLookupEmail(value), false, value);
});

test("malformed lookup fields are rejected before a database call", async () => {
  const tool = harness();
  const missing = formOf({ reservationNo });
  missing.delete("email");
  const duplicated = new FormData();
  duplicated.append("reservationNo", reservationNo);
  duplicated.append("reservationNo", "R-20261102-0002");
  duplicated.append("email", email);
  const file = formOf({ reservationNo });
  file.set("email", new File([email], "email.txt"));
  const cases = [
    formOf({}),
    missing,
    duplicated,
    file,
    formOf({ reservationNo: "R-20261102-0000", email }),
    formOf({ reservationNo, email: "a\u0001@example.com" }),
    formOf({ reservationNo: `R-${"1".repeat(80)}`, email }),
    formOf({ reservationNo, email: `${"a".repeat(300)}@example.com` }),
  ];
  for (const form of cases) {
    const state = await tool.lookupReservation(form);
    assert.equal(state.result, undefined);
    assert.ok(state.errors?.reservationNo || state.errors?.email);
  }
  assert.equal(
    await tool.lookupReservation(null).then((state) => state.result),
    undefined,
  );
  assert.equal(tool.dbCalls(), 0);
  tool.unchanged();
});

test("both filters are applied and private columns stay on the server", async () => {
  const tool = harness();
  const state = await tool.lookupReservation(
    formOf({
      reservationNo: " r-20261102-0001 ",
      email: " Test@EXAMPLE.invalid ",
    }),
  );
  assert.deepEqual(
    tool.calls.filter((item) => item[0] === "eq"),
    [
      ["eq", "reservation_no", reservationNo],
      ["eq", "customer_email", email],
    ],
  );
  assert.deepEqual(
    tool.calls.find((item) => item[0] === "select"),
    ["select", columns],
  );
  assert.equal(tool.calls.filter((item) => item[0] === "from").length, 1);
  assert.equal(
    tool.calls.some((item) => item[0] === "insert"),
    false,
  );
  assert.deepEqual(state.result, {
    reservationNo,
    status: "pending_payment",
    counselorName: "테스트 비공개상담사",
    productName: "테스트 당시 상품",
    startsAt: "2026-11-12T03:00:00.000Z",
    endsAt: "2026-11-12T03:30:00.000Z",
    minutes: 30,
    price: 15000,
    paymentMethod: "bank_transfer",
    bank: {
      status: "preparing",
      notice: "[입금 계좌 준비 중]",
    },
  });
  assert.equal(Object.hasOwn(state.result, "cancelReason"), false);
  assertPrivate(state);
  tool.unchanged();
});

test("a missing number and a wrong email return the same response", async () => {
  const tool = harness();
  const missing = await tool.lookupReservation(
    formOf({ reservationNo: "R-20261102-0002", email }),
  );
  const wrongEmail = await tool.lookupReservation(
    formOf({ reservationNo, email: "other@example.invalid" }),
  );
  assert.equal(missing.message, validation.lookupMismatch);
  assert.deepEqual(missing, wrongEmail);
  assert.equal(missing.result, undefined);
  assertPrivate(missing);
  assert.deepEqual(
    tool.calls.filter((item) => item[0] === "eq"),
    [
      ["eq", "reservation_no", "R-20261102-0002"],
      ["eq", "customer_email", email],
      ["eq", "reservation_no", reservationNo],
      ["eq", "customer_email", "other@example.invalid"],
    ],
  );
});

test("long serials are queried whole and snapshots survive hidden products", async () => {
  const number = "R-20261102-10000";
  const tool = harness({
    row: storedRow({
      reservation_no: number,
      product_name: "테스트 당시 긴 상품",
      minutes: 60,
      price: 22000,
      ends_at: "2026-11-12T04:00:00.000Z",
      payment_method: "card",
      status: "confirmed",
      cancel_reason: null,
    }),
  });
  const state = await tool.lookupReservation(
    formOf({ reservationNo: number, email }),
  );
  assert.equal(
    tool.calls.find((item) => item[1] === "reservation_no")[2],
    number,
  );
  assert.equal(state.result.reservationNo, number);
  assert.equal(state.result.productName, "테스트 당시 긴 상품");
  assert.equal(state.result.minutes, 60);
  assert.equal(state.result.price, 22000);
  assert.equal(state.result.paymentMethod, "card");
  assert.equal(state.result.counselorName, "테스트 비공개상담사");
  tool.unchanged();
});

test("all four statuses and a plain-text cancellation reason", async () => {
  for (const status of ["pending_payment", "confirmed", "completed"]) {
    const tool = harness({ row: storedRow({ status, cancel_reason: null }) });
    const state = await tool.lookupReservation(
      formOf({ reservationNo, email }),
    );
    assert.equal(state.result.status, status);
    assert.equal(state.result.cancelReason, undefined);
  }
  const reason = "테스트 취소 사유\n<b>일반 텍스트</b>";
  const cancelled = harness({
    row: storedRow({ status: "cancelled", cancel_reason: `  ${reason}  ` }),
  });
  const state = await cancelled.lookupReservation(
    formOf({ reservationNo, email }),
  );
  assert.equal(state.result.status, "cancelled");
  assert.equal(state.result.cancelReason, reason);
  const hidden = harness({
    row: storedRow({ status: "confirmed", cancel_reason: "테스트 내부 메모" }),
  });
  const confirmed = await hidden.lookupReservation(
    formOf({ reservationNo, email }),
  );
  assert.equal(JSON.stringify(confirmed).includes("테스트 내부 메모"), false);
});

test("database failures and corrupt rows do not leak or invent a status", async () => {
  const logs = [];
  const original = console.error;
  console.error = (...args) => logs.push(args.join(" "));
  try {
    const broken = harness({
      error: {
        message: "SECRET_DB relation reservations",
        details: email,
        code: "XX000",
      },
    });
    const failed = await broken.lookupReservation(
      formOf({ reservationNo, email }),
    );
    const thrown = harness({ throwDb: true });
    const exploded = await thrown.lookupReservation(
      formOf({ reservationNo, email }),
    );
    const client = harness({ throwClient: true });
    const blocked = await client.lookupReservation(
      formOf({ reservationNo, email }),
    );
    for (const state of [failed, exploded, blocked]) {
      assert.equal(state.message, validation.lookupFailure);
      assert.equal(state.result, undefined);
      assertPrivate(state);
    }
    for (const patch of [
      { status: "refunded" },
      { price: "15000" },
      { minutes: 45 },
      { payment_method: "cash" },
      { counselors: { name: "  " } },
      { counselors: null },
      { starts_at: "not-a-date" },
    ]) {
      const tool = harness({ row: storedRow(patch) });
      const state = await tool.lookupReservation(
        formOf({ reservationNo, email }),
      );
      assert.equal(
        state.message,
        validation.lookupFailure,
        JSON.stringify(patch),
      );
      assert.equal(state.result, undefined);
    }
    assert.deepEqual(logs, []);
  } finally {
    console.error = original;
  }
});

test("Seoul schedule labels and customer-facing status text", () => {
  assert.deepEqual(
    display.formatSchedule(
      "2026-11-12T03:00:00.000Z",
      "2026-11-12T03:30:00.000Z",
    ),
    {
      date: "2026년 11월 12일 목",
      startTime: "12:00",
      endTime: "12:30",
    },
  );
  assert.equal(
    display.formatSchedule(
      "2026-11-12T14:30:00.000Z",
      "2026-11-12T15:30:00.000Z",
    ).date,
    "2026년 11월 12일 목 ~ 2026년 11월 13일 금",
  );
  assert.deepEqual(display.statusLabels, {
    pending_payment: "입금 대기",
    confirmed: "예약 확정",
    completed: "상담 완료",
    cancelled: "예약 취소",
  });
  assert.deepEqual(display.paymentLabels, {
    bank_transfer: "무통장입금",
    card: "카드결제",
    kcp_test: "카드",
    kcp_live: "카드",
    points: "포인트",
  });
});

test("points and both card modes are returned without bank instructions", async () => {
  for (const paymentMethod of ["points", "kcp_test", "kcp_live"]) {
    const tool = harness({
      row: storedRow({ status: "confirmed", payment_method: paymentMethod }),
    });
    const { result } = await tool.lookupReservation(
      formOf({ reservationNo, email }),
    );
    assert.equal(result.paymentMethod, paymentMethod);
    assert.equal(result.bank, undefined);
  }
});

test("temporary store number opens store info and an approved number calls", () => {
  const site = loadModule("../lib/site-config.ts");
  const storeInfo = { href: "/stores", label: "매장 정보 보기" };
  const approved = { href: "tel:0212345678", label: "매장 문의" };
  assert.equal(site.siteConfig.phone, "0507-1498-0232");
  assert.equal(
    site.siteConfig.representativeCounselorId,
    "db5580e4-cffb-4b0e-8bec-5d012c06f9f7",
  );
  assert.deepEqual(site.representativeContact(site.siteConfig.phone), {
    href: "tel:050714980232",
    label: "매장 문의",
  });
  for (const phone of [
    "",
    "   ",
    "010-0000-0000",
    "01000000000",
    "javascript:alert(1)",
    "12345",
  ])
    assert.deepEqual(site.representativeContact(phone), storeInfo, phone);
  assert.deepEqual(site.representativeContact("02-1234-5678"), approved);
  assert.deepEqual(site.representativeContact("+82 10 1234 5678"), {
    href: "tel:+821012345678",
    label: "매장 문의",
  });
});

test("lookup files stay inside the reservation module and do not cache personal data", () => {
  const action = readFileSync(
    new URL("../lib/reservations/lookup/actions.ts", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const form = readFileSync(
    new URL(
      "../components/booking-lookup/reservation-lookup.tsx",
      import.meta.url,
    ),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const result = readFileSync(
    new URL(
      "../components/booking-lookup/reservation-result.tsx",
      import.meta.url,
    ),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const page = readFileSync(
    new URL("../app/(site)/booking/lookup/page.tsx", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const badge = readFileSync(
    new URL("../components/booking-lookup/status-badge.tsx", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  assert.match(action, /createAdminClient/);
  assert.match(action, /server-only/);
  assert.doesNotMatch(
    action,
    /select\(\s*["']\*["']|ilike|localStorage|cookies\(/,
  );
  assert.doesNotMatch(
    action,
    /SUPABASE_SECRET_KEY|createPublicClient|consult_products/,
  );
  assert.match(result, /BankTransferAccount/);
  assert.doesNotMatch(result, /000-0000-0000|예시은행|자동 취소|메일을 보냈/);
  for (const text of [
    "예약 정보 입력",
    "예약 상태 안내",
    "예약번호를 잊으셨나요?",
    "로그인",
    "예약 조회하기",
    "예약 완료 화면이나 안내 메일에서 예약번호를 확인할 수 있어요.",
    "회원 이름과 이메일",
    "무통장입금은 안내 계좌로 입금하면, 카드는 결제가 끝나면 확인돼요.",
    "예약 시간에 매장 전화로 연락드려요.",
    "상담이 끝났어요. 후기를 남길 수 있어요.",
    "취소된 예약이에요. 사유는 조회 결과에서 확인해요.",
    "example@email.com",
    "h-13",
    "text-base",
    "tel:",
  ])
    assert.equal(form.includes(text), true, text);
  for (const tone of [
    "bg-halo text-foreground",
    "bg-brand text-on-brand",
    "bg-brand-soft text-brand-deep",
    "bg-border text-foreground",
  ])
    assert.equal(badge.includes(tone), true, tone);
  for (const status of [
    "pending_payment",
    "confirmed",
    "completed",
    "cancelled",
  ]) {
    assert.match(form, new RegExp(`status: "${status}"`));
    assert.match(badge, new RegExp(`${status}:`));
  }
  assert.match(badge, /statusLabels\[status\]/);
  assert.match(badge, /data-reservation-status/);
  assert.match(badge, /카드 결제 대기/);
  assert.match(badge, /kcp_test/);
  assert.match(badge, /kcp_live/);
  assert.match(result, /StatusBadge/);
  assert.match(result, /paymentMethod=\{result\.paymentMethod\}/);
  assert.match(result, /result\.paymentMethod === "points" \? "포인트" : "원"/);
  assert.match(
    result,
    /result\.status === "pending_payment" &&\s+result\.paymentMethod === "bank_transfer"/,
  );
  assert.match(result, /입금 안내/);
  assert.match(result, /입금이 확인되면 예약이 확정돼요\./);
  assert.match(result, /카드 결제가 확인되면 예약이 확정돼요\./);
  assert.doesNotMatch(result, /statusLabels\[result\.status\]/);
  assert.match(form, /representativeContact\(siteConfig\.phone\)/);
  assert.match(form, /contact\.href/);
  assert.match(form, /contact\.label/);
  assert.match(form, /href="\/login"/);
  assert.match(form, /<Search/);
  assert.match(form, /min-h-11/);
  assert.doesNotMatch(form, /href=\{`tel:\$\{siteConfig\.phone\}`\}/);
  assert.doesNotMatch(form, /010-0000-0000/);
  assert.doesNotMatch(
    `${form}\n${result}`,
    /localStorage|sessionStorage|document\.cookie|searchParams|dangerouslySetInnerHTML/,
  );
  assert.doesNotMatch(
    page,
    /localStorage|sessionStorage|document\.cookie|dangerouslySetInnerHTML|reservationNo|customer_email/,
  );
});
