import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const counselorId = "10000000-0000-4000-8000-0000000000aa";
const productId = "20000000-0000-4000-8000-0000000000bb";
const memberId = "22222222-2222-4222-8222-222222222222";
const orderId = "11111111-1111-4111-8111-111111111111";
const pendingNotifyId = "33333333-3333-4333-8333-333333333333";
const confirmedNotifyId = "44444444-4444-4444-8444-444444444444";
const requestKey = "30000000-0000-4000-8000-000000000001";
const reservationNo = "R-20261207-0001";
const orderNo = "O-20261207-0001";
const guestEmail = "guest@example.invalid";
const virtual = {
  BANK_TRANSFER_BANK_NAME: "가상은행",
  BANK_TRANSFER_ACCOUNT_NUMBER: "999-9999-999999",
  BANK_TRANSFER_ACCOUNT_HOLDER: "가상예금주",
};
const preparing = {
  status: "preparing",
  notice: "[입금 계좌 준비 중]",
};
const confirmedAccount = {
  status: "confirmed",
  bankName: virtual.BANK_TRANSFER_BANK_NAME,
  accountNumber: virtual.BANK_TRANSFER_ACCOUNT_NUMBER,
  holder: virtual.BANK_TRANSFER_ACCOUNT_HOLDER,
};
const envNames = Object.keys(virtual);

function read(file) {
  return readFileSync(new URL(`../${file}`, import.meta.url), "utf8").replace(
    /\r\n/g,
    "\n",
  );
}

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
        jsx: ts.JsxEmit.ReactJSX,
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
        if (name === "react/jsx-runtime") return require("react/jsx-runtime");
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

function useEnv(values) {
  for (const name of envNames) {
    const value = values[name];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}

function savedEnv() {
  return Object.fromEntries(envNames.map((name) => [name, process.env[name]]));
}

function textHasVirtual(value) {
  const text = JSON.stringify(value);
  return (
    text.includes(virtual.BANK_TRANSFER_ACCOUNT_NUMBER) ||
    text.includes(virtual.BANK_TRANSFER_BANK_NAME) ||
    text.includes(virtual.BANK_TRANSFER_ACCOUNT_HOLDER)
  );
}

function assertVirtual(account) {
  assert.deepEqual(account, confirmedAccount);
}

function assertPreparing(account) {
  assert.deepEqual(account, preparing);
}

function assertHidden(value) {
  assert.equal(textHasVirtual(value), false);
}

function renderAccount(account) {
  const view = loadTree("../components/payments/bank-transfer-account.tsx");
  return renderToStaticMarkup(
    React.createElement(view.BankTransferAccount, { account }),
  );
}

function reservationDb() {
  const inserts = [];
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
    if (query.table === "reservations" && query.insert) {
      inserts.push(structuredClone(query.insert));
      return {
        data: {
          reservation_no: reservationNo,
          product_name: query.insert.product_name,
          starts_at: query.insert.starts_at,
          ends_at: query.insert.ends_at,
          price: query.insert.price,
        },
        error: null,
      };
    }
    if (query.table === "reservations") return { data: [], error: null };
    return { data: null, error: { code: "XX000", message: query.table } };
  }
  return {
    inserts,
    createAdminClient() {
      return {
        from(table) {
          const query = { table, insert: null };
          const api = {
            select() {
              return api;
            },
            insert(payload) {
              query.insert = payload;
              return api;
            },
            eq() {
              return api;
            },
            in() {
              return api;
            },
            lt() {
              return api;
            },
            gt() {
              return api;
            },
            gte() {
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
    },
  };
}

function reservationRow(patch = {}) {
  return {
    reservation_no: reservationNo,
    status: "pending_payment",
    product_name: "테스트 상담 30분",
    minutes: 30,
    price: 30000,
    starts_at: "2026-12-20T03:00:00.000Z",
    ends_at: "2026-12-20T03:30:00.000Z",
    payment_method: "bank_transfer",
    cancel_reason: null,
    counselors: { name: "상담사 A" },
    ...patch,
  };
}

function lookupDb(row) {
  return {
    from() {
      const filters = [];
      const api = {
        select() {
          return api;
        },
        eq(column, value) {
          filters.push([column, value]);
          return api;
        },
        async maybeSingle() {
          const number = filters.find((item) => item[0] === "reservation_no");
          const email = filters.find((item) => item[0] === "customer_email");
          const matched =
            number?.[1] === row.reservation_no && email?.[1] === guestEmail;
          return { data: matched ? row : null, error: null };
        },
      };
      return api;
    },
  };
}

function notifyDb(rows) {
  return {
    from() {
      const filters = [];
      const api = {
        select() {
          return api;
        },
        eq(column, value) {
          filters.push([column, value]);
          return api;
        },
        async maybeSingle() {
          const id = filters.find((item) => item[0] === "id")?.[1];
          return { data: rows[id] ?? null, error: null };
        },
      };
      return api;
    },
  };
}

function orderDb(status) {
  return {
    from() {
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({ data: null, error: null }),
        in: async () => ({
          data: [{ requires_shipping: true }],
          error: null,
        }),
      };
      return query;
    },
    async rpc() {
      return {
        data: [
          {
            order_number: orderNo,
            subtotal_amount: "24000",
            shipping_fee_amount: "0",
            total_amount: "24000",
            order_status: status,
            replayed: false,
          },
        ],
        error: null,
      };
    },
  };
}

function orderForm() {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    requestKey,
    items: JSON.stringify([{ id: productId, quantity: 2 }]),
    name: "주문자",
    phone: "010-1234-5678",
    email: guestEmail,
    postalCode: "41911",
    addressLine1: "대구광역시 중구 테스트로 1",
    addressLine2: "테스트 101호",
    privacyConsent: "on",
  }))
    form.set(key, value);
  return form;
}

function memberDb(state) {
  return {
    from() {
      const api = {
        select(columns) {
          api.detail = columns.includes("postal_code");
          return api;
        },
        eq() {
          return api;
        },
        order() {
          return api;
        },
        maybeSingle() {
          return Promise.resolve({ data: state.detail, error: null });
        },
        returns() {
          return Promise.resolve({ data: [state.list], error: null });
        },
      };
      return api;
    },
  };
}

function summaryRow() {
  return {
    id: orderId,
    user_id: memberId,
    order_no: orderNo,
    created_at: "2026-12-07T00:01:00.000Z",
    status: "pending_payment",
    payment_method: "bank_transfer",
    subtotal: "12000",
    shipping_fee: "0",
    total: "12000",
    order_items: [{ line_no: 1, product_name: "테스트 카드", quantity: 2 }],
  };
}

function detailRow(patch) {
  return {
    id: orderId,
    user_id: memberId,
    order_no: orderNo,
    created_at: "2026-12-07T00:01:00.000Z",
    status: "pending_payment",
    payment_method: "bank_transfer",
    postal_code: "41911",
    address_line1: "대구광역시 중구 테스트로 1",
    address_line2: null,
    subtotal: "12000",
    shipping_fee: "0",
    total: "12000",
    tracking_number: null,
    order_items: [
      {
        line_no: 1,
        product_name: "테스트 카드",
        unit_price: "12000",
        quantity: 1,
        line_total: "12000",
      },
    ],
    ...patch,
  };
}

function lookupForm(number = reservationNo) {
  const form = new FormData();
  form.set("reservationNo", number);
  form.set("email", guestEmail);
  return form;
}

test("가상 계좌는 입금 안내 응답에만 있고 없으면 준비 중으로 남는다", async () => {
  assert.doesNotMatch(read("lib/booking-config.ts"), /bank|process\.env/);
  assert.equal(
    Object.hasOwn(loadTree("../lib/booking-config.ts").bookingConfig, "bank"),
    false,
  );
  assert.doesNotMatch(read("lib/bank-transfer-config.ts"), /process\.env/);
  assert.doesNotMatch(read("lib/bank-transfer-config.ts"), /[0-9]{8}/);
  assert.match(read("lib/payments/bank-account.ts"), /import "server-only"/);
  assert.doesNotMatch(
    read("lib/payments/bank-account.ts"),
    /NEXT_PUBLIC_|가상은행|999-9999-999999/,
  );
  for (const file of [
    "components/payments/bank-transfer-account.tsx",
    "components/booking/booking-form.tsx",
    "components/booking/booking-complete.tsx",
    "components/booking-lookup/reservation-result.tsx",
    "components/orders/order-complete.tsx",
    "components/member-auth/order-detail.tsx",
    "lib/orders/lookup/actions.ts",
  ])
    assert.doesNotMatch(read(file), /payments\/bank-account/, file);
  assert.match(
    read("components/booking/booking-complete.tsx"),
    /account=\{reservation\.bank\}/,
  );
  assert.match(
    read("components/booking-lookup/reservation-result.tsx"),
    /account=\{result\.bank\}/,
  );
  assert.match(
    read("components/orders/order-complete.tsx"),
    /account=\{order\.bank\}/,
  );
  assert.match(
    read("components/member-auth/order-detail.tsx"),
    /account=\{order\.bank\}/,
  );
  assert.match(
    read("components/orders/order-complete.tsx"),
    /order\.status === "pending_payment"/,
  );

  const { readBankTransferAccount } = loadTree(
    "../lib/payments/bank-account.ts",
  );
  assertVirtual(readBankTransferAccount(virtual));
  assertPreparing(readBankTransferAccount({}));
  assertPreparing(
    readBankTransferAccount({
      BANK_TRANSFER_BANK_NAME: virtual.BANK_TRANSFER_BANK_NAME,
    }),
  );
  assertPreparing(
    readBankTransferAccount({
      ...virtual,
      BANK_TRANSFER_ACCOUNT_NUMBER: "12-34",
    }),
  );
  assertPreparing(
    readBankTransferAccount({
      ...virtual,
      BANK_TRANSFER_ACCOUNT_HOLDER: "가상\n예금주",
    }),
  );
  assertVirtual(
    readBankTransferAccount({
      BANK_TRANSFER_BANK_NAME: "  가상은행  ",
      BANK_TRANSFER_ACCOUNT_NUMBER: " 999-9999-999999 ",
      BANK_TRANSFER_ACCOUNT_HOLDER: " 가상예금주 ",
    }),
  );
  const shown = renderAccount(confirmedAccount);
  assert.match(shown, /가상은행 999-9999-999999/);
  assert.match(shown, /예금주: 가상예금주/);
  assert.doesNotMatch(shown, /입금 계좌 준비 중/);
  const hidden = renderAccount(preparing);
  assert.match(hidden, /\[입금 계좌 준비 중\]/);
  assert.equal(textHasVirtual(hidden), false);

  const previous = savedEnv();
  const previousNotify = process.env.NOTIFY_LINK_SECRET;
  try {
    process.env.NOTIFY_LINK_SECRET = "bank-transfer-notify-fixture";
    const { bookingDates, calculateSlots } = loadTree("../lib/booking-time.ts");
    const startsAt = bookingDates(new Date())
      .flatMap((date) => calculateSlots(date, 30, []))
      .find((slot) => slot.available)?.startsAt;
    assert.ok(startsAt);
    const db = reservationDb();
    const { createReservation } = loadTree("../lib/reservations/actions.ts", {
      "@/lib/email/notify-admin": { scheduleAdminNotice() {} },
      "@/lib/supabase/admin": { createAdminClient: db.createAdminClient },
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
    const lookupLimit = {
      readWithLookupLimit: (_kind, _number, read) => read(),
    };
    const { lookupReservation } = loadTree(
      "../lib/reservations/lookup/actions.ts",
      {
        "@/lib/lookup-limit": lookupLimit,
        "@/lib/supabase/admin": {
          createAdminClient: () => lookupDb(reservationRow()),
        },
      },
    );
    const { createNotifyToken } = loadTree("../lib/notify-link/token.ts");
    const notifyRows = {
      [pendingNotifyId]: {
        ...reservationRow(),
        reservation_no: "R-20261207-0002",
      },
      [confirmedNotifyId]: reservationRow({
        reservation_no: "R-20261207-0003",
        status: "confirmed",
      }),
    };
    const { readNotifyReservation } = loadTree("../lib/notify-link/lookup.ts", {
      "@/lib/supabase/admin": { createAdminClient: () => notifyDb(notifyRows) },
    });
    const { createOrder } = loadTree("../lib/orders/actions.ts", {
      "@/lib/email/notify-admin": { scheduleAdminNotice() {} },
      "@/lib/supabase/public": { createPublicClient: () => orderDb() },
      "@/lib/supabase/admin": {
        createAdminClient: () => orderDb("pending_payment"),
      },
      "@/lib/supabase/server": {
        async createClient() {
          return {
            auth: {
              async getClaims() {
                return { data: null, error: null };
              },
            },
          };
        },
      },
    });
    const paidOrders = loadTree("../lib/orders/actions.ts", {
      "@/lib/email/notify-admin": { scheduleAdminNotice() {} },
      "@/lib/supabase/public": { createPublicClient: () => orderDb() },
      "@/lib/supabase/admin": {
        createAdminClient: () => orderDb("payment_confirmed"),
      },
      "@/lib/supabase/server": {
        async createClient() {
          return {
            auth: {
              async getClaims() {
                return { data: null, error: null };
              },
            },
          };
        },
      },
    });
    const memberState = {
      list: summaryRow(),
      detail: detailRow(),
    };
    const member = loadTree("../lib/member-auth/orders.ts", {
      "@/lib/supabase/server": {
        createClient: async () => ({
          from: () => memberDb(memberState).from(),
        }),
      },
    });
    const cardLookup = loadTree("../lib/reservations/lookup/actions.ts", {
      "@/lib/lookup-limit": lookupLimit,
      "@/lib/supabase/admin": {
        createAdminClient: () =>
          lookupDb(reservationRow({ payment_method: "card" })),
      },
    });
    const confirmedLookup = loadTree("../lib/reservations/lookup/actions.ts", {
      "@/lib/lookup-limit": lookupLimit,
      "@/lib/supabase/admin": {
        createAdminClient: () =>
          lookupDb(reservationRow({ status: "confirmed" })),
      },
    });

    useEnv(virtual);
    const form = new FormData();
    for (const [key, value] of Object.entries({
      counselorSlug: "counselor-a",
      productId,
      displayedPrice: "30000",
      startsAt,
      paymentMethod: "bank_transfer",
      name: "테스트",
      phone: "010-1234-5678",
      email: guestEmail,
      depositor: "테스트",
      refundConsent: "on",
      privacyConsent: "on",
      elapsedMs: "10000",
    }))
      form.set(key, value);
    const created = await createReservation({}, form);
    assertVirtual(created.success.bank);
    assertHidden(db.inserts);

    const lookedUp = await lookupReservation(lookupForm());
    assertVirtual(lookedUp.result.bank);
    const card = await cardLookup.lookupReservation(lookupForm());
    assert.equal(Object.hasOwn(card.result, "bank"), false);
    assertHidden(card);
    const confirmed = await confirmedLookup.lookupReservation(lookupForm());
    assert.equal(confirmed.result.status, "confirmed");
    assert.equal(Object.hasOwn(confirmed.result, "bank"), false);
    assertHidden(confirmed);

    const pendingToken = createNotifyToken({
      kind: "reservation",
      id: pendingNotifyId,
    });
    const confirmedToken = createNotifyToken({
      kind: "reservation",
      id: confirmedNotifyId,
    });
    const pendingNotice = await readNotifyReservation(pendingToken);
    assertVirtual(pendingNotice.bank);
    const confirmedNotice = await readNotifyReservation(confirmedToken);
    assert.equal(Object.hasOwn(confirmedNotice, "bank"), false);
    assertHidden(confirmedNotice);

    const ordered = await createOrder({}, orderForm());
    assert.equal(ordered.success.status, "pending_payment");
    assertVirtual(ordered.success.bank);
    const paid = await paidOrders.createOrder({}, orderForm());
    assert.equal(paid.success.status, "payment_confirmed");
    assert.equal(Object.hasOwn(paid.success, "bank"), false);
    assertHidden(paid);

    const orders = await member.getMemberOrders(memberId);
    assert.equal(orders.length, 1);
    assert.equal(Object.hasOwn(orders[0], "bank"), false);
    assertHidden(orders);
    const pendingOrder = await member.getMemberOrder(memberId, orderNo);
    assertVirtual(pendingOrder.bank);
    for (const payment_method of ["kcp_test", "kcp_live"]) {
      memberState.detail = detailRow({ payment_method });
      const pendingCard = await member.getMemberOrder(memberId, orderNo);
      assert.equal(pendingCard.paymentMethod, "card");
      assert.equal(Object.hasOwn(pendingCard, "bank"), false);
      assertHidden(pendingCard);
    }
    memberState.detail = detailRow({
      status: "shipping",
      tracking_number: "TRACK-1234",
    });
    const shipped = await member.getMemberOrder(memberId, orderNo);
    assert.equal(shipped.status, "shipping");
    assert.equal(Object.hasOwn(shipped, "bank"), false);
    assertHidden(shipped);

    useEnv({});
    const missingCreated = await createReservation({}, form);
    assertPreparing(missingCreated.success.bank);
    assertHidden(missingCreated);
    const missingLookup = await lookupReservation(lookupForm());
    assertPreparing(missingLookup.result.bank);
    assert.match(renderAccount(missingLookup.result.bank), /입금 계좌 준비 중/);
    const missingOrder = await createOrder({}, orderForm());
    assertPreparing(missingOrder.success.bank);
    assertHidden(missingOrder);
    memberState.detail = detailRow();
    const missingMember = await member.getMemberOrder(memberId, orderNo);
    assertPreparing(missingMember.bank);
    assertHidden(missingMember);
    useEnv({
      BANK_TRANSFER_BANK_NAME: virtual.BANK_TRANSFER_BANK_NAME,
    });
    const partial = await lookupReservation(lookupForm());
    assertPreparing(partial.result.bank);
    assertHidden(partial);
  } finally {
    useEnv(previous);
    if (previousNotify === undefined) delete process.env.NOTIFY_LINK_SECRET;
    else process.env.NOTIFY_LINK_SECRET = previousNotify;
  }
});
