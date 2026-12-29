import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import ts from "typescript";

const orderId = "aaaaaaaa-0000-4000-8000-000000000001";
const adminId = "aaaaaaaa-0000-4000-8000-000000000002";
const login = new Error("로그인 화면으로 이동");

function compile(path) {
  const source = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  return new Function(
    "require",
    "exports",
    ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
  );
}

const runList = compile("lib/admin/point-charges.ts");
const runActions = compile("lib/admin/point-charge-actions.ts");
const rules = {};
compile("lib/admin/reservation-rules.ts")(
  (name) => assert.fail(`Unexpected import: ${name}`),
  rules,
);

function fixture() {
  const calls = [];
  const refreshed = [];
  const state = {
    admin: { userId: adminId },
    response: () => Response.json([]),
  };
  const requireAdmin = async () => {
    if (state.admin === login) throw login;
    return state.admin;
  };
  const http = (key) =>
    createClient("http://fixture.invalid", key, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: {
        async fetch(input, init) {
          const call = {
            url: new URL(input),
            method: init.method,
            authorization: new Headers(init.headers).get("authorization"),
            body: init.body ? JSON.parse(init.body) : undefined,
          };
          calls.push(call);
          return state.response(call);
        },
      },
    });
  const list = {};
  const actions = {};
  const deps = {
    "server-only": {},
    "./auth": { requireAdmin },
    "./point-charges": list,
    "./reservation-rules": rules,
    "@/lib/supabase/server": {
      createClient: async () => {
        assert.ok(state.admin && state.admin !== login);
        return http("admin-session");
      },
    },
    "@/lib/supabase/admin": {
      createAdminClient: () => {
        assert.ok(state.admin && state.admin !== login);
        return http("service-role");
      },
    },
    "next/cache": { revalidatePath: (path) => refreshed.push(path) },
  };
  const load = (name) => {
    assert.ok(Object.hasOwn(deps, name), `Unexpected import: ${name}`);
    return deps[name];
  };
  runList(load, list);
  runActions(load, actions);
  return { ...list, ...actions, state, calls, refreshed };
}

function form(value = orderId) {
  const data = new FormData();
  data.set("orderId", value);
  data.set("adminId", orderId);
  data.set("amount", "100000");
  data.set("bonusPoints", "999999");
  return data;
}

test("비회원과 일반 회원을 주문 조회 및 두 작업에서 먼저 막는다", async () => {
  const f = fixture();
  for (const action of [
    () => f.listPointCharges({}),
    () => f.confirmPointChargeDeposit(form()),
    () => f.cancelPointChargeOrder(form()),
  ]) {
    f.state.admin = login;
    await assert.rejects(action, login);
    f.state.admin = null;
    const result = await action();
    assert.ok(result.kind === "denied" || result.success === false);
  }
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.refreshed, []);
});

test("관리자 세션으로 입금 대기 무통장 주문만 읽고 제한 칸을 조회하지 않는다", async () => {
  const f = fixture();
  const result = await f.listPointCharges({});
  assert.deepEqual(result, {
    kind: "ready",
    status: "pending",
    page: 1,
    orders: [],
    hasNext: false,
  });
  const [call] = f.calls;
  assert.equal(call.url.pathname, "/rest/v1/point_charge_orders");
  assert.equal(call.authorization, "Bearer admin-session");
  assert.equal(call.method, "GET");
  const params = call.url.searchParams;
  assert.equal(params.get("payment_method"), "eq.bank_transfer");
  assert.equal(params.get("payment_status"), "eq.pending");
  assert.equal(params.get("order"), "created_at.desc,id.desc");
  assert.match(params.get("select"), /\bbonus_percent,bonus_points\b/);
  assert.doesNotMatch(
    params.get("select"),
    /deposit_confirmed_by|request_key|\*/,
  );
});

test("완료·취소·전체 필터와 다음 페이지를 처리하고 잘못된 값은 기본으로 돌아간다", async () => {
  const f = fixture();
  const rows = Array.from({ length: 21 }, (_, id) => ({ id }));
  f.state.response = () => Response.json(rows);
  for (const status of ["paid", "cancelled", "all"]) {
    const result = await f.listPointCharges({ status, page: "2" });
    assert.equal(result.status, status);
    assert.equal(result.page, 2);
    assert.equal(result.hasNext, true);
    assert.deepEqual(result.orders, rows.slice(0, 20));
    const { searchParams } = f.calls.at(-1).url;
    assert.equal(searchParams.get("offset"), "20");
    assert.equal(searchParams.get("limit"), "21");
    assert.equal(
      searchParams.get("payment_status"),
      status === "all" ? null : `eq.${status}`,
    );
    assert.equal(
      f.pointChargesUrl(status, 2),
      `/admin/point-charges?status=${status}&page=2`,
    );
  }
  const fallback = await f.listPointCharges({ status: ["paid"], page: "-1" });
  assert.equal(fallback.status, "pending");
  assert.equal(fallback.page, 1);
});

test("DB 읽기 실패는 주문이 없는 경우와 구분한다", async () => {
  const f = fixture();
  f.state.response = () => Response.json({ code: "42P01" }, { status: 404 });
  assert.deepEqual(await f.listPointCharges({ status: "paid" }), {
    kind: "error",
    status: "paid",
  });
});

test("두 작업에서 잘못된 주문 ID는 RPC 호출 전에 거절한다", async () => {
  const f = fixture();
  for (const action of [
    f.confirmPointChargeDeposit,
    f.cancelPointChargeOrder,
  ]) {
    for (const invalid of [
      null,
      new FormData(),
      form("1234"),
      form(new Blob(["x"])),
    ]) {
      assert.equal((await action(invalid)).success, false);
    }
  }
  assert.deepEqual(f.calls, []);
});

test("입금 확인과 취소는 세션 관리자 및 주문 ID만 각 서비스 역할 RPC에 넘긴다", async () => {
  const f = fixture();
  f.state.response = () =>
    Response.json([{ order_id: orderId, replayed: false }]);
  assert.match(
    (await f.confirmPointChargeDeposit(form(orderId.toUpperCase()))).message,
    /포인트를 지급했습니다/,
  );
  assert.match(
    (await f.cancelPointChargeOrder(form())).message,
    /주문을 취소했습니다/,
  );
  assert.deepEqual(
    f.calls.map(({ url, method, authorization, body }) => [
      url.pathname,
      method,
      authorization,
      body,
    ]),
    [
      [
        "/rest/v1/rpc/confirm_point_charge_deposit",
        "POST",
        "Bearer service-role",
        { p_order_id: orderId, p_admin_id: adminId },
      ],
      [
        "/rest/v1/rpc/cancel_point_charge_order",
        "POST",
        "Bearer service-role",
        { p_order_id: orderId, p_admin_id: adminId },
      ],
    ],
  );
  assert.deepEqual(f.refreshed, [
    "/admin/point-charges",
    "/admin/point-charges",
  ]);
});

test("응답을 잃은 뒤 같은 주문의 재호출이 이미 처리된 결과를 표시한다", async () => {
  const f = fixture();
  for (const [action, message] of [
    [f.confirmPointChargeDeposit, /이미 포인트가 지급/],
    [f.cancelPointChargeOrder, /이미 취소/],
  ]) {
    f.state.response = () =>
      Response.json({ message: "lost reply" }, { status: 502 });
    assert.match(
      (await action(form())).message,
      /처리 결과를 확인하지 못했습니다/,
    );
    f.state.response = () =>
      Response.json([{ order_id: orderId, replayed: true }]);
    const result = await action(form());
    assert.equal(result.success, true);
    assert.match(result.message, message);
    assert.deepEqual(f.calls.at(-1).body, f.calls.at(-2).body);
  }
  assert.equal(f.refreshed.length, 2);
});

test("RPC의 상태 충돌, 권한 거절, 빈 응답을 성공으로 표시하지 않는다", async () => {
  const f = fixture();
  for (const action of [
    f.confirmPointChargeDeposit,
    f.cancelPointChargeOrder,
  ]) {
    for (const [code, message] of [
      ["POINT_CHARGE_INVALID_STATE", /상태를 확인/],
      ["POINT_ADMIN_REQUIRED", /관리자 권한/],
    ]) {
      f.state.response = () =>
        Response.json({ message: code }, { status: 400 });
      const result = await action(form());
      assert.equal(result.success, false);
      assert.match(result.message, message);
    }
    f.state.response = () => Response.json([]);
    assert.equal((await action(form())).success, false);
  }
  assert.deepEqual(f.refreshed, []);
});
