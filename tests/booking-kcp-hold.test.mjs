import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);
const now = Date.parse("2026-12-18T03:00:00Z");
const iso = (ms) => new Date(ms).toISOString();
const counselorId = "10000000-0000-4000-8000-0000000000aa";
const productId = "20000000-0000-4000-8000-0000000000bb";
const startsAt = "2026-12-19T03:00:00.000Z";
const endsAt = "2026-12-19T03:30:00.000Z";
const reservationNumber = "R-20261218-0001";
const productName = "테스트 상담";
const memberId = "30000000-0000-4000-8000-0000000000cc";

function fixture(t, { env = "test", price = 30000, member = false } = {}) {
  const previous = process.env.KCP_ENV;
  if (env === null) delete process.env.KCP_ENV;
  else process.env.KCP_ENV = env;
  t.after(() => {
    if (previous === undefined) delete process.env.KCP_ENV;
    else process.env.KCP_ENV = previous;
  });
  t.mock.timers.enable({ apis: ["Date"], now });
  const rows = [];
  const inserts = [];
  const cookies = [];
  function from(table) {
    const filters = [];
    let update, insert, selected;
    function run(single = false) {
      if (table === "counselors")
        return { data: { id: counselorId, name: "상담사 A" }, error: null };
      if (table === "consult_products")
        return {
          data: { id: productId, name: productName, minutes: 30, price },
          error: null,
        };
      if (insert) {
        inserts.push(structuredClone(insert));
        if (
          rows.some(
            (row) =>
              row.counselor_id === insert.counselor_id &&
              ["pending_payment", "confirmed"].includes(row.status) &&
              row.starts_at < insert.ends_at &&
              row.ends_at > insert.starts_at,
          )
        )
          return { data: null, error: { code: "23P01" } };
        const row = {
          kcp_tno: null,
          kcp_approval_started_at: null,
          kcp_refunded_amount: 0,
          kcp_cancel_receipt: null,
          ...insert,
          created_at: iso(now),
          reservation_no: reservationNumber,
        };
        assert.ok(row.kcp_hold_until > row.created_at);
        assert.equal(row.kcp_order_no, `b${row.id.replaceAll("-", "")}`);
        rows.push(row);
        return { data: { reservation_no: reservationNumber }, error: null };
      }
      const matched = rows.filter((row) =>
        filters.every(([column, op, value]) => {
          const current = row[column];
          if (op === "eq") return current === value;
          if (op === "in") return value.includes(current);
          if (current == null) return false;
          const a = Date.parse(current);
          const b = Date.parse(value);
          if (op === "lt") return a < b;
          if (op === "gt") return a > b;
          if (op === "gte") return a >= b;
          if (op === "lte") return a <= b;
          throw new Error(`Unknown filter: ${op}`);
        }),
      );
      if (update) {
        for (const row of matched) {
          Object.assign(row, update);
          if (
            row.payment_method.startsWith("kcp_") &&
            row.status !== "pending_payment"
          )
            assert.equal(row.kcp_hold_until, null);
        }
      }
      const data = selected
        ? matched.map((row) =>
            Object.fromEntries(
              selected.split(",").map((key) => [key, row[key]]),
            ),
          )
        : [];
      return { data: single ? (data[0] ?? null) : data, error: null };
    }
    const query = {
      select(columns) {
        selected = columns;
        return query;
      },
      insert(payload) {
        insert = payload;
        return query;
      },
      update(patch) {
        update = patch;
        return query;
      },
      single: () => Promise.resolve(run(true)),
      maybeSingle: () => Promise.resolve(run(true)),
      then: (resolve, reject) =>
        Promise.resolve()
          .then(() => run())
          .then(resolve, reject),
    };
    for (const op of ["eq", "in", "lt", "gt", "gte", "lte", "is"])
      query[op] = (key, value) => {
        filters.push([key, op === "is" ? "eq" : op, value]);
        return query;
      };
    return query;
  }
  const adapters = {
    "server-only": {},
    react: { cache: (fn) => fn },
    "@/lib/payments/kcp-checkout-access": {
      setKcpCheckoutCookie: async (kind, id) => cookies.push({ kind, id }),
    },
    "@/lib/supabase/admin": { createAdminClient: () => ({ from }) },
    "@/lib/supabase/server": {
      createClient: async () => ({
        auth: {
          getClaims: async () =>
            member
              ? { data: { claims: { sub: memberId } }, error: null }
              : { data: null, error: { name: "AuthSessionMissingError" } },
        },
      }),
    },
  };
  const modules = new Map();
  function load(url) {
    if (modules.has(url.href)) return modules.get(url.href);
    const commonjs = { exports: {} };
    modules.set(url.href, commonjs.exports);
    const js = ts.transpileModule(readFileSync(url, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    new Function("require", "module", "exports", js)(
      (key) => {
        if (key in adapters) return adapters[key];
        if (key.startsWith("node:")) return require(key);
        const path = key.startsWith("@/")
          ? new URL(`../${key.slice(2)}`, import.meta.url)
          : new URL(key, url);
        const resolved = [".ts", ".tsx"]
          .map((ext) => new URL(`${path.href}${ext}`))
          .find((file) => existsSync(file));
        if (!resolved) throw new Error(`Missing module: ${key}`);
        return load(resolved);
      },
      commonjs,
      commonjs.exports,
    );
    return commonjs.exports;
  }
  function fromReservations(file) {
    return load(new URL(`../lib/reservations/${file}.ts`, import.meta.url));
  }
  return {
    rows,
    inserts,
    cookies,
    ...fromReservations("kcp-reservation"),
    ...fromReservations("availability"),
    ...fromReservations("expire-reservations"),
  };
}

function form(patch = {}) {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    counselorSlug: "counselor-a",
    productId,
    startsAt,
    displayedPrice: "30000",
    price: "1",
    name: " 테스트 ",
    phone: "01055551234",
    email: " GUEST@example.invalid ",
    depositor: "카드 예약에 쓰지 않는 입금자명".repeat(4),
    paymentMethod: "card",
    refundConsent: "on",
    privacyConsent: "on",
    openedAt: String(now - 10_000),
    ...patch,
  }))
    data.set(key, value);
  return data;
}

function pending(patch = {}) {
  return {
    id: "previous",
    counselor_id: counselorId,
    starts_at: startsAt,
    ends_at: endsAt,
    status: "pending_payment",
    payment_method: "kcp_test",
    created_at: iso(now - 21 * 60_000),
    kcp_order_no: `b${"1".repeat(32)}`,
    kcp_hold_until: iso(now - 60_000),
    kcp_tno: null,
    ...patch,
  };
}

for (const env of ["test", "live"])
  test(`${env}: 서버 상품 가격과 20분 카드 점유로 예약을 저장한다`, async (t) => {
    const f = fixture(t, { env, member: env === "live" });
    const input = form();
    const result = await f.createKcpReservation(input);
    const [row] = f.rows;
    assert.deepEqual(result, {
      ok: true,
      reservationId: row.id,
      reservationNumber,
      orderNo: `b${row.id.replaceAll("-", "")}`,
      amount: 30000,
      productName,
    });
    assert.deepEqual(f.cookies, [{ kind: "booking", id: row.id }]);
    assert.match(result.orderNo, /^b[0-9a-f]{32}$/);
    assert.equal(input.get("paymentMethod"), "card");
    assert.equal(row.payment_method, `kcp_${env}`);
    assert.equal(row.status, "pending_payment");
    assert.equal(row.kcp_hold_until, iso(now + 20 * 60_000));
    assert.equal(row.kcp_tno, null);
    assert.equal(row.kcp_approval_started_at, null);
    assert.equal(row.kcp_refunded_amount, 0);
    assert.equal(row.kcp_cancel_receipt, null);
    assert.equal(row.depositor_name, null);
    assert.equal(row.customer_name, "테스트");
    assert.equal(row.customer_phone, "010-5555-1234");
    assert.equal(row.customer_email, "guest@example.invalid");
    assert.equal(row.user_id, env === "live" ? memberId : null);
    assert.equal(row.price, 30000);
    assert.equal(row.counselor_id, counselorId);
    assert.equal(row.product_id, productId);
    assert.equal(row.starts_at, startsAt);
    assert.equal(row.ends_at, endsAt);
  });

test("KCP 환경이 없으면 카드 예약을 넣지 않는다", async (t) => {
  const f = fixture(t, { env: null });
  assert.equal((await f.createKcpReservation(form())).ok, false);
  assert.equal(f.inserts.length, 0);
});

test("서버 상품 가격이 1원 미만이면 카드 예약을 넣지 않는다", async (t) => {
  const f = fixture(t, { price: 0 });
  assert.equal(
    (await f.createKcpReservation(form({ displayedPrice: "0" }))).ok,
    false,
  );
  assert.equal(f.inserts.length, 0);
});

test("가격 변경·동의 누락·시간 선행 제한·빠른 제출에는 카드를 받지 않는다", async (t) => {
  const f = fixture(t);
  for (const patch of [
    { displayedPrice: "1" },
    { refundConsent: "" },
    { privacyConsent: "" },
    { email: "invalid" },
    { startsAt: iso(now + 30 * 60_000) },
    { openedAt: String(now) },
    { companyWebsite: "test" },
  ])
    assert.equal((await f.createKcpReservation(form(patch))).ok, false);
  assert.equal(f.inserts.length, 0);
});

test("카드 점유 포기는 대기만 해제하고 확정과 다른 예약은 유지한다", async (t) => {
  const f = fixture(t);
  const active = pending({ kcp_hold_until: iso(now + 60_000) });
  const confirmed = pending({
    kcp_order_no: `b${"2".repeat(32)}`,
    status: "confirmed",
    kcp_hold_until: null,
  });
  f.rows.push(active, confirmed);
  assert.equal(
    await f.abandonKcpReservation({ orderNo: confirmed.kcp_order_no }),
    false,
  );
  assert.equal(
    await f.abandonKcpReservation({ orderNo: active.kcp_order_no }),
    true,
  );
  assert.equal(
    await f.abandonKcpReservation({ orderNo: active.kcp_order_no }),
    false,
  );
  assert.equal(active.status, "cancelled");
  assert.equal(active.kcp_hold_until, null);
  assert.equal(active.cancel_reason, "카드 결제 중단");
  assert.equal(confirmed.status, "confirmed");
});

test("크론은 무통장과 KCP 만료를 다른 사유로 취소하고 기존 카드는 건드리지 않는다", async (t) => {
  const f = fixture(t);
  const expiredBank = pending({
    payment_method: "bank_transfer",
    created_at: iso(now - 24 * 60 * 60_000 - 1),
    kcp_hold_until: null,
  });
  const bankAtBoundary = {
    ...expiredBank,
    created_at: iso(now - 24 * 60 * 60_000),
  };
  const expiredTest = pending({
    kcp_hold_until: iso(now),
    kcp_approval_started_at: iso(now - 1000),
  });
  const expiredLive = pending({ payment_method: "kcp_live" });
  const active = pending({ kcp_hold_until: iso(now + 1) });
  const confirmed = pending({ status: "confirmed", kcp_hold_until: null });
  const legacy = { ...expiredBank, payment_method: "card" };
  f.rows.push(
    expiredBank,
    bankAtBoundary,
    expiredTest,
    expiredLive,
    active,
    confirmed,
    legacy,
  );
  assert.equal(await f.expireDepositReservations(now), 3);
  assert.equal(await f.expireDepositReservations(now), 0);
  assert.equal(expiredBank.cancel_reason, "입금 기한 경과");
  for (const row of [expiredTest, expiredLive]) {
    assert.equal(row.status, "cancelled");
    assert.equal(row.kcp_hold_until, null);
    assert.equal(row.cancel_reason, "카드 결제 시간 초과");
  }
  assert.equal(expiredTest.kcp_approval_started_at, iso(now - 1000));
  assert.equal(confirmed.status, "confirmed");
  for (const row of [bankAtBoundary, active, legacy])
    assert.equal(row.status, "pending_payment");
});

test("가능 시간은 살아 있는 카드 점유만 막고 INSERT 충돌 때 겹친 만료 카드 대기를 해제한다", async (t) => {
  const f = fixture(t);
  const expired = pending({ customer_phone: "010-5555-1234" });
  const endsBefore = pending({
    starts_at: iso(Date.parse(startsAt) - 30 * 60_000),
    ends_at: startsAt,
    customer_email: "guest@example.invalid",
  });
  const differentCounselor = pending({ counselor_id: memberId });
  const active = pending({ kcp_hold_until: iso(now + 1) });
  f.rows.push(expired, endsBefore, differentCounselor, active);
  const isAvailable = async () =>
    (await f.getAvailableSlots("counselor-a", productId, "2026-12-19")).find(
      (slot) => slot.startsAt === startsAt,
    )?.available;
  assert.equal(await isAvailable(), false);
  f.rows.pop();
  assert.equal(await isAvailable(), true);
  assert.equal(expired.status, "pending_payment");
  const result = await f.createKcpReservation(form());
  assert.equal(result.ok, true);
  assert.equal(f.inserts.length, 2);
  assert.equal(expired.status, "cancelled");
  assert.equal(expired.kcp_hold_until, null);
  assert.equal(expired.cancel_reason, "카드 결제 시간 초과");
  assert.equal(endsBefore.status, "pending_payment");
  assert.equal(differentCounselor.status, "pending_payment");
  assert.equal(await isAvailable(), false);
});
