import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import ts from "typescript";

const orderId = "aaaaaaaa-0000-4000-8000-000000000001";
const adminId = "aaaaaaaa-0000-4000-8000-000000000002";
const memberId = "aaaaaaaa-0000-4000-8000-000000000003";
const version = "2026-12-29T04:30:00.123456+00:00";
const nextVersion = "2026-12-29T04:30:00.123457+00:00";
const login = new Error("로그인 화면으로 이동");

const charge = (overrides = {}) => ({
  id: orderId,
  user_id: memberId,
  order_no: "P-20261229-0001",
  payment_method: "bank_transfer",
  payment_status: "pending",
  amount: 10000,
  bonus_points: 0,
  bonus_percent: 0,
  deposit_due_at: "2999-12-29T06:00:00Z",
  updated_at: version,
  ...overrides,
});
const mutations = (f) => f.calls.filter((call) => call.method === "POST");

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

function fixture(orders = []) {
  const calls = [];
  const refreshed = [];
  const state = {
    admin: { userId: adminId },
    orders,
    profiles: [{ id: memberId, name: "모형 회원" }],
    response: () => undefined,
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
          const supplied = state.response(call);
          if (supplied) return supplied;
          if (call.url.pathname === "/rest/v1/profiles") {
            assert.equal(call.authorization, "Bearer admin-session");
            return Response.json(state.profiles);
          }
          if (call.url.pathname === "/rest/v1/point_charge_orders") {
            assert.equal(call.method, "GET");
            assert.equal(call.authorization, "Bearer admin-session");
            const params = call.url.searchParams;
            const id = params.get("id")?.slice(3);
            const status = params.get("payment_status")?.slice(3);
            const orderNo = params.get("order_no")?.slice(6, -1) ?? "";
            const offset = Number(params.get("offset") ?? 0);
            const limit = Number(params.get("limit") ?? state.orders.length);
            return Response.json(
              state.orders
                .filter(
                  (row) =>
                    row.payment_method === "bank_transfer" &&
                    (!id || row.id === id) &&
                    (!status || row.payment_status === status) &&
                    row.order_no.includes(orderNo),
                )
                .slice(offset, offset + limit),
            );
          }
          return Response.json([]);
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

function form(value = orderId, reviewedVersion = version) {
  const data = new FormData();
  data.set("orderId", value);
  data.set("updatedAt", reviewedVersion);
  data.set("depositChecked", "on");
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
    orderNo: "",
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

test("완료·취소·전체 필터와 한 쪽 20건, 잘못된 쪽수의 기본값을 확인한다", async () => {
  const rows = Array.from({ length: 41 }, (_, id) =>
    charge({ id, user_id: null, payment_status: "paid" }),
  );
  const f = fixture(rows);
  for (const status of ["paid", "cancelled", "all"]) {
    const result = await f.listPointCharges({ status, page: "2" });
    const hasOrders = status !== "cancelled";
    assert.equal(result.status, status);
    assert.equal(result.page, 2);
    assert.equal(result.hasNext, hasOrders);
    assert.deepEqual(
      result.orders.map((row) => row.id),
      hasOrders ? rows.slice(20, 40).map((row) => row.id) : [],
    );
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

test("주문번호 검색은 앞뒤 공백·대소문자를 정리하고 상태와 페이지를 유지한다", async () => {
  const f = fixture([
    charge(),
    charge({
      order_no: "P-20261229-0002",
      user_id: null,
      payment_status: "cancelled",
    }),
  ]);
  const found = await f.listPointCharges({
    status: "all",
    orderNo: " p-20261229-0001 ",
  });
  assert.equal(found.orderNo, "P-20261229-0001");
  assert.deepEqual(
    found.orders.map((row) => row.order_no),
    ["P-20261229-0001"],
  );
  assert.equal(
    f.calls[0].url.searchParams.get("order_no"),
    "like.%P-20261229-0001%",
  );
  assert.equal(
    f.pointChargesUrl("paid", 2, "0001"),
    "/admin/point-charges?status=paid&orderNo=0001&page=2",
  );
  const before = f.calls.length;
  for (const orderNo of ["P-%", "P-_", ["0001", "0002"], "1".repeat(22)]) {
    assert.equal((await f.listPointCharges({ orderNo })).kind, "invalidSearch");
  }
  assert.equal(f.calls.length, before);
});

test("회원 이름은 관리자 세션으로 묶어 읽고 탈퇴 회원, 보너스 0과 기한 경계를 유지한다", async () => {
  const due = "2000-12-29T06:00:00Z";
  const f = fixture([
    charge({ deposit_due_at: due }),
    charge({ deposit_due_at: "2999-12-29T06:00:00Z", user_id: null }),
    charge({ deposit_due_at: due, payment_status: "paid" }),
  ]);
  const { orders } = await f.listPointCharges({ status: "all" });
  assert.deepEqual(
    orders.map((order) => order.memberName),
    ["모형 회원", "탈퇴 회원", "모형 회원"],
  );
  assert.deepEqual(
    orders.map((order) => order.pastDue),
    [true, false, false],
  );
  assert.deepEqual(
    orders.map((order) => order.confirmClosed),
    [true, false, false],
  );
  assert.equal(orders[0].bonus_points, 0);
  assert.equal(f.calls[1].url.searchParams.get("select"), "id,name");
  assert.equal(f.calls[1].url.searchParams.get("id"), `in.(${memberId})`);
  assert.equal(f.isPointChargePastDue(orders[0], Date.parse(due) - 1), false);
  assert.equal(f.isPointChargePastDue(orders[0], Date.parse(due)), true);
  assert.equal(f.isPointChargePastDue(orders[2], Date.parse(due)), false);
  const closeAt = Date.parse(due) + 72 * 60 * 60 * 1000;
  assert.equal(f.isPointChargeConfirmClosed(orders[0], closeAt - 1), false);
  assert.equal(f.isPointChargeConfirmClosed(orders[0], closeAt), true);
  assert.equal(f.isPointChargeConfirmClosed(orders[2], closeAt), false);
});

test("DB 읽기 실패는 주문이 없는 경우와 구분한다", async () => {
  const f = fixture([charge()]);
  f.state.response = () => Response.json({ code: "42P01" }, { status: 404 });
  assert.deepEqual(await f.listPointCharges({ status: "paid" }), {
    kind: "error",
    status: "paid",
    orderNo: "",
  });
  f.state.response = ({ url }) =>
    url.pathname.endsWith("/profiles")
      ? Response.json({ code: "42501" }, { status: 403 })
      : undefined;
  assert.equal((await f.listPointCharges({})).kind, "error");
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
  const f = fixture([charge()]);
  f.state.response = ({ method }) =>
    method === "POST"
      ? Response.json([{ order_id: orderId, replayed: false }])
      : undefined;
  assert.match(
    (await f.confirmPointChargeDeposit(form(orderId.toUpperCase()))).message,
    /포인트를 지급했습니다/,
  );
  assert.match(
    (await f.cancelPointChargeOrder(form())).message,
    /주문을 취소했습니다/,
  );
  assert.deepEqual(
    mutations(f).map(({ url, method, authorization, body }) => [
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

test("체크하지 않은 확인, 탈퇴 회원 확인과 바뀐 미처리 주문은 RPC를 부르지 않는다", async () => {
  const f = fixture([charge()]);
  const unchecked = form();
  unchecked.delete("depositChecked");
  assert.match(
    (await f.confirmPointChargeDeposit(unchecked)).message,
    /입금자명과 금액을 확인/,
  );
  assert.deepEqual(f.calls, []);
  f.state.orders = [charge({ user_id: null })];
  assert.equal((await f.confirmPointChargeDeposit(form())).success, false);
  f.state.orders = [charge({ updated_at: nextVersion })];
  for (const action of [
    f.confirmPointChargeDeposit,
    f.cancelPointChargeOrder,
  ]) {
    const result = await action(form());
    assert.equal(result.success, false);
    assert.match(result.message, /주문이 바뀌었습니다.*새로고침/);
  }
  assert.deepEqual(mutations(f), []);
});

test("응답을 잃은 뒤 같은 주문의 재호출은 버전이 달라도 이미 처리된 메시지를 반환한다", async () => {
  const f = fixture();
  for (const [action, status, message] of [
    [
      f.confirmPointChargeDeposit,
      "paid",
      "이미 입금을 확인하고 포인트를 준 주문입니다.",
    ],
    [f.cancelPointChargeOrder, "cancelled", "이미 취소한 주문입니다."],
  ]) {
    f.state.orders = [charge()];
    const before = mutations(f).length;
    f.state.response = ({ method }) => {
      if (method !== "POST") return undefined;
      f.state.orders = [
        charge({ payment_status: status, updated_at: nextVersion }),
      ];
      return Response.json({ message: "lost reply" }, { status: 400 });
    };
    assert.match(
      (await action(form())).message,
      /처리 결과를 확인하지 못했습니다/,
    );
    assert.deepEqual(await action(form()), { success: true, message });
    assert.equal(mutations(f).length, before + 1);
  }
  assert.equal(f.refreshed.length, 2);
});

test("다른 관리자가 먼저 처리한 동일 작업은 성공, 반대 작업은 새로고침 안내", async () => {
  const f = fixture([
    charge({ payment_status: "paid", updated_at: nextVersion, user_id: null }),
  ]);
  assert.equal(
    (await f.confirmPointChargeDeposit(form())).message,
    "이미 입금을 확인하고 포인트를 준 주문입니다.",
  );
  assert.match(
    (await f.cancelPointChargeOrder(form())).message,
    /주문이 바뀌었습니다/,
  );
  f.state.orders = [
    charge({ payment_status: "cancelled", updated_at: nextVersion }),
  ];
  assert.equal(
    (await f.cancelPointChargeOrder(form())).message,
    "이미 취소한 주문입니다.",
  );
  assert.match(
    (await f.confirmPointChargeDeposit(form())).message,
    /주문이 바뀌었습니다/,
  );
  assert.deepEqual(mutations(f), []);
  f.state.orders = [charge()];
  f.state.response = ({ method }) =>
    method === "POST"
      ? Response.json([{ order_id: orderId, replayed: true }])
      : undefined;
  assert.equal(
    (await f.confirmPointChargeDeposit(form())).message,
    "이미 입금을 확인하고 포인트를 준 주문입니다.",
  );
});

test("조회와 RPC 사이에 주문이 바뀐 경우 최신 상태에 맞춰 안내한다", async () => {
  const f = fixture();
  for (const status of ["paid", "cancelled"]) {
    f.state.orders = [charge()];
    f.state.response = ({ method }) => {
      if (method !== "POST") return undefined;
      f.state.orders = [
        charge({ payment_status: status, updated_at: nextVersion }),
      ];
      return Response.json(
        { message: "POINT_CHARGE_INVALID_STATE" },
        { status: 400 },
      );
    };
    const result = await f.confirmPointChargeDeposit(form());
    if (status === "paid") {
      assert.deepEqual(result, {
        success: true,
        message: "이미 입금을 확인하고 포인트를 준 주문입니다.",
      });
    } else {
      assert.equal(result.success, false);
      assert.match(result.message, /주문이 바뀌었습니다.*새로고침/);
    }
  }
  assert.equal(f.refreshed.length, 1);
});

test("RPC의 상태 충돌, 권한 거절, 빈 응답을 성공으로 표시하지 않는다", async () => {
  const f = fixture([charge()]);
  for (const action of [
    f.confirmPointChargeDeposit,
    f.cancelPointChargeOrder,
  ]) {
    for (const [code, message] of [
      ["POINT_CHARGE_INVALID_STATE", /상태를 확인/],
      ["POINT_ADMIN_REQUIRED", /관리자 권한/],
    ]) {
      f.state.response = ({ method }) =>
        method === "POST"
          ? Response.json({ message: code }, { status: 400 })
          : undefined;
      const result = await action(form());
      assert.equal(result.success, false);
      assert.match(result.message, message);
    }
    f.state.response = () => undefined;
    assert.equal((await action(form())).success, false);
  }
  f.state.orders = [];
  assert.match(
    (await f.confirmPointChargeDeposit(form())).message,
    /처리할 수 없는 주문/,
  );
  f.state.response = () =>
    Response.json({ message: "read failed" }, { status: 400 });
  assert.match(
    (await f.cancelPointChargeOrder(form())).message,
    /주문 상태를 확인하지 못했습니다/,
  );
  assert.deepEqual(f.refreshed, []);
});

const closedMessage =
  "입금 기한이 72시간 넘게 지나 포인트를 줄 수 없습니다. 입금된 돈이 있으면 손님에게 돌려주고 주문을 취소해 주세요.";
const graceMs = 72 * 60 * 60 * 1000;
const second = 1000;

async function withNow(now, run) {
  const originalNow = Date.now;
  Date.now = () => now;
  try {
    await run();
  } finally {
    Date.now = originalNow;
  }
}

test("서버 시각으로 71시간 59분 59초, 정확히 72시간, 72시간 뒤를 가른다", async () => {
  const now = Date.parse("2026-12-29T12:00:00.000Z");
  await withNow(now, async () => {
    const dueAt = (elapsed) => new Date(now - elapsed).toISOString();
    const almost = dueAt(graceMs - second);
    const exact = dueAt(graceMs);
    const after = dueAt(graceMs + second);
    const f = fixture([
      charge({ deposit_due_at: almost }),
      charge({
        id: "aaaaaaaa-0000-4000-8000-000000000011",
        order_no: "P-20261229-0002",
        deposit_due_at: exact,
      }),
      charge({
        id: "aaaaaaaa-0000-4000-8000-000000000012",
        order_no: "P-20261229-0003",
        deposit_due_at: after,
      }),
    ]);
    const { orders } = await f.listPointCharges({});
    assert.deepEqual(
      orders.map((order) => order.confirmClosed),
      [false, true, true],
    );
    assert.equal(f.isPointChargeConfirmClosed(orders[0], now), false);
    assert.equal(f.isPointChargeConfirmClosed(orders[1], now), true);
    assert.equal(f.isPointChargeConfirmClosed(orders[2], now), true);

    f.state.response = ({ method }) =>
      method === "POST"
        ? Response.json([{ order_id: orderId, replayed: false }])
        : undefined;
    assert.match(
      (await f.confirmPointChargeDeposit(form())).message,
      /포인트를 지급했습니다/,
    );
    assert.equal(mutations(f).length, 1);

    for (const due of [exact, after]) {
      f.state.orders = [charge({ deposit_due_at: due })];
      const before = mutations(f).length;
      assert.deepEqual(await f.confirmPointChargeDeposit(form()), {
        success: false,
        message: closedMessage,
      });
      assert.equal(mutations(f).length, before);
      f.state.response = ({ method }) =>
        method === "POST"
          ? Response.json([{ order_id: orderId, replayed: false }])
          : undefined;
      assert.match(
        (await f.cancelPointChargeOrder(form())).message,
        /주문을 취소했습니다/,
      );
    }
  });
});

test("72시간이 지난 대기 주문은 입금 확인만 막고 취소는 그대로 둔다", async () => {
  const due = new Date(Date.now() - graceMs).toISOString();
  const f = fixture([charge({ deposit_due_at: due })]);
  const blocked = await f.confirmPointChargeDeposit(form());
  assert.deepEqual(blocked, { success: false, message: closedMessage });
  assert.deepEqual(mutations(f), []);
  f.state.response = ({ method }) =>
    method === "POST"
      ? Response.json([{ order_id: orderId, replayed: false }])
      : undefined;
  assert.match(
    (await f.cancelPointChargeOrder(form())).message,
    /주문을 취소했습니다/,
  );
  assert.equal(mutations(f).length, 1);
});

test("이미 지급했거나 취소한 주문은 72시간 안내보다 기존 안내를 먼저 보여 준다", async () => {
  const now = Date.parse("2026-12-29T12:00:00.000Z");
  await withNow(now, async () => {
    const due = new Date(now - graceMs - second).toISOString();
    const f = fixture([
      charge({
        payment_status: "paid",
        deposit_due_at: due,
      }),
    ]);
    assert.equal(
      (await f.confirmPointChargeDeposit(form())).message,
      "이미 입금을 확인하고 포인트를 준 주문입니다.",
    );
    f.state.orders = [
      charge({
        payment_status: "cancelled",
        deposit_due_at: due,
      }),
    ];
    assert.equal(
      (await f.cancelPointChargeOrder(form())).message,
      "이미 취소한 주문입니다.",
    );
    const blocked = await f.confirmPointChargeDeposit(form());
    assert.equal(blocked.success, false);
    assert.match(blocked.message, /처리할 수 없는 주문/);
    assert.doesNotMatch(blocked.message, /72시간/);
    assert.deepEqual(mutations(f), []);
  });
});

test("화면을 연 뒤 72시간이 지나면 입금 확인이 같은 안내로 거절한다", async () => {
  const openedAt = Date.parse("2026-12-29T12:00:00.000Z");
  const due = new Date(openedAt - (graceMs - second)).toISOString();
  await withNow(openedAt, async () => {
    const f = fixture([charge({ deposit_due_at: due })]);
    const listed = await f.listPointCharges({});
    assert.equal(listed.orders[0].confirmClosed, false);
    Date.now = () => openedAt + second;
    assert.deepEqual(await f.confirmPointChargeDeposit(form()), {
      success: false,
      message: closedMessage,
    });
    assert.deepEqual(mutations(f), []);
  });

  const f = fixture([charge()]);
  f.state.response = ({ method }) => {
    if (method !== "POST") return undefined;
    f.state.orders = [
      charge({
        deposit_due_at: new Date(Date.now() - graceMs).toISOString(),
      }),
    ];
    return Response.json(
      { message: "POINT_CHARGE_INVALID_STATE" },
      { status: 400 },
    );
  };
  assert.deepEqual(await f.confirmPointChargeDeposit(form()), {
    success: false,
    message: closedMessage,
  });
  assert.equal(mutations(f).length, 1);
  assert.deepEqual(f.refreshed, []);
});

test("대시보드와 충전 목록은 입금 대기 바로가기와 환불 링크를 보여 준다", () => {
  const page = readFileSync(
    new URL("../app/admin/(panel)/page.tsx", import.meta.url),
    "utf8",
  );
  const desk = readFileSync(
    new URL("../components/admin/dashboard-desk.tsx", import.meta.url),
    "utf8",
  );
  const list = readFileSync(
    new URL("../components/admin/point-charge-list.tsx", import.meta.url),
    "utf8",
  );
  const controls = readFileSync(
    new URL("../components/admin/point-charge-controls.tsx", import.meta.url),
    "utf8",
  );
  const charges = readFileSync(
    new URL("../lib/admin/point-charges.ts", import.meta.url),
    "utf8",
  );
  const actions = readFileSync(
    new URL("../lib/admin/point-charge-actions.ts", import.meta.url),
    "utf8",
  );
  for (const source of [page, desk]) {
    const shop = source.indexOf("천사샵 입금 대기 주문");
    const report = source.indexOf("AI 사주 결과지 입금 대기");
    const chat = source.indexOf("AI 사주 상담권 관리");
    const charge = source.indexOf("포인트 충전 입금 대기");
    assert.ok(shop >= 0 && shop < report && report < chat && chat < charge);
    assert.match(source, /href="\/admin\/point-charges"/);
    assert.doesNotMatch(source, /포인트 충전 입금 대기[\s\S]{0,40}건/);
  }
  assert.match(page, /grid grid-cols-2 gap-2/);
  assert.match(desk, /grid-cols-2 gap-3 min-\[1280px\]:grid-cols-4/);
  assert.match(charges, /const now = Date\.now\(\)/);
  assert.match(
    actions,
    /isPointChargeConfirmClosed\(current\.data, Date\.now\(\)\)/,
  );
  assert.match(
    actions,
    /isPointChargeConfirmClosed\(latest\.data, Date\.now\(\)\)/,
  );
  assert.doesNotMatch(controls, /Date\.now|isPointChargeConfirmClosed/);
  assert.match(list, /payment_status === "paid"/);
  assert.match(list, /상세·환불/);
  assert.match(list, /pointChargesPath\}\/\$\{order\.id\}/);
  assert.match(list, /pointChargeConfirmClosedMessage/);
  const refundAt = list.indexOf("상세·환불");
  const paidAt = list.lastIndexOf('payment_status === "paid"', refundAt);
  assert.ok(paidAt >= 0 && paidAt < refundAt);
  assert.equal(list.indexOf("상세·환불", refundAt + 1), -1);
  assert.doesNotMatch(list.slice(0, paidAt), /상세·환불/);
  assert.match(controls, /disabled=\{!hasMember \|\| confirmClosed\}/);
  assert.match(controls, /주문 취소/);
});
