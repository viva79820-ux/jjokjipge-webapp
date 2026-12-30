import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const { Suspense } = require("react");
const jsxRuntime = require("react/jsx-runtime");
const { renderToStaticMarkup } = require("react-dom/server");
const { createClient } = require("@supabase/supabase-js");
const compiled = new Map();
const memberId = "22222222-2222-4222-8222-222222222222";
const otherId = "33333333-3333-4333-8333-333333333333";
const refund = "충전 포인트를 먼저 환불받은 뒤 탈퇴해 주세요.";
const pendingRefund =
  "진행 중인 충전 환불이 있어요. 환불금을 받은 뒤 탈퇴해 주세요.";
const pendingOrder =
  "입금 대기 중인 충전 주문이 있어요. 이미 입금했다면 탈퇴하지 말고 먼저 문의해 주세요. 탈퇴하면 포인트를 받을 수 없어요.";
const confirmation = "아직 입금하지 않았어요.";
const forfeiture = "탈퇴하면 남은 무료 포인트는 사라지고 돌려드리지 않아요.";
const readFailure =
  "포인트 잔액을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.";
const chargeFailure =
  "충전 주문과 환불 내역을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.";

function load(path, imports = {}) {
  if (!compiled.has(path)) {
    const source = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    });
    compiled.set(path, new Function("require", "exports", outputText));
  }
  const exports = {};
  compiled.get(path)((name) => {
    if (name === "react/jsx-runtime") return jsxRuntime;
    assert.ok(Object.hasOwn(imports, name), `예상하지 못한 모듈: ${name}`);
    return imports[name];
  }, exports);
  return exports;
}

const { siteConfig } = load("lib/site-config.ts");

function fixture({ enabled = true, signedIn = true, paid = 0, free = 0 } = {}) {
  const calls = [];
  let result;
  const points = { paid, free, fail: false };
  const orders = [];
  const refunds = [];
  const errors = {};
  const member = { id: memberId, email: "member@example.invalid" };
  const session = {
    async getMember() {
      calls.push(["page session"]);
      return signedIn ? member : null;
    },
    async getConfirmedUser() {
      calls.push(["action session"]);
      return signedIn ? { status: "ok", ...member } : { status: "unavailable" };
    },
  };
  const flags = { isPointsEnabled: () => enabled };
  const pointRead = load("lib/points/member.ts", {
    "server-only": {},
    "@/lib/supabase/admin": {
      createAdminClient: () => ({
        async rpc(name, args) {
          calls.push([name, args]);
          return points.fail
            ? { data: null, error: { code: "MOCK_FAILURE" } }
            : {
                error: null,
                data: [
                  {
                    paid_balance: points.paid,
                    free_balance: points.free,
                    expiring_amount: 0,
                  },
                ],
              };
        },
      }),
    },
  });
  const chargeRead = load("lib/points/withdraw-check.ts", {
    "server-only": {},
    "@/lib/supabase/admin": {
      createAdminClient: () =>
        createClient("http://127.0.0.1:1", "fixture-admin", {
          auth: { persistSession: false },
          global: {
            async fetch(input, init) {
              const { pathname, searchParams } = new URL(input);
              const isRefund = pathname === "/rest/v1/point_charge_refunds";
              const kind = isRefund ? "refunds" : "orders";
              const owner = searchParams.get(
                isRefund ? "point_charge_orders.user_id" : "user_id",
              );
              calls.push([kind, owner]);
              assert.equal(init.method, "GET");
              assert.equal(pathname, `/rest/v1/point_charge_${kind}`);
              assert.equal(
                searchParams.get("select"),
                isRefund ? "id,point_charge_orders!inner()" : "id",
              );
              assert.equal(searchParams.get("limit"), "1");
              const status = searchParams.get(
                isRefund ? "status" : "payment_status",
              );
              assert.equal(status, "eq.pending");
              if (errors[kind]) {
                return Response.json({ code: errors[kind] }, { status: 400 });
              }
              const matching = isRefund
                ? refunds.filter(
                    (row) =>
                      `eq.${row.status}` === status &&
                      orders.some(
                        (order) =>
                          order.id === row.orderId &&
                          `eq.${order.userId}` === owner,
                      ),
                  )
                : orders.filter(
                    (row) =>
                      `eq.${row.paymentStatus}` === status &&
                      `eq.${row.userId}` === owner,
                  );
              return Response.json(
                matching.slice(0, 1).map(({ id }) => ({ id })),
              );
            },
          },
        }),
    },
  });
  const navigation = {
    redirect(path) {
      throw new Error(path);
    },
    unstable_rethrow() {},
  };
  const account = load("lib/member-auth/account.ts", {
    "next/cache": {
      revalidatePath(...args) {
        calls.push(["revalidate", ...args]);
      },
    },
    "next/navigation": navigation,
    "@/lib/points/feature": flags,
    "@/lib/points/member": pointRead,
    "@/lib/points/withdraw-check": chargeRead,
    "@/lib/supabase/server": {
      async createClient() {
        return {
          async rpc(...args) {
            calls.push(args);
            return { error: null };
          },
          auth: {
            async signOut(options) {
              calls.push(["signOut", options]);
              return { error: null };
            },
          },
        };
      },
    },
    "./errors": {
      logAuthFailure(error) {
        assert.fail(error);
      },
      messages: { session: "다시 로그인해 주세요." },
    },
    "./session": session,
    "./validation": {},
  });
  const form = load("components/member-auth/withdraw-form.tsx", {
    react: {
      useActionState: (_action, initial) => [
        result ?? initial,
        () => {},
        false,
      ],
      useEffect() {},
      useRef: () => ({ current: null }),
      useState: (initial) => [initial, () => {}],
    },
    "@/components/ui/button": {
      Button: ({ href, ...props }) =>
        jsxRuntime.jsx(href ? "a" : "button", { href, ...props }),
    },
    "@/lib/member-auth/account": account,
    "@/lib/site-config": { siteConfig },
    "./styles": { alertClass: "test-alert" },
  });
  const page = load("app/(site)/mypage/withdraw/page.tsx", {
    react: { Suspense },
    "next/server": { connection: async () => {} },
    "next/navigation": navigation,
    "@/components/member-auth/withdraw-form": form,
    "@/lib/member-auth/session": session,
    "@/lib/points/feature": flags,
    "@/lib/points/member": pointRead,
    "@/lib/points/withdraw-check": chargeRead,
    "@/lib/site-config": { siteConfig },
  });
  return {
    calls,
    points,
    orders,
    refunds,
    errors,
    open: () => page.default().props.children.props.children.type(),
    async submit(...noDeposit) {
      const data = new FormData();
      data.set("confirm", "withdraw");
      data.set("user_id", otherId);
      for (const value of noDeposit) data.append("noDeposit", value);
      result = await account.withdrawAccount({}, data);
      return result;
    },
  };
}

const summaryRead = ["get_point_summary", { p_user_id: memberId }];
const memberReads = [
  summaryRead,
  ["refunds", `eq.${memberId}`],
  ["orders", `eq.${memberId}`],
];
const noCharges = { pendingRefund: false, pendingOrder: false };
const allowed = [
  ["delete_own_account"],
  ["signOut", { scope: "local" }],
  ["revalidate", "/", "layout"],
];
const disabled = /<button[^>]*\bdisabled=""/;

for (const [label, enabled, paid, free] of [
  ["스위치 꺼짐", false, 3000, 1000],
  ["포인트 없음", true, 0, 0],
  ["무료만", true, 0, 1000],
  ["충전만", true, 3000, 0],
  ["무료와 충전 모두", true, 3000, 1000],
]) {
  test(`${label}: 잔액 표시와 탈퇴 가능 여부`, async () => {
    const f = fixture({ enabled, paid, free });
    const page = await f.open();
    const html = renderToStaticMarkup(page);
    const mustRefund = enabled && paid > 0;
    const showFree = enabled && free > 0;
    assert.equal(disabled.test(html), mustRefund);
    assert.equal(html.includes("남은 충전 포인트: 3,000포인트"), mustRefund);
    assert.equal(html.includes(refund), mustRefund);
    assert.equal(html.includes(siteConfig.phone), mustRefund);
    assert.equal(html.includes("남은 무료 포인트: 1,000포인트"), showFree);
    assert.equal(html.includes(forfeiture), showFree);

    if (mustRefund) {
      assert.deepEqual(await f.submit(), {
        points: { paidBalance: paid, freeBalance: free },
        charges: noCharges,
      });
    } else {
      await assert.rejects(() => f.submit(), /\/login\?notice=withdrawn/);
    }
    const reads = enabled ? memberReads : [];
    assert.deepEqual(f.calls, [
      ["page session"],
      ...reads,
      ["action session"],
      ...reads,
      ...(mustRefund ? [] : allowed),
    ]);
  });
}

test("조회에 실패하면 처음부터 막고, 제출 중 실패하면 재시도할 수 있다", async () => {
  const f = fixture();
  f.points.fail = true;
  const initialFailure = renderToStaticMarkup(await f.open());
  assert.match(initialFailure, disabled);
  assert.ok(initialFailure.includes(readFailure));

  f.points.fail = false;
  const openPage = await f.open();
  f.points.fail = true;
  assert.deepEqual(await f.submit(), {
    points: "unavailable",
    charges: noCharges,
  });
  const failedSubmit = renderToStaticMarkup(openPage);
  assert.doesNotMatch(failedSubmit, disabled);
  assert.ok(failedSubmit.includes(readFailure));
  assert.equal(
    f.calls.some(([name]) => name === "delete_own_account"),
    false,
  );
  f.points.fail = false;
  await assert.rejects(() => f.submit(), /\/login\?notice=withdrawn/);
  assert.deepEqual(f.calls.slice(-3), allowed);
});

test("열어 둔 화면에 충전 포인트가 생기면 새 잔액으로 환불 안내를 보여 준다", async () => {
  const f = fixture({ free: 500 });
  const openPage = await f.open();
  assert.doesNotMatch(renderToStaticMarkup(openPage), disabled);
  f.points.paid = 7000;
  f.points.free = 1200;
  await f.submit();
  const html = renderToStaticMarkup(openPage);
  assert.match(html, disabled);
  assert.ok(html.includes("남은 충전 포인트: 7,000포인트"));
  assert.ok(html.includes("남은 무료 포인트: 1,200포인트"));
  assert.ok(html.includes(refund));
  assert.ok(html.includes(siteConfig.phone));
  assert.deepEqual(f.calls, [
    ["page session"],
    ...memberReads,
    ["action session"],
    ...memberReads,
  ]);
});

test("화면을 연 뒤 무료 포인트만 바뀌면 탈퇴를 막지 않는다", async () => {
  const f = fixture({ free: 500 });
  await f.open();
  f.points.free = 1200;
  await assert.rejects(() => f.submit(), /\/login\?notice=withdrawn/);
  assert.deepEqual(f.calls, [
    ["page session"],
    ...memberReads,
    ["action session"],
    ...memberReads,
    ...allowed,
  ]);
});

test("비로그인은 화면과 액션에서 모두 포인트 조회나 삭제를 하지 않는다", async () => {
  const f = fixture({ signedIn: false, paid: 3000 });
  await assert.rejects(() => f.open(), { message: "/login" });
  assert.deepEqual(await f.submit(), { message: "다시 로그인해 주세요." });
  assert.deepEqual(f.calls, [["page session"], ["action session"]]);
});

function addOrder(f, paymentStatus = "pending", userId = memberId) {
  const id = `order-${f.orders.length}`;
  f.orders.push({ id, userId, paymentStatus });
  return id;
}

function addRefund(f, status = "pending", userId = memberId) {
  const orderId = addOrder(f, "paid", userId);
  f.refunds.push({ id: `refund-${f.refunds.length}`, orderId, status });
}

function assertNotDeleted(f) {
  assert.ok(!f.calls.some(([name]) => name === "delete_own_account"));
}

test("포인트가 꺼져 있으면 대기 주문과 환불이 있어도 읽지 않는다", async () => {
  const f = fixture({ enabled: false });
  addOrder(f);
  addRefund(f);
  const html = renderToStaticMarkup(await f.open());
  assert.ok(!html.includes(pendingOrder) && !html.includes(pendingRefund));
  await assert.rejects(() => f.submit(), /\/login\?notice=withdrawn/);
  assert.deepEqual(f.calls, [["page session"], ["action session"], ...allowed]);
});

test("환불 중이면 체크를 제출해도 탈퇴를 막는다", async () => {
  const f = fixture();
  addRefund(f);
  const html = renderToStaticMarkup(await f.open());
  assert.match(html, disabled);
  assert.ok(html.includes(pendingRefund));
  assert.ok(html.includes(`환불 문의: ${siteConfig.phone}`));
  assert.ok(!html.includes(confirmation));
  assert.deepEqual((await f.submit("confirmed")).charges, {
    pendingRefund: true,
    pendingOrder: false,
  });
  assertNotDeleted(f);
});

test("입금 대기는 정확한 미입금 확인을 한 번 보낸 경우에만 탈퇴한다", async () => {
  const f = fixture();
  addOrder(f);
  const html = renderToStaticMarkup(await f.open());
  assert.match(html, disabled);
  assert.ok(html.includes(pendingOrder));
  assert.ok(html.includes(confirmation));
  assert.match(html, /type="checkbox"[^>]*name="noDeposit"/);
  for (const input of [[], ["on"], ["confirmed", "confirmed"]]) {
    assert.deepEqual((await f.submit(...input)).charges, {
      pendingRefund: false,
      pendingOrder: true,
    });
    assertNotDeleted(f);
  }
  await assert.rejects(
    () => f.submit("confirmed"),
    /\/login\?notice=withdrawn/,
  );
  assert.deepEqual(f.calls.slice(-6), [...memberReads, ...allowed]);
});

test("충전 잔액, 환불 대기, 입금 대기가 겹치면 모두 표시한다", async () => {
  const f = fixture({ paid: 3000 });
  addOrder(f);
  addRefund(f);
  const page = await f.open();
  assert.deepEqual((await f.submit("confirmed")).charges, {
    pendingRefund: true,
    pendingOrder: true,
  });
  const html = renderToStaticMarkup(page);
  for (const text of [refund, pendingRefund, pendingOrder, confirmation]) {
    assert.ok(html.includes(text), text);
  }
  assert.match(html, disabled);
  assertNotDeleted(f);
});

test("완료·취소된 기록 및 다른 회원의 대기 기록은 무시한다", async () => {
  const f = fixture();
  addOrder(f, "cancelled");
  addRefund(f, "completed");
  addRefund(f, "cancelled");
  addOrder(f, "pending", otherId);
  addRefund(f, "pending", otherId);
  const html = renderToStaticMarkup(await f.open());
  assert.doesNotMatch(html, disabled);
  assert.ok(!html.includes(pendingOrder) && !html.includes(pendingRefund));
  await assert.rejects(() => f.submit(), /\/login\?notice=withdrawn/);
  assert.deepEqual(f.calls.slice(-6), [...memberReads, ...allowed]);
});

for (const [label, add, notice] of [
  ["환불", addRefund, pendingRefund],
  ["입금 대기 주문", addOrder, pendingOrder],
]) {
  test(`화면을 연 뒤 생긴 ${label}을 다시 읽고 안내한다`, async () => {
    const f = fixture();
    const page = await f.open();
    assert.doesNotMatch(renderToStaticMarkup(page), disabled);
    add(f);
    await f.submit();
    const html = renderToStaticMarkup(page);
    assert.match(html, disabled);
    assert.ok(html.includes(notice));
    assert.deepEqual(f.calls, [
      ["page session"],
      ...memberReads,
      ["action session"],
      ...memberReads,
    ]);
  });
}

test("표가 아직 없으면 정상 조회된 다른 제한은 유지한다", async () => {
  const f = fixture();
  f.errors.refunds = "PGRST205";
  addOrder(f);
  assert.deepEqual((await f.submit()).charges, {
    pendingRefund: false,
    pendingOrder: true,
  });
  assertNotDeleted(f);
  f.errors.orders = "42P01";
  const html = renderToStaticMarkup(await f.open());
  assert.ok(!html.includes(chargeFailure));
  await assert.rejects(() => f.submit(), /\/login\?notice=withdrawn/);
});

test("다른 조회 실패는 탈퇴를 막고 이미 확인된 제한은 함께 안내한다", async () => {
  const f = fixture({ paid: 500 });
  addRefund(f);
  f.errors.orders = "42501";
  const html = renderToStaticMarkup(await f.open());
  for (const text of [refund, pendingRefund, chargeFailure]) {
    assert.ok(html.includes(text), text);
  }
  assert.match(html, disabled);
  assert.deepEqual((await f.submit("confirmed")).charges, {
    pendingRefund: true,
    pendingOrder: "unavailable",
  });
  assertNotDeleted(f);
});

test("제출 때 환불 조회가 실패하면 삭제하지 않고 재시도할 수 있다", async () => {
  const f = fixture();
  const page = await f.open();
  f.errors.refunds = "PGRST200";
  assert.deepEqual((await f.submit()).charges, {
    pendingRefund: "unavailable",
    pendingOrder: false,
  });
  const html = renderToStaticMarkup(page);
  assert.ok(html.includes(chargeFailure));
  assert.doesNotMatch(html, disabled);
  assertNotDeleted(f);
  delete f.errors.refunds;
  await assert.rejects(() => f.submit(), /\/login\?notice=withdrawn/);
});
