import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const require = createRequire(import.meta.url);
const loaders = new Map();
const key = "test-kcp-checkout-signing-key-not-a-secret";
const env = { KCP_ENV: "test", NODE_ENV: "test", SAJU_ACCESS_SECRET: key };
const id = "40000000-0000-4000-8000-000000000001";
const otherId = "40000000-0000-4000-8000-000000000002";
const ownerId = "40000000-0000-4000-8000-000000000003";
const receiptNumber = "O-20261218-0001";
const reservationNumber = "R-20261218-0001";
const pendingMessage = "결제를 확인하는 중이에요. 잠시 뒤 다시 확인해 주세요.";

function load(path, imports = {}, environment = env) {
  if (!loaders.has(path)) {
    const source = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    });
    loaders.set(
      path,
      new Function("require", "exports", "process", outputText),
    );
  }
  const exports = {};
  loaders.get(path)(
    (name) => (Object.hasOwn(imports, name) ? imports[name] : require(name)),
    exports,
    { env: environment },
  );
  return exports;
}

const tokenApi = load("lib/notify-link/token.ts", { "server-only": {} });
const paymentId = load("components/ai-saju/pay/payment-id.ts");

function fixture(kind, { cookie, member, row = {}, environment = env } = {}) {
  const shop = kind === "shop";
  const orderNo = `${shop ? "s" : "b"}${id.replaceAll("-", "")}`;
  const state = {
    user_id: null,
    status: "pending_payment",
    payment_method: "kcp_test",
    kcp_order_no: orderNo,
    order_no: receiptNumber,
    total: 15000,
    subtotal: 12000,
    shipping_fee: 3000,
    requires_shipping: true,
    price: 30000,
    product_name: "모형 상담",
    kcp_hold_until: "2099-12-20T03:00:00.000Z",
    reservation_no: reservationNumber,
    starts_at: "2026-12-20T03:00:00.000Z",
    ends_at: "2026-12-20T03:30:00.000Z",
    kcp_tno: null,
    counselors: { name: "상담사 A" },
    ...row,
  };
  const calls = { db: [], registers: [], abandons: [], sets: [] };
  const abandon = async (input) => {
    calls.abandons.push(input);
    return true;
  };
  const auth = {
    createClient: async () => ({
      auth: {
        getClaims: async () => ({
          data: member ? { claims: { sub: member } } : null,
          error: null,
        }),
      },
    }),
  };
  const access = load(
    "lib/payments/kcp-checkout-access.ts",
    {
      "server-only": {},
      "next/headers": {
        cookies: async () => ({
          get(name) {
            assert.equal(name, `${kind}_kcp_checkout`);
            return cookie ? { value: cookie } : undefined;
          },
          set(name, value, options) {
            calls.sets.push({ name, value, options });
          },
        }),
      },
      "@/lib/notify-link/token": tokenApi,
      "@/lib/supabase/server": auth,
    },
    environment,
  );
  const checkout = load(
    shop ? "lib/orders/kcp-checkout.ts" : "lib/reservations/kcp-checkout.ts",
    {
      "@/lib/payments/kcp-checkout-access": access,
      "@/components/ai-saju/pay/payment-id": paymentId,
      "@/lib/payments/kcp": {
        registerKcpLitePay: async (registration) => {
          calls.registers.push(registration);
          return {
            ok: true,
            payUrl: "https://payment.example.invalid",
            approvalKey: "test-approval",
          };
        },
      },
      "@/lib/site-origin": {
        productionOrigin: "https://checkout.example.invalid",
        publicAbsoluteOrigin: () => null,
      },
      "@/lib/supabase/admin": {
        createAdminClient: () => ({
          from(table) {
            calls.db.push(table);
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: state, error: null }),
                  order: async () => ({ data: [], error: null }),
                }),
              }),
            };
          },
        }),
      },
      "./kcp-order": {},
      "./kcp-confirm": { abandonShopKcpOrder: abandon },
      "@/lib/reservations/kcp-reservation": {
        configuredKcpReservationMethod: () => "kcp_test",
        abandonKcpReservation: abandon,
      },
    },
    environment,
  );
  return {
    ...access,
    calls,
    orderNo,
    start: () =>
      shop
        ? checkout.startShopKcpCheckout({ orderId: id, device: "web" })
        : checkout.startBookingKcpCheckout({
            reservationId: id,
            device: "web",
          }),
    read: (result) =>
      shop
        ? checkout.readShopKcpPayReturn({
            order: id,
            result,
            code: "cancelled",
          })
        : checkout.readBookingKcpReturn({
            orderId: id,
            result,
            code: "cancelled",
          }),
  };
}

function token(kind, target = id, expired = false) {
  return tokenApi.signTimedToken(
    { kind, id: target, ttlMs: 60_000, now: expired ? 0 : Date.now() },
    key,
  );
}

function details(view) {
  return view.receipt?.orderNo ?? view.reservation?.reservationNumber ?? null;
}

function outcome(view) {
  return view.result ?? view.outcome;
}

for (const [kind, number, maxAge, path] of [
  ["shop", receiptNumber, 900, "/shop"],
  ["booking", reservationNumber, 1200, "/"],
]) {
  const otherKind = kind === "shop" ? "booking" : "shop";
  for (const [label, cookie] of [
    ["쿠키 없음", undefined],
    ["서명 없는 UUID", id],
    ["다른 대상에 서명", token(kind, otherId)],
    ["다른 종류에 서명", token(otherKind)],
    ["만료된 서명", token(kind, id, true)],
  ]) {
    test(`${kind}: ${label}이면 상세·포기·비회원 결제 시작을 허용하지 않는다`, async () => {
      const { read, start, calls } = fixture(kind, { cookie });
      assert.equal(details(await read("failed")), null);
      assert.equal(details(await read("paid")), null);
      assert.deepEqual(calls.abandons, []);
      assert.deepEqual(calls.db, []);
      assert.equal((await start()).ok, false);
      assert.deepEqual(calls.registers, []);
    });
  }

  test(`${kind}: 정상 서명은 비회원 결제 시작·상세·포기를 허용한다`, async () => {
    const { read, start, calls, orderNo } = fixture(kind, {
      cookie: token(kind),
    });
    const issuedAfter = Date.now();
    assert.equal((await start()).fields.shop_user_id, orderNo);
    const [set] = calls.sets;
    assert.equal(set.name, `${kind}_kcp_checkout`);
    assert.deepEqual(set.options, {
      httpOnly: true,
      sameSite: "lax",
      secure: false,
      path,
      maxAge,
    });
    const payload = JSON.parse(
      Buffer.from(set.value.split(".")[0], "base64url"),
    );
    assert.deepEqual(Object.keys(payload).sort(), ["exp", "id", "kind", "v"]);
    assert.equal(payload.kind, kind);
    assert.equal(payload.id, id);
    assert.ok(payload.exp >= issuedAfter + maxAge * 1000);
    assert.ok(payload.exp <= Date.now() + maxAge * 1000);
    assert.deepEqual(
      tokenApi.verifyTimedToken(set.value, kind, key, payload.exp - 1),
      { id },
    );
    assert.equal(
      tokenApi.verifyTimedToken(set.value, kind, key, payload.exp),
      null,
    );
    const view = await read("failed");
    assert.equal(details(view), number);
    assert.equal(outcome(view), "failed");
    assert.deepEqual(calls.abandons, [{ orderNo }]);
  });

  test(`${kind}: 함수에 서명 키가 없으면 쿠키는 승인하지 않는다`, async () => {
    const { read, start, calls } = fixture(kind, {
      cookie: token(kind),
      environment: { ...env, SAJU_ACCESS_SECRET: undefined },
    });
    assert.equal(details(await read("failed")), null);
    assert.equal((await start()).ok, false);
    assert.deepEqual(calls.abandons, []);
    assert.deepEqual(calls.registers, []);
  });

  test(`${kind}: 회원 본인은 서명 없이도 상세·결제 시작이 가능하지만 포기는 서명이 필요하다`, async () => {
    const row = { user_id: ownerId };
    const owner = fixture(kind, { row, member: ownerId });
    const view = await owner.read("failed");
    assert.equal(details(view), number);
    assert.equal(outcome(view), "pending");
    assert.deepEqual(owner.calls.abandons, []);
    const checkout = await owner.start();
    assert.equal(checkout.fields.shop_user_id, owner.orderNo);
    assert.equal(JSON.stringify(checkout).includes(ownerId), false);

    const signedOwner = fixture(kind, {
      row,
      member: ownerId,
      cookie: token(kind),
    });
    assert.equal(outcome(await signedOwner.read("failed")), "failed");
    assert.deepEqual(signedOwner.calls.abandons, [
      { orderNo: signedOwner.orderNo },
    ]);
  });

  test(`${kind}: 남의 회원 결제는 정상 서명이 있어도 시작할 수 없다`, async () => {
    const { read, start, calls } = fixture(kind, {
      member: otherId,
      row: { user_id: ownerId },
    });
    assert.equal(details(await read("failed")), null);
    assert.deepEqual(calls.abandons, []);
    assert.equal((await start()).ok, false);

    const signed = fixture(kind, {
      member: otherId,
      row: { user_id: ownerId },
      cookie: token(kind),
    });
    assert.equal((await signed.start()).ok, false);
    assert.deepEqual(signed.calls.registers, []);
    assert.deepEqual(calls.registers, []);
  });

  test(`${kind}: 확정된 DB 상태는 주소의 실패 표시보다 우선한다`, async () => {
    const { read, calls } = fixture(kind, {
      cookie: token(kind),
      row: {
        status: kind === "shop" ? "payment_confirmed" : "confirmed",
        kcp_tno: "10000000000001",
      },
    });
    assert.equal(outcome(await read("failed")), "paid");
    assert.equal(outcome(await read(undefined)), "paid");
    assert.deepEqual(calls.abandons, []);
  });
}

test("DB가 대기 중이면 paid URL에서도 두 화면에 확정 제목이 렌더링되지 않는다", async () => {
  const childrenOnly = ({ children }) => children;
  const imports = {
    "next/link": childrenOnly,
    "@/components/payments/bank-transfer-account": {},
    "@/components/ui/button": { Button: childrenOnly },
    "@/components/ai-saju/pay/payment-id": paymentId,
    "@/lib/booking-config": {},
    "@/lib/booking-time": { reservationTimeLabel: () => "모형 시간" },
    "@/lib/counselors/rules": { counselorHeading: (name) => name },
    "@/lib/site-config": {},
    "@/lib/products/rules": { formatWon: String },
    "@/lib/orders/rules": {},
  };
  const { ShopKcpPayReturn } = load(
    "components/orders/order-complete.tsx",
    imports,
  );
  const { BookingKcpReturn } = load(
    "components/booking/booking-complete.tsx",
    imports,
  );
  for (const [kind, Component] of [
    ["shop", ShopKcpPayReturn],
    ["booking", BookingKcpReturn],
  ]) {
    const { read } = fixture(kind, { cookie: token(kind) });
    const view = await read("paid");
    assert.equal(outcome(view), "pending");
    const html = renderToStaticMarkup(createElement(Component, { view }));
    assert.match(html, /<h1[^>]*>결제 확인<\/h1>/);
    assert.ok(html.includes(pendingMessage));
    assert.doesNotMatch(html, /결제가 완료되었어요|예약이 확정되었어요/);
  }
});

test("거래번호가 없는 예약에는 확정 표시를 하지 않는다", async () => {
  const { read } = fixture("booking", {
    cookie: token("booking"),
    row: { status: "confirmed", kcp_tno: null },
  });
  assert.notEqual(outcome(await read("paid")), "paid");
});
