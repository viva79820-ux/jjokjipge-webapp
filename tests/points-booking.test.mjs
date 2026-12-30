import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const compiled = new Map();
function load(entry, adapters = {}) {
  const modules = new Map();
  function read(url) {
    if (modules.has(url.href)) return modules.get(url.href);
    if (!compiled.has(url.href)) {
      compiled.set(
        url.href,
        ts.transpileModule(readFileSync(url, "utf8"), {
          compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
          },
        }).outputText,
      );
    }
    const exports = {};
    modules.set(url.href, exports);
    new Function("require", "exports", compiled.get(url.href))((name) => {
      if (name in adapters) return adapters[name];
      if (name === "server-only") return {};
      if (name === "react") return { cache: (fn) => fn };
      if (name.startsWith("@/"))
        return read(new URL(`../${name.slice(2)}.ts`, import.meta.url));
      if (name.startsWith(".")) return read(new URL(`${name}.ts`, url));
      throw new Error(`Unexpected dependency: ${name}`);
    }, exports);
    return exports;
  }
  return read(new URL(entry, import.meta.url));
}

const bookingTime = load("../lib/booking-time.ts");
const { duplicateMessage } = load("../lib/reservations/rules.ts");
const { uuidPattern, slugPattern } = load(
  "../lib/reservations/availability.ts",
  { "@/lib/supabase/admin": {} },
);
const reservationId = "10000000-0000-4000-8000-000000000001";
const otherReservationId = "10000000-0000-4000-8000-000000000002";
const memberId = "20000000-0000-4000-8000-000000000001";
const otherMemberId = "20000000-0000-4000-8000-000000000002";
const counselorId = "30000000-0000-4000-8000-000000000001";
const productId = "40000000-0000-4000-8000-000000000001";
const slug = "test-counselor";
const price = 30000;
const startsAt = `${bookingTime.bookingDates()[1]}T03:00:00.000Z`;
const endsAt = new Date(Date.parse(startsAt) + 30 * 60_000).toISOString();
const confirmedAt = "2026-12-01T04:30:00.000Z";
const reservationNo = "R-20261201-0001";

function formOf(patch = {}) {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    reservationId,
    counselorSlug: slug,
    productId,
    displayedPrice: price,
    startsAt,
    name: " 테스트 회원 ",
    phone: "01012345678",
    email: " TEST@example.invalid ",
    paymentChoice: "points",
    paymentMethod: "points",
    depositor: "<입금자명은 확인하지 않음>",
    openedAt: Date.now() - 10_000,
    refundConsent: "on",
    privacyConsent: "on",
    ...patch,
  })) {
    if (value !== null) form.set(key, String(value));
  }
  return form;
}

function harness() {
  const model = {
    enabled: true,
    user: { status: "ok", id: memberId },
    balance: price,
    summary: "ok",
    active: true,
    price,
    busy: false,
    missReads: 0,
    loseRpcResponse: false,
    mailThrows: false,
    rpcErrors: [],
    saves: [],
    releases: [],
    mails: [],
    balanceReads: [],
    rowReads: [],
    slotReads: 0,
    authReads: 0,
    charges: 0,
    rows: new Map(),
  };
  const db = {
    from(table) {
      assert.equal(table, "reservations");
      const filters = {};
      return {
        select(columns) {
          assert.doesNotMatch(columns, /\*|customer_/);
          return this;
        },
        eq(key, value) {
          filters[key] = value;
          return this;
        },
        async maybeSingle() {
          model.rowReads.push(filters);
          if (model.missReads > 0) {
            model.missReads--;
            return { data: null, error: null };
          }
          const row = model.rows.get(filters.id);
          const matches =
            row?.request.p_user_id === filters.user_id &&
            filters.payment_method === "points";
          return { data: matches ? row.booking : null, error: null };
        },
      };
    },
    rpc(name, payload) {
      assert.equal(name, "create_point_reservation");
      model.saves.push(payload);
      return {
        async single() {
          const failure = (message, code = "P0001") => ({
            data: null,
            error: { code, message },
          });
          const injected = model.rpcErrors.shift();
          if (injected) return failure(injected.message, injected.code);
          const old = model.rows.get(payload.p_reservation_id);
          const reply = (replayed) => ({
            data: {
              reservation_id: payload.p_reservation_id,
              reservation_no: reservationNo,
              confirmed_at: confirmedAt,
              replayed,
            },
            error: null,
          });
          if (old) {
            return Object.keys(payload).every(
              (key) => old.request[key] === payload[key],
            )
              ? reply(true)
              : failure("POINT_REQUEST_CONFLICT");
          }
          if (model.balance < payload.p_price)
            return failure("POINT_BALANCE_INSUFFICIENT");
          model.balance -= payload.p_price;
          model.charges++;
          model.rows.set(payload.p_reservation_id, {
            request: payload,
            booking: {
              counselor_id: counselorId,
              counselors: { name: "상담사 A", slug },
              product_name: "테스트 상담 30분",
              starts_at: payload.p_starts_at,
              ends_at: new Date(
                Date.parse(payload.p_starts_at) + 30 * 60_000,
              ).toISOString(),
              price: payload.p_price,
              status: "confirmed",
            },
          });
          if (model.loseRpcResponse) {
            model.loseRpcResponse = false;
            throw new Error("database response lost after commit");
          }
          return reply(false);
        },
      };
    },
  };
  const actions = load("../lib/reservations/point-reservation.ts", {
    "@/lib/points/feature": { isPointsEnabled: () => model.enabled },
    "@/lib/member-auth/session": {
      async getConfirmedUser() {
        model.authReads++;
        if (model.user instanceof Error) throw model.user;
        return model.user;
      },
    },
    "@/lib/points/member": {
      async getMemberPointSummary(id) {
        model.balanceReads.push(id);
        if (model.summary === "throw") throw new Error("fixture");
        return model.summary === "ok"
          ? {
              ok: true,
              data: { paidBalance: 1, totalBalance: model.balance },
            }
          : { ok: false };
      },
    },
    "./availability": {
      uuidPattern,
      slugPattern,
      async getBookingProduct(requestSlug, requestProduct) {
        if (
          !model.active ||
          requestSlug !== slug ||
          requestProduct !== productId
        )
          return null;
        return {
          counselor: { id: counselorId, name: "상담사 A" },
          product: {
            id: productId,
            name: "테스트 상담 30분",
            price: model.price,
            minutes: 30,
          },
        };
      },
      async getAvailableSlots(_slug, _id, date, now) {
        model.slotReads++;
        const busy = [...model.rows.values()].map(({ booking }) => booking);
        if (model.busy) busy.push({ starts_at: startsAt, ends_at: endsAt });
        return bookingTime.calculateSlots(date, 30, busy, now);
      },
    },
    "@/lib/supabase/admin": { createAdminClient: () => db },
    "./expire-reservations": {
      async releaseExpiredDepositHolds(client, hold) {
        assert.equal(client, db);
        model.releases.push(hold);
      },
    },
    "@/lib/email/notify-admin": { scheduleAdminNotice() {} },
    "@/lib/email/notify-reservation": {
      async notifyReservationConfirmed(notice) {
        model.mails.push(notice);
        if (model.mailThrows) throw new Error("fixture mail failed");
        return "sent";
      },
    },
  });
  return { ...actions, model };
}

test("the option only returns a signed-in member's total balance; read errors hide it", async () => {
  const api = harness();
  api.model.enabled = false;
  assert.equal(await api.getBookingPointOption(), null);
  assert.equal((await api.createPointReservation(formOf())).success, undefined);
  assert.equal(api.model.authReads, 0);

  api.model.enabled = true;
  for (const status of ["unavailable", "unconfirmed"]) {
    api.model.user = { status };
    assert.equal(await api.getBookingPointOption(), null);
    assert.match(
      (await api.createPointReservation(formOf())).message,
      /로그인/,
    );
  }
  assert.deepEqual(api.model.balanceReads, []);
  assert.deepEqual(api.model.rowReads, []);
  assert.deepEqual(api.model.saves, []);

  api.model.user = { status: "ok", id: memberId };
  assert.equal(await api.getBookingPointOption(), price);
  api.model.balance = 0;
  assert.equal(await api.getBookingPointOption(), 0);
  for (const status of ["failed", "throw"]) {
    api.model.summary = status;
    assert.equal(await api.getBookingPointOption(), null);
  }
  assert.ok(api.model.balanceReads.every((id) => id === memberId));
  api.model.user = new Error("fixture");
  assert.equal(await api.getBookingPointOption(), null);
});

test("the RPC uses only the signed-in member and validated booking fields", async () => {
  const api = harness();
  const { success } = await api.createPointReservation(
    formOf({
      userId: otherMemberId,
      user_id: otherMemberId,
      p_user_id: otherMemberId,
    }),
  );
  assert.deepEqual(api.model.saves, [
    {
      p_reservation_id: reservationId,
      p_user_id: memberId,
      p_counselor_id: counselorId,
      p_product_id: productId,
      p_price: price,
      p_starts_at: startsAt,
      p_customer_name: "테스트 회원",
      p_customer_phone: "010-1234-5678",
      p_customer_email: "test@example.invalid",
    },
  ]);
  assert.ok(
    api.model.rowReads.every(
      (filters) =>
        filters.user_id === memberId &&
        filters.id === reservationId &&
        filters.payment_method === "points",
    ),
  );
  assert.deepEqual(success, {
    reservationNo,
    counselorName: "상담사 A",
    productName: "테스트 상담 30분",
    startsAt,
    endsAt,
    price,
    paymentMethod: "points",
  });
  assert.equal(api.model.balance, 0);
  assert.equal(api.model.charges, 1);
  assert.deepEqual(api.model.mails, [
    {
      id: reservationId,
      reservationNo,
      counselors: { name: "상담사 A" },
      productName: "테스트 상담 30분",
      startsAt,
      confirmedAt,
      email: "test@example.invalid",
    },
  ]);
});

test("spam, bad input, disabled products and closed slots never reach the RPC", async () => {
  const api = harness();
  for (const patch of [
    { openedAt: Date.now() },
    { companyWebsite: "spam" },
    { reservationId: "not-an-id" },
    { email: "invalid" },
    { refundConsent: null },
    { privacyConsent: null },
    { startsAt: "2000-01-01T03:00:00Z" },
    { productId: otherReservationId },
  ]) {
    assert.equal(
      (await api.createPointReservation(formOf(patch))).success,
      undefined,
    );
  }
  api.model.active = false;
  assert.match(
    (await api.createPointReservation(formOf())).message,
    /상담사와 상품/,
  );
  assert.deepEqual(api.model.saves, []);
});

test("a stale screen or a price change during save requires review before charging", async () => {
  const api = harness();
  api.model.price += 1000;
  const stale = await api.createPointReservation(formOf());
  assert.match(stale.message, /31,000원/);
  assert.deepEqual(stale.priceReview, { productId, price: 31000 });
  assert.deepEqual(api.model.saves, []);

  api.model.rpcErrors.push({ message: "POINT_PRICE_CHANGED" });
  const changed = await api.createPointReservation(
    formOf({ displayedPrice: 31000 }),
  );
  assert.deepEqual(changed.priceReview, { productId, price: 31000 });
  assert.equal(api.model.charges, 0);
  assert.deepEqual(api.model.mails, []);
});

test("an existing overlap fails before saving; the database overlap retries exactly once", async () => {
  const api = harness();
  api.model.busy = true;
  const busy = await api.createPointReservation(formOf());
  assert.equal(busy.errors.startsAt, duplicateMessage);
  assert.deepEqual(api.model.saves, []);
  assert.deepEqual(api.model.releases, []);

  api.model.busy = false;
  const conflict = { code: "23P01", message: "fixture overlap" };
  api.model.rpcErrors.push(conflict, conflict);
  const blocked = await api.createPointReservation(formOf());
  assert.equal(blocked.message, duplicateMessage);
  assert.equal(api.model.saves.length, 2);
  assert.deepEqual(api.model.saves[0], api.model.saves[1]);
  assert.equal(api.model.releases.length, 1);
  assert.deepEqual(api.model.releases[0], {
    counselorId,
    startsAt,
    endsAt,
    now: api.model.releases[0].now,
  });
  assert.equal(api.model.charges, 0);

  api.model.rpcErrors.push(conflict);
  assert.ok((await api.createPointReservation(formOf())).success);
  assert.equal(api.model.releases.length, 2);
  assert.equal(api.model.charges, 1);
  assert.equal(api.model.mails.length, 1);
});

test("concurrent submissions, a lost response and a busy calendar cannot charge twice", async () => {
  const api = harness();
  const [first, second] = await Promise.all([
    api.createPointReservation(formOf()),
    api.createPointReservation(formOf()),
  ]);
  assert.equal(first.success.reservationNo, reservationNo);
  assert.deepEqual(second, first);
  assert.equal(api.model.charges, 1);
  assert.equal(api.model.mails.length, 1);

  // The other request can commit between the initial ID lookup and the calendar read.
  api.model.missReads = 1;
  assert.deepEqual(await api.createPointReservation(formOf()), first);

  // Price changes and unpublished products do not block receipt recovery.
  api.model.price += 10000;
  api.model.active = false;
  assert.deepEqual(await api.createPointReservation(formOf()), first);
  assert.equal(api.model.charges, 1);
  assert.equal(api.model.mails.length, 1);

  const lost = harness();
  lost.model.loseRpcResponse = true;
  assert.equal(
    (await lost.createPointReservation(formOf())).success,
    undefined,
  );
  assert.deepEqual(await lost.createPointReservation(formOf()), first);
  assert.equal(lost.model.charges, 1);
  assert.equal(lost.model.mails.length, 0);
});

test("insufficient points and known RPC failures return customer-safe messages", async () => {
  const api = harness();
  api.model.balance = price - 1;
  assert.match(
    (await api.createPointReservation(formOf())).message,
    /포인트가 부족/,
  );
  for (const [message, expected] of [
    ["POINT_PRODUCT_UNAVAILABLE", /상담사와 상품/],
    ["POINT_REQUEST_CONFLICT", /예약 정보가 달라요/],
    ["POINT_INVALID_INPUT", /날짜와 시간/],
    ["POINT_MEMBER_NOT_FOUND", /로그인/],
    ["unexpected database detail", /예약 중 문제가/],
  ]) {
    api.model.rpcErrors.push({ message });
    const result = await api.createPointReservation(formOf());
    assert.match(result.message, expected);
    assert.ok(!result.message.includes(message));
  }
  assert.equal(api.model.charges, 0);
  assert.deepEqual(api.model.mails, []);
});

test("changed data or another member cannot replay a booking; mail failure does not undo it", async () => {
  const api = harness();
  api.model.mailThrows = true;
  assert.ok((await api.createPointReservation(formOf())).success);
  assert.match(
    (await api.createPointReservation(formOf({ phone: "010-1111-2222" })))
      .message,
    /예약 정보가 달라요/,
  );
  api.model.user = { status: "ok", id: otherMemberId };
  assert.equal(
    (await api.createPointReservation(formOf({ userId: memberId }))).success,
    undefined,
  );
  api.model.user = { status: "ok", id: memberId };
  assert.ok((await api.createPointReservation(formOf())).success);
  assert.equal(api.model.charges, 1);
  assert.equal(api.model.mails.length, 1);
});
