import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const memberId = "22222222-2222-4222-8222-222222222222";
const otherId = "33333333-3333-4333-8333-333333333333";
const input = {
  requestKey: "11111111-1111-4111-8111-111111111111",
  amount: 30_000,
  expectedBonusPoints: 900,
  depositorName: "  시험 입금자  ",
};
const account = {
  status: "confirmed",
  bankName: "검사용 은행",
  accountNumber: "0000-0000",
  holder: "검사용 예금주",
};
const settings = {
  bonus_percent_10000: 0,
  bonus_percent_30000: 3,
  bonus_percent_50000: 5,
  bonus_percent_100000: 10,
};

const compiled = new Map();
function load(path, imports, env) {
  if (!compiled.has(path)) {
    const source = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    });
    compiled.set(
      path,
      new Function("require", "exports", "process", outputText),
    );
  }
  const exports = {};
  compiled.get(path)(
    (name) => {
      if (name === "server-only") return {};
      assert.ok(Object.hasOwn(imports, name), `unexpected import: ${name}`);
      return imports[name];
    },
    exports,
    { env },
  );
  return exports;
}

const { parseSajuDepositorName } = load("lib/ai-saju/order-rules.ts", {
  "@/lib/reservations/rules": {},
  "@/lib/saju": {},
});

function fixture(pointsFlag = "1", chargeFlag = "1") {
  const calls = [];
  const saved = new Map();
  const state = {
    account,
    settings,
    user: { status: "ok", id: memberId, role: "user" },
    orders: [],
    writes: saved,
  };
  const env = { POINTS_ENABLED: pointsFlag, POINT_CHARGE_ENABLED: chargeFlag };
  const feature = load("lib/points/feature.ts", {}, env);
  const admin = {
    createAdminClient() {
      calls.push(["admin"]);
      return {
        rpc(name, args) {
          calls.push([name, args]);
          return {
            async single() {
              if (name === "get_point_settings") {
                if (state.settingsThrow)
                  throw new Error("settings network error");
                return { data: state.settings, error: state.settingsError };
              }
              assert.equal(name, "create_point_charge_order");
              const fail = (message) => ({ data: null, error: { message } });
              if (state.rpcError) return fail(state.rpcError);
              const match = saved.get(args.p_request_key);
              if (match) {
                if (JSON.stringify(args) !== JSON.stringify(match.args)) {
                  return fail("POINT_REQUEST_CONFLICT");
                }
                return { data: { ...match.row, replayed: true }, error: null };
              }
              const expected =
                (args.p_amount *
                  state.settings[`bonus_percent_${args.p_amount}`]) /
                100;
              if (args.p_expected_bonus_points !== expected) {
                return fail("POINT_CHARGE_BONUS_CHANGED");
              }
              const row = {
                order_id: `row-${saved.size + 1}`,
                order_no: `P-20261229-000${saved.size + 1}`,
                amount: args.p_amount,
                bonus_points: expected,
                deposit_due_at: "2026-12-29T15:00:00Z",
                replayed: false,
              };
              saved.set(args.p_request_key, { args, row });
              if (state.dropResponse) {
                state.dropResponse = false;
                throw new Error("response dropped after commit");
              }
              return { data: row, error: null };
            },
          };
        },
      };
    },
  };
  const sessionDb = {
    async createClient() {
      calls.push(["sessionDb"]);
      let ownerId;
      const query = {
        from(table) {
          calls.push(["from", table]);
          return this;
        },
        select(columns) {
          calls.push(["select", columns]);
          return this;
        },
        eq(column, value) {
          assert.equal(column, "user_id");
          calls.push(["eq", column, value]);
          ownerId = value;
          return this;
        },
        order(column, options) {
          calls.push(["order", column, options.ascending]);
          return this;
        },
        limit(count) {
          calls.push(["limit", count]);
          return this;
        },
        async overrideTypes() {
          // 실제 RLS처럼 일반 회원만 DB 정책에서 자기 주문으로 제한한다.
          const data = state.orders.filter(
            (row) =>
              (state.user.role === "admin" || row.user_id === state.user.id) &&
              (ownerId === undefined || row.user_id === ownerId),
          );
          return { data, error: state.ordersError };
        },
      };
      return query;
    },
  };
  const charge = load(
    "lib/points/charge.ts",
    {
      "@/lib/points/feature": feature,
      "@/lib/supabase/admin": admin,
      "@/lib/supabase/server": sessionDb,
    },
    env,
  );
  const bank = {
    readBankTransferAccount() {
      calls.push(["bank"]);
      return state.account;
    },
  };
  const action = load("lib/points/charge-actions.ts", {
    "@/lib/ai-saju/order-rules": { parseSajuDepositorName },
    "@/lib/email/notify-admin": { scheduleAdminNotice() {} },
    "@/lib/member-auth/session": {
      async getConfirmedUser() {
        calls.push(["auth"]);
        return state.user;
      },
    },
    "@/lib/payments/bank-account": bank,
    "@/lib/points/charge": charge,
    "@/lib/supabase/admin": admin,
  });
  const jsx = (type, props) => ({ type, props });
  const page = load("app/(site)/mypage/points/charge/page.tsx", {
    "react/jsx-runtime": { jsx, jsxs: jsx },
    react: { Suspense: "Suspense" },
    "next/server": { connection: async () => {} },
    "next/navigation": {
      notFound() {
        throw new Error("404");
      },
      redirect(url) {
        throw new Error(`redirect:${url}`);
      },
    },
    "@/components/member-auth/mypage-skeleton": {
      async gateMemberPage() {
        calls.push(["pageAuth"]);
        return state.user.status === "ok" ? state.user : null;
      },
    },
    "@/components/member-auth/point-charge-form": {},
    "@/components/member-auth/point-charge-orders": {
      PointChargeOrders: "PointChargeOrders",
    },
    "@/components/ui/button": {},
    "@/lib/payments/bank-account": bank,
    "@/lib/points/charge": charge,
    "@/lib/site-config": {
      siteConfig: { name: "모형 사이트", phone: "000-0000-0000" },
    },
  });
  return { ...charge, ...action, page: page.default, calls, state, env };
}

function deferredContent(page) {
  const section = page.props.children;
  const suspense = section.props.children.find(
    (child) => child.type === "Suspense",
  );
  return suspense.props.children.type;
}

test("두 스위치가 모두 정확히 1일 때만 화면과 주문 액션을 연다", async () => {
  for (const [points, charge] of [
    ["0", "0"],
    ["0", "1"],
    ["1", "0"],
    ["true", "1"],
    ["1", "true"],
  ]) {
    const app = fixture(points, charge);
    assert.equal(app.isPointChargeEnabled(), false);
    assert.throws(app.page, /^Error: 404$/);
    assert.equal((await app.createPointChargeOrder(input)).status, "blocked");
    assert.deepEqual(app.calls, []);
  }
  const enabled = fixture();
  assert.equal(enabled.isPointChargeEnabled(), true);
  assert.equal(enabled.page().type, "div");
  assert.equal((await enabled.createPointChargeOrder(input)).status, "created");
});

test("미리 만든 화면을 다시 쓸 때도 충전이 꺼지면 주문 정보는 읽지 않는다", async () => {
  const app = fixture();
  const content = deferredContent(app.page());
  app.env.POINT_CHARGE_ENABLED = "0";
  await assert.rejects(content(), /^Error: 404$/);
  assert.deepEqual(app.calls, []);
});

test("비로그인 방문자는 로그인으로 이동하고 설정이나 주문을 읽거나 만들지 않는다", async () => {
  const app = fixture();
  app.state.user = { status: "unavailable" };
  await assert.rejects(deferredContent(app.page())(), /redirect:\/login$/);
  assert.equal((await app.createPointChargeOrder(input)).status, "blocked");
  assert.deepEqual(app.calls, [["pageAuth"], ["auth"]]);
});

test("설정의 네 금액별 보너스를 계산하고 0을 정상 표시한다", async () => {
  const app = fixture();
  assert.deepEqual(await app.getPointChargeOptions(), [
    { amount: 10_000, bonusPoints: 0 },
    { amount: 30_000, bonusPoints: 900 },
    { amount: 50_000, bonusPoints: 2_500 },
    { amount: 100_000, bonusPoints: 10_000 },
  ]);
  assert.deepEqual(app.calls, [["admin"], ["get_point_settings", undefined]]);
});

test("설정 조회 실패나 빠진 값은 0으로 대신하지 않는다", async () => {
  for (const patch of [
    { settings: null },
    { settings: { ...settings, bonus_percent_10000: null } },
    { settings: { ...settings, bonus_percent_30000: 31 } },
    { settingsError: { message: "no data" } },
    { settingsThrow: true },
  ]) {
    const app = fixture();
    Object.assign(app.state, patch);
    assert.equal(await app.getPointChargeOptions(), null);
    assert.equal(app.state.writes.size, 0);
  }
});

test("주문은 세션 ID와 화면의 보너스만 전달하고 입금 기한을 한국 24시간제로 표시한다", async () => {
  const app = fixture();
  const result = await app.createPointChargeOrder({
    ...input,
    userId: otherId,
    user_id: otherId,
    p_user_id: otherId,
  });
  assert.deepEqual(result, {
    status: "created",
    receipt: {
      orderNo: "P-20261229-0001",
      amount: 30_000,
      depositorName: "시험 입금자",
      dueAtLabel: "2026년 12월 30일 00:00",
    },
    account,
  });
  assert.deepEqual(app.calls, [
    ["auth"],
    ["bank"],
    ["admin"],
    [
      "create_point_charge_order",
      {
        p_request_key: input.requestKey,
        p_user_id: memberId,
        p_amount: 30_000,
        p_expected_bonus_points: 900,
        p_depositor_name: "시험 입금자",
      },
    ],
  ]);
  const zero = await app.createPointChargeOrder({
    ...input,
    requestKey: otherId,
    amount: 10_000,
    expectedBonusPoints: 0,
  });
  assert.equal(zero.status, "created");
});

test("보너스가 달라지면 RPC가 화면 금액을 거절하고 주문은 저장하지 않는다", async () => {
  const app = fixture();
  app.state.settings = { ...settings, bonus_percent_30000: 4 };
  assert.equal(
    (await app.createPointChargeOrder(input)).status,
    "bonus_changed",
  );
  assert.equal(app.state.writes.size, 0);
  assert.equal(app.calls.at(-1)[1].p_expected_bonus_points, 900);
  assert.ok(app.calls.every(([name]) => name !== "get_point_settings"));
});

test("계좌 미준비 또는 유효하지 않은 주문 입력으로는 주문 RPC를 부르지 않는다", async () => {
  const app = fixture();
  app.state.account = { status: "preparing" };
  assert.equal((await app.createPointChargeOrder(input)).status, "blocked");
  assert.deepEqual(app.calls, [["auth"], ["bank"]]);
  for (const patch of [
    { requestKey: "not-an-id" },
    { amount: 20_000 },
    { expectedBonusPoints: -1 },
    { expectedBonusPoints: 0.1 },
    { depositorName: "\u2800\u200B" },
    { depositorName: "가".repeat(21) },
  ]) {
    assert.equal(
      (await app.createPointChargeOrder({ ...input, ...patch })).status,
      "rejected",
    );
  }
  assert.deepEqual(app.calls, [["auth"], ["bank"]]);
});

test("두 번 제출하거나 저장 뒤 응답을 잃어도 같은 번호는 주문 하나만 반환한다", async () => {
  const app = fixture();
  const [first, second] = await Promise.all([
    app.createPointChargeOrder(input),
    app.createPointChargeOrder(input),
  ]);
  assert.equal(first.status, "created");
  assert.deepEqual(second, first);
  assert.equal(app.state.writes.size, 1);
  const next = { ...input, requestKey: otherId };
  app.state.dropResponse = true;
  assert.equal((await app.createPointChargeOrder(next)).status, "retry");
  assert.equal(app.state.writes.size, 2);
  app.state.settings = { ...settings, bonus_percent_30000: 4 };
  const recovered = await app.createPointChargeOrder(next);
  assert.equal(recovered.status, "created");
  assert.notEqual(recovered.receipt.orderNo, first.receipt.orderNo);
  assert.equal(app.state.writes.size, 2);
  assert.equal(
    (await app.createPointChargeOrder({ ...next, depositorName: "다른 이름" }))
      .status,
    "rejected",
  );
  assert.equal(app.state.writes.size, 2);
});

test("알려진 RPC 오류만 확정 거절로 안내하고 모르는 오류는 재확인한다", async () => {
  const app = fixture();
  for (const message of ["POINT_INVALID_INPUT", "POINT_MEMBER_NOT_FOUND"]) {
    app.state.rpcError = message;
    assert.equal((await app.createPointChargeOrder(input)).status, "rejected");
  }
  app.state.rpcError = "internal details";
  const response = await app.createPointChargeOrder(input);
  assert.equal(response.status, "retry");
  assert.doesNotMatch(response.message, /internal details/);
});

test("관리자도 회원 화면에서는 본인 주문만 읽으며 빈 목록과 조회 실패를 구분한다", async () => {
  const app = fixture();
  app.state.user.role = "admin";
  const row = {
    id: input.requestKey,
    user_id: memberId,
    order_no: "P-20261229-0001",
    amount: 30_000,
    bonus_points: 900,
    payment_status: "pending",
    depositor_name: "시험 입금자",
    deposit_due_at: "2000-01-01T04:00:00Z",
    paid_at: null,
    created_at: "1999-12-31T04:00:00Z",
  };
  app.state.orders = [
    {
      ...row,
      user_id: otherId,
      order_no: "P-20261229-0002",
      depositor_name: "다른 회원 입금자",
    },
    row,
    { ...row, payment_status: "paid", paid_at: row.deposit_due_at },
    { ...row, payment_status: "cancelled" },
  ];
  for (const role of ["admin", "user"]) {
    app.state.user.role = role;
    const page = app.page({
      searchParams: Promise.resolve({ user_id: otherId }),
    });
    const content = await deferredContent(page)();
    const list = content.props.children.find(
      (child) => child.type === "PointChargeOrders",
    );
    assert.doesNotMatch(
      JSON.stringify(list.props.orders),
      /P-20261229-0002|다른 회원 입금자/,
    );
    assert.equal(list.props.orders.length, 3);
    assert.deepEqual(
      app.calls.find(([operation]) => operation === "eq"),
      ["eq", "user_id", memberId],
    );
    app.calls.length = 0;
  }
  const orders = await app.getPointChargeOrders(memberId);
  assert.deepEqual(
    orders.map(({ status, overdue }) => [status, overdue]),
    [
      ["pending", true],
      ["paid", false],
      ["cancelled", false],
    ],
  );
  assert.equal(orders[1].paidAtLabel, "2000년 1월 1일 13:00");
  assert.deepEqual(app.calls, [
    ["sessionDb"],
    ["from", "point_charge_orders"],
    [
      "select",
      "id,order_no,amount,bonus_points,payment_status,depositor_name,deposit_due_at,paid_at,created_at",
    ],
    ["eq", "user_id", memberId],
    ["order", "created_at", false],
    ["order", "id", false],
    ["limit", 10],
  ]);
  app.state.orders = [];
  assert.deepEqual(await app.getPointChargeOrders(memberId), []);
  app.state.ordersError = { message: "lookup failure" };
  assert.equal(await app.getPointChargeOrders(memberId), null);
});
