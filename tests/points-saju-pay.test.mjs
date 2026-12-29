import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const root = new URL("../", import.meta.url);
const memberId = "10000000-0000-4000-8000-000000000001";
const otherId = "10000000-0000-4000-8000-000000000002";
const productId = "20000000-0000-4000-8000-000000000001";
const requestKey = "30000000-0000-4000-8000-000000000001";
const orderId = "40000000-0000-4000-8000-000000000001";

function loader(adapters) {
  const cache = new Map();
  function load(url) {
    if (cache.has(url.href)) return cache.get(url.href).exports;
    const commonjs = { exports: {} };
    cache.set(url.href, commonjs);
    const compiled = ts.transpileModule(readFileSync(url, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    new Function("require", "exports", "module", compiled)(
      (name) => {
        if (Object.hasOwn(adapters, name)) return adapters[name];
        if (name === "server-only") return {};
        if (name.startsWith(".") || name.startsWith("@/")) {
          const base = name.startsWith("@/") ? root : url;
          const path = name.startsWith("@/") ? name.slice(2) : name;
          const resolved = [`${path}.ts`, `${path}/index.ts`]
            .map((file) => new URL(file, base))
            .find((file) => existsSync(file));
          assert.ok(resolved, name);
          return load(resolved);
        }
        return require(name);
      },
      commonjs.exports,
      commonjs,
    );
    return commonjs.exports;
  }
  return (path) => load(new URL(path, root));
}

function form(overrides = {}) {
  const values = {
    requestKey,
    expectedAmount: "3900",
    productSlug: "newyear",
    name: "모형 손님",
    phone: "010-0000-0000",
    gender: "female",
    calendar: "solar",
    year: "1990",
    month: "1",
    day: "12",
    timeUnknown: "on",
    consent: "on",
    ...overrides,
  };
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

function fixture() {
  const state = {
    pointsEnabled: true,
    aiEnabled: true,
    userId: memberId,
    cookieAccess: false,
    balance: 5000,
    summaryError: false,
    price: 3900,
    visible: true,
    loseResponse: false,
    rpcError: null,
    reportError: false,
    order: null,
    debits: 0,
    purchases: [],
    summaryReads: [],
    scheduled: [],
    generation: [],
  };
  const rpcError = (message) => ({ data: null, error: { message } });
  const db = {
    async rpc(name, args) {
      if (name === "get_point_summary") {
        state.summaryReads.push(args.p_user_id);
        if (state.summaryError) return rpcError("summary failed");
        return {
          data: [
            {
              paid_balance: state.balance,
              free_balance: 0,
              expiring_amount: 0,
            },
          ],
          error: null,
        };
      }
      assert.equal(name, "create_point_saju_order");
      state.purchases.push(args);
      if (state.rpcError) return rpcError(state.rpcError);
      const replayed = state.order?.request_key === args.p_request_key;
      if (replayed) {
        if (
          state.order.user_id !== args.p_user_id ||
          state.order.product_id !== args.p_product_id ||
          state.order.amount !== args.p_amount
        )
          return rpcError("POINT_REQUEST_CONFLICT");
      } else {
        if (!state.visible) return rpcError("POINT_PRODUCT_UNAVAILABLE");
        if (state.price !== args.p_amount)
          return rpcError("POINT_PRICE_CHANGED");
        if (state.balance < args.p_amount)
          return rpcError("POINT_BALANCE_INSUFFICIENT");
        state.debits++;
        state.balance -= args.p_amount;
        state.order = {
          id: orderId,
          request_key: args.p_request_key,
          user_id: args.p_user_id,
          product_id: args.p_product_id,
          target_year: args.p_target_year,
          amount: args.p_amount,
          product_name: "모형 사주",
          order_no: "A-20261229-0001",
          customer_name: args.p_customer_name,
          gender: args.p_gender,
          birth_input: args.p_birth_input,
          chart: args.p_chart,
          payment_method: "points",
          payment_status: "paid",
          paid_at: "2026-12-29T05:30:00Z",
          expires_at: "2099-12-29T05:30:00Z",
          report_status: "none",
        };
      }
      if (state.loseResponse) return rpcError("fetch failed");
      return {
        data: [
          {
            order_id: state.order.id,
            order_no: state.order.order_no,
            paid_at: state.order.paid_at,
            expires_at: state.order.expires_at,
            replayed,
          },
        ],
        error: null,
      };
    },
    from(table) {
      const filters = {};
      function rows() {
        const row =
          table === "saju_products"
            ? {
                id: productId,
                slug: "newyear",
                character_key: "mago",
                toc: [],
                price: state.price,
                is_visible: state.visible,
              }
            : table === "saju_orders"
              ? state.order
              : null;
        return row &&
          Object.entries(filters).every(([key, value]) => row[key] === value)
          ? [row]
          : [];
      }
      return {
        select() {
          return this;
        },
        eq(key, value) {
          filters[key] = value;
          return this;
        },
        or() {
          return this;
        },
        order() {
          return this;
        },
        async limit() {
          return { data: rows(), error: null };
        },
        async maybeSingle() {
          return { data: rows()[0] ?? null, error: null };
        },
      };
    },
  };
  const load = loader({
    "next/server": { after: (callback) => state.scheduled.push(callback) },
    "next/headers": {},
    "./access": { hasSajuAccess: async () => state.cookieAccess },
    "./feature": { isAiSajuEnabled: () => state.aiEnabled },
    "./lookup-limit": {},
    "./order-actions": {},
    "./report": {
      async generateSajuReport(id) {
        state.generation.push(id);
        if (state.reportError) {
          state.order.report_status = "failed";
          return { ok: false, error: "ai_failed" };
        }
        state.order.report_status = "ready";
        return { ok: true, status: "ready" };
      },
    },
    "@/lib/points/feature": { isPointsEnabled: () => state.pointsEnabled },
    "@/lib/supabase/admin": { createAdminClient: () => db },
    "@/lib/supabase/server": {
      async createClient() {
        return {
          auth: {
            async getUser() {
              return {
                data: { user: state.userId ? { id: state.userId } : null },
              };
            },
          },
        };
      },
    },
  });
  return {
    state,
    actions: load("lib/ai-saju/point-order-actions.ts"),
    report: load("lib/ai-saju/report-view.ts"),
    reportActions: load("lib/ai-saju/report-actions.ts"),
    lookup: load("lib/ai-saju/lookup-actions.ts"),
    orderData: load("lib/ai-saju/order-data.ts"),
    async runAfter() {
      for (const callback of state.scheduled.splice(0)) await callback();
    },
  };
}

test("포인트 스위치가 꺼져 있거나 비회원이면 잔액 조회와 포인트 주문을 하지 않는다", async () => {
  const { state, actions } = fixture();
  for (const [pointsEnabled, userId] of [
    [false, memberId],
    [true, null],
  ]) {
    Object.assign(state, { pointsEnabled, userId });
    assert.equal(await actions.getSajuPointBalance(), null);
    assert.equal(
      (await actions.createSajuPointOrder(form())).code,
      "unavailable",
    );
  }
  assert.deepEqual(state.summaryReads, []);
  assert.deepEqual(state.purchases, []);
});

test("잔액 확인 실패는 0포인트와 구별하고 DB에서 차감이 거절되면 최신 잔액을 보여 준다", async () => {
  const { state, actions } = fixture();
  assert.equal(await actions.getSajuPointBalance(otherId), 5000);
  state.summaryError = true;
  assert.equal(await actions.getSajuPointBalance(), null);
  state.summaryError = false;
  state.balance = 0;
  assert.equal(await actions.getSajuPointBalance(), 0);
  const result = await actions.createSajuPointOrder(form());
  assert.equal(result.balance, 0);
  assert.equal(result.ok, false);
  assert.deepEqual(state.summaryReads, Array(4).fill(memberId));
  assert.equal(state.order, null);
});

test("회원은 세션에서 정하고 결제 금액, 요청 번호, 출생 정보와 동의를 검증한다", async () => {
  const { actions, state, orderData } = fixture();
  const duplicate = form();
  duplicate.append("expectedAmount", "3900");
  for (const invalid of [
    duplicate,
    form({ requestKey: "bad" }),
    form({ day: "32" }),
    form({ consent: "" }),
  ]) {
    assert.equal((await actions.createSajuPointOrder(invalid)).ok, false);
  }
  assert.equal(state.purchases.length, 0);
  assert.deepEqual(
    await actions.createSajuPointOrder(
      form({ userId: otherId, p_user_id: otherId }),
    ),
    { ok: true, orderId },
  );
  assert.deepEqual(
    Object.keys(state.purchases[0]).sort(),
    [
      "p_request_key",
      "p_user_id",
      "p_product_id",
      "p_amount",
      "p_target_year",
      "p_customer_name",
      "p_customer_phone",
      "p_gender",
      "p_birth_input",
      "p_chart",
      "p_chart_version",
      "p_consent_version",
    ].sort(),
  );
  assert.equal(state.purchases[0].p_user_id, memberId);
  assert.equal(state.purchases[0].p_product_id, productId);
  assert.equal(
    state.purchases[0].p_target_year,
    orderData.targetYearFor("newyear"),
  );
  assert.equal(state.purchases[0].p_chart_version, state.order.chart.version);
  assert.equal(state.balance, 1100);
  assert.deepEqual(state.generation, []);
});

test("응답이 유실되면 가격과 판매 상태가 바뀌어도 같은 요청으로 기존 차감과 생성 시작을 확인한다", async () => {
  const { state, actions, runAfter } = fixture();
  const original = form();
  state.loseResponse = true;
  assert.equal(
    (await actions.createSajuPointOrder(original)).code,
    "unconfirmed",
  );
  assert.equal(state.debits, 1);
  assert.equal(state.scheduled.length, 0);
  state.loseResponse = false;
  state.visible = false;
  state.price = 4800;
  assert.deepEqual(await actions.createSajuPointOrder(original), {
    ok: true,
    orderId,
  });
  assert.deepEqual(state.purchases[1], state.purchases[0]);
  assert.equal(state.balance, 1100);
  await runAfter();
  assert.deepEqual(state.generation, [orderId]);
  assert.deepEqual(await actions.createSajuPointOrder(original), {
    ok: true,
    orderId,
  });
  await runAfter();
  assert.deepEqual(state.generation, [orderId]);
});

test("처음 사는 상품이 숨김이거나 가격이 달라졌으면 차감하지 않는다", async () => {
  const { state, actions } = fixture();
  state.price = 4800;
  const changed = await actions.createSajuPointOrder(form());
  assert.equal(changed.ok, false);
  assert.equal(changed.currentAmount, 4800);
  state.visible = false;
  const hidden = await actions.createSajuPointOrder(
    form({ expectedAmount: "4800" }),
  );
  assert.equal(hidden.ok, false);
  assert.match(hidden.message, /상품을 다시 골라/);
  assert.equal(state.balance, 5000);
  assert.equal(state.order, null);
});

test("같은 요청을 동시에 두 번 보내도 한 번만 차감하고 다른 회원에게 주문을 돌려주지 않는다", async () => {
  const { state, actions, runAfter } = fixture();
  const created = await Promise.all([
    actions.createSajuPointOrder(form()),
    actions.createSajuPointOrder(form()),
  ]);
  assert.deepEqual(created, [
    { ok: true, orderId },
    { ok: true, orderId },
  ]);
  await runAfter();
  assert.equal(state.debits, 1);
  assert.deepEqual(state.generation, [orderId]);
  state.userId = otherId;
  const conflict = await actions.createSajuPointOrder(
    form({ userId: memberId }),
  );
  assert.equal(conflict.ok, false);
  assert.equal(conflict.orderId, undefined);
  assert.equal(state.debits, 1);
});

test("생성에 실패해도 결제를 유지하고 본인만 내 정보에서 결과지를 다시 만들 수 있다", async () => {
  const { state, actions, report, reportActions, lookup, runAfter } = fixture();
  state.reportError = true;
  assert.deepEqual(await actions.createSajuPointOrder(form()), {
    ok: true,
    orderId,
  });
  await runAfter();
  assert.equal(state.order.report_status, "failed");
  assert.equal(state.order.payment_status, "paid");
  assert.equal(state.balance, 1100);
  const listing = await lookup.getSajuMemberOrders();
  assert.equal(listing.ok, true);
  assert.equal(listing.orders[0].paymentMethod, "points");
  assert.equal(listing.orders[0].id, orderId);
  assert.equal(
    (await report.getSajuReportView(orderId)).view.paymentMethod,
    "points",
  );

  state.reportError = false;
  state.cookieAccess = true;
  for (const userId of [otherId, null]) {
    state.userId = userId;
    assert.deepEqual(await report.getSajuReportView(orderId), {
      ok: false,
      error: "no_access",
    });
    assert.equal((await reportActions.getSajuReportStatus(orderId)).ok, false);
    assert.equal((await reportActions.retrySajuReport(orderId)).ok, false);
  }
  assert.equal(
    report.canAccessSajuOrder({ ...state.order, user_id: null }, null, true),
    false,
  );
  state.userId = memberId;
  assert.deepEqual(await reportActions.retrySajuReport(orderId), {
    ok: true,
    reportStatus: "ready",
  });
  assert.equal(state.debits, 1);
});
