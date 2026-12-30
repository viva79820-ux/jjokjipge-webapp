import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as rules from "../lib/admin/reservation-rules.ts";

const orderId = "11111111-1111-4111-8111-111111111111";
const refundId = "aaaaaaaa-2222-4222-8222-222222222222";
const secondId = "bbbbbbbb-2222-4222-8222-222222222222";
const adminId = "33333333-3333-4333-8333-333333333333";
const memberId = "44444444-4444-4444-8444-444444444444";
const time = "2026-12-29T04:05:00Z";
const order = {
  id: orderId,
  order_no: "P-20261229-0001",
  user_id: memberId,
  depositor_name: "가상 입금자",
  amount: 100000,
  bonus_points: 10000,
  payment_method: "bank_transfer",
  payment_status: "paid",
  paid_at: time,
};
const full = {
  refund_amount: 100000,
  paid_points: 100000,
  bonus_deducted: 0,
  bonus_revoked: 10000,
};
const reduced = {
  ...full,
  refund_amount: 92000,
  bonus_deducted: 8000,
  bonus_revoked: 2000,
};
const refund = {
  ...reduced,
  id: refundId,
  order_id: orderId,
  status: "pending",
  reason: "가상 환불 사유",
  bank_reference: null,
  created_at: time,
  completed_at: null,
  cancelled_at: null,
};
const prepare = {
  kind: "prepare",
  refundId,
  amount: 92000,
  reason: refund.reason,
};
const complete = {
  kind: "complete",
  refundId,
  amount: 92000,
  reference: "은행-테스트",
};
const cancel = { kind: "cancel", refundId, confirmed: true };

function compile(file) {
  const source = readFileSync(
    new URL(`../lib/admin/${file}.ts`, import.meta.url),
    "utf8",
  );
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

const loadReads = compile("point-charge-refunds");
const loadActions = compile("point-charge-refund-actions");
const success = (data) => ({ data, error: null });
const failed = (message, code = "P0001") => ({
  data: null,
  error: { message, code },
});

function harness(overrides = {}) {
  const state = {
    order,
    records: [],
    quote: reduced,
    profile: { id: memberId, name: "가상 회원" },
    admin: { userId: adminId },
    unreadable: "",
    ...overrides,
  };
  const events = [];
  const calls = [];
  const db = {
    from(table) {
      events.push(table);
      const filters = [];
      function result(single) {
        if (table === state.unreadable) return failed("internal message");
        const rows = {
          point_charge_orders: [state.order].filter(Boolean),
          point_charge_refunds: state.records,
          profiles: [state.profile].filter(Boolean),
        }[table];
        assert.ok(rows, table);
        const matched = rows.filter((row) =>
          filters.every(([key, value]) => row[key] === value),
        );
        return success(single ? (matched[0] ?? null) : matched);
      }
      return {
        select() {
          return this;
        },
        eq(...filter) {
          filters.push(filter);
          return this;
        },
        order() {
          return this;
        },
        returns() {
          return Promise.resolve(result(false));
        },
        maybeSingle() {
          return Promise.resolve(result(true));
        },
      };
    },
    rpc(name, args) {
      calls.push([name, args]);
      return {
        async single() {
          if (name === "get_point_charge_refund_quote") {
            return state.quote
              ? success(state.quote)
              : failed("missing function", "PGRST202");
          }
          assert.ok(state.mutate, name);
          return state.mutate(name, args);
        },
      };
    },
  };
  const read = {};
  const actions = {};
  const adapters = {
    "server-only": {},
    "./auth": {
      async requireAdmin() {
        events.push("권한 확인");
        if (state.admin instanceof Error) throw state.admin;
        return state.admin;
      },
    },
    "./reservation-rules": rules,
    "./point-charge-refunds": read,
    "@/lib/supabase/admin": {
      createAdminClient() {
        events.push("관리자 DB");
        return db;
      },
    },
  };
  const require = (name) => {
    assert.ok(Object.hasOwn(adapters, name), name);
    return adapters[name];
  };
  loadReads(require, read);
  loadActions(require, actions);
  return {
    state,
    read,
    db,
    events,
    calls,
    writes: () => calls.filter(([name]) => !name.startsWith("get_")),
    submit: (command) => actions.submitPointChargeRefund(orderId, command),
    reload: () => actions.reloadPointChargeRefund(orderId),
  };
}

test("비로그인과 일반 회원은 관리자 DB를 열기 전에 거부한다", async () => {
  const guest = harness({ admin: new Error("로그인으로 보냄") });
  await assert.rejects(guest.submit(prepare), /로그인으로 보냄/);
  await assert.rejects(guest.reload(), /로그인으로 보냄/);
  assert.deepEqual(guest.events, ["권한 확인", "권한 확인"]);

  const member = harness({ admin: null });
  for (const command of [prepare, complete, cancel]) {
    assert.equal((await member.submit(command)).state.kind, "unavailable");
  }
  assert.equal((await member.reload()).kind, "unavailable");
  assert.deepEqual(member.events, Array(4).fill("권한 확인"));
});

test("대기·취소·카드 주문은 환불 기록과 견적을 읽지 않는다", async () => {
  for (const override of [
    { payment_status: "pending", paid_at: null },
    { payment_status: "cancelled", paid_at: null },
    { payment_method: "card" },
  ]) {
    const h = harness({ order: { ...order, ...override } });
    assert.deepEqual(await h.reload(), { kind: "closed" });
    assert.deepEqual(h.events, [
      "권한 확인",
      "관리자 DB",
      "point_charge_orders",
    ]);
    assert.deepEqual(h.calls, []);
  }
});

test("안 쓴 충전, 사용한 보너스, 0원과 음수 견적을 DB 그대로 받는다", async () => {
  for (const quote of [
    full,
    reduced,
    { ...reduced, refund_amount: 0, paid_points: 8000 },
    { ...reduced, refund_amount: -8000, paid_points: 0 },
  ]) {
    const h = harness({ quote });
    assert.deepEqual((await h.reload()).quote, quote);
    assert.deepEqual(h.calls, [
      ["get_point_charge_refund_quote", { p_order_id: orderId }],
    ]);
  }
});

test("탈퇴해도 주문과 견적을 읽고, 없는 주문과 조회 실패를 구별한다", async () => {
  const h = harness({ order: { ...order, user_id: null } });
  assert.deepEqual(await h.read.readPointChargeMemberName(h.db, null), {
    name: "탈퇴 회원",
    ok: true,
  });
  assert.deepEqual(h.events, []);
  assert.equal((await h.reload()).quote.refund_amount, 92000);

  h.state.order = null;
  assert.deepEqual(await h.read.readPointChargeOrder(h.db, orderId), {
    kind: "ok",
    order: null,
  });
  h.state.unreadable = "point_charge_orders";
  assert.equal(
    (await h.read.readPointChargeOrder(h.db, orderId)).kind,
    "unavailable",
  );
});

test("기록이나 견적을 못 읽으면 이 화면에서만 실패하고 읽은 기록은 보존한다", async () => {
  const record = {
    ...refund,
    status: "completed",
    completed_at: time,
    bank_reference: complete.reference,
  };
  const h = harness({ unreadable: "point_charge_refunds", records: [record] });
  assert.match((await h.reload()).message, /환불 기록/);
  assert.equal(h.calls.length, 0);

  h.state.unreadable = "";
  h.state.quote = null;
  const view = await h.reload();
  assert.equal(view.kind, "unavailable");
  assert.match(view.message, /환불 견적/);
  assert.deepEqual(view.records, [record]);
});

test("모든 단계에서 잘못된 입력을 거부하고 환불 ID의 주문 연결을 확인한다", async () => {
  const h = harness({ records: [{ ...refund, order_id: secondId }] });
  for (const command of [
    null,
    { ...prepare, refundId: `${refundId}\n` },
    { ...prepare, amount: 0 },
    { ...prepare, reason: "  " },
    { ...prepare, reason: "가".repeat(501) },
    { ...complete, reference: "A".repeat(121) },
    { ...complete, reference: "ABC\n" },
    { ...complete, reference: "　 " },
    { ...complete, amount: 2_147_483_648 },
    { ...complete, amount: "92000" },
    { ...cancel, confirmed: false },
  ]) {
    assert.equal((await h.submit(command)).ok, false);
  }
  assert.deepEqual(h.events, Array(11).fill("권한 확인"));
  assert.match((await h.submit(complete)).message, /이 주문의 환불 기록/);
  assert.match((await h.submit(cancel)).message, /이 주문의 환불 기록/);
  assert.deepEqual(h.writes(), []);
});

test("변경된 금액은 DB가 거절하고, 새 금액을 확인할 수 있게 다시 읽는다", async () => {
  const h = harness({ mutate: () => failed("POINT_CHARGE_REFUND_CHANGED") });
  const result = await h.submit({ ...prepare, amount: 100000 });
  assert.match(result.message, /견적이 바뀌었습니다/);
  assert.deepEqual(result.state.quote, reduced);
  assert.deepEqual(h.writes(), [
    [
      "prepare_point_charge_refund",
      {
        p_refund_id: refundId,
        p_order_id: orderId,
        p_admin_id: adminId,
        p_expected_amount: 100000,
        p_reason: refund.reason,
      },
    ],
  ]);
});

test("다른 관리자가 선점한 경우 새 송금 안내 없이 현재 묶인 요청을 읽는다", async () => {
  const other = { ...refund, id: secondId };
  const h = harness({
    records: [other],
    mutate: () => failed("POINT_CHARGE_REFUND_INVALID_STATE"),
  });
  const result = await h.submit(prepare);
  assert.match(result.message, /상태가 바뀌었습니다/);
  assert.equal(result.state.pending.id, secondId);
  assert.equal(result.state.quote, null);
  assert.equal(result.newPreparation, undefined);
});

test("실제 송금액 불일치와 중복 거래번호가 있으면 송금 기록을 확정하지 않는다", async () => {
  for (const [command, code, message] of [
    [
      { ...complete, amount: 91000 },
      "POINT_CHARGE_REFUND_CHANGED",
      /확정 금액과 다릅니다/,
    ],
    [complete, "POINT_REQUEST_CONFLICT", /이미 사용한 거래번호/],
  ]) {
    const h = harness({ records: [refund], mutate: () => failed(code) });
    const result = await h.submit(command);
    assert.equal(result.ok, false);
    assert.match(result.message, message);
    assert.equal(result.state.pending.id, refundId);
    assert.equal(h.writes()[0][1].p_refunded_amount, command.amount);
  }
});

test("두 번 제출해도 같은 요청이 재생되고, 종료 뒤 과거 시작 요청은 송금을 다시 안내하지 않는다", async () => {
  const h = harness();
  h.state.mutate = () => {
    const replayed = h.state.records.length > 0;
    if (!replayed) h.state.records = [refund];
    return success({ refund_id: refundId, replayed });
  };
  const [first, second] = await Promise.all([
    h.submit(prepare),
    h.submit(prepare),
  ]);
  assert.equal(first.newPreparation, refundId);
  assert.match(second.message, /이미 처리됐습니다/);
  assert.equal(second.newPreparation, undefined);
  assert.deepEqual(h.writes()[0], h.writes()[1]);

  h.state.records = [{ ...refund, status: "completed", completed_at: time }];
  const replay = await h.submit(prepare);
  assert.match(replay.message, /이미 처리됐습니다/);
  assert.equal(replay.state.pending, null);
  assert.equal(replay.state.records[0].status, "completed");
  assert.equal(replay.newPreparation, undefined);
});

test("시작·송금 기록·취소의 응답을 잃어도 같은 인자로 재시도해 현재 상태를 받는다", async () => {
  for (const [command, finalStatus, expectedRpc, expectedArgs] of [
    [
      {
        ...prepare,
        refundId: refundId.toUpperCase(),
        reason: ` ${refund.reason} `,
      },
      "pending",
      "prepare_point_charge_refund",
      {
        p_order_id: orderId,
        p_expected_amount: 92000,
        p_reason: refund.reason,
      },
    ],
    [
      { ...complete, reference: " 은행-테스트 " },
      "completed",
      "complete_point_charge_refund",
      {
        p_bank_reference: complete.reference,
        p_refunded_amount: 92000,
      },
    ],
    [cancel, "cancelled", "cancel_point_charge_refund", {}],
  ]) {
    const h = harness({ records: command.kind === "prepare" ? [] : [refund] });
    let writes = 0;
    h.state.mutate = () => {
      if (!writes) {
        writes++;
        h.state.records = [{ ...refund, status: finalStatus }];
        return failed("연결 종료", "");
      }
      return success({ refund_id: refundId, replayed: true });
    };
    const withForgedAdmin = { ...command, adminId: memberId };
    assert.deepEqual(await h.submit(withForgedAdmin), { kind: "retry" });
    const result = await h.submit(withForgedAdmin);
    assert.equal(writes, 1);
    assert.equal(result.ok, true);
    assert.match(result.message, /이미 처리됐습니다/);
    assert.equal(result.newPreparation, undefined);
    assert.equal(result.state.records[0].status, finalStatus);
    assert.deepEqual(
      h.writes(),
      Array(2).fill([
        expectedRpc,
        {
          p_refund_id: refundId,
          p_admin_id: adminId,
          ...expectedArgs,
        },
      ]),
    );
  }
});

test("취소나 이전 환불 완료 뒤에도 DB에 새 견적이 있으면 새 환불을 시작한다", async () => {
  for (const status of ["cancelled", "completed"]) {
    const past = { ...refund, status };
    const remainder = {
      ...full,
      paid_points: 10000,
      refund_amount: 10000,
      bonus_revoked: 0,
    };
    const h = harness({ records: [past], quote: remainder });
    assert.deepEqual((await h.reload()).quote, remainder);
    h.state.mutate = () => {
      h.state.records = [{ ...refund, ...remainder, id: secondId }, past];
      return success({ refund_id: secondId, replayed: false });
    };
    const result = await h.submit({
      ...prepare,
      refundId: secondId,
      amount: 10000,
    });
    assert.equal(result.newPreparation, secondId);
    assert.equal(result.state.pending.refund_amount, 10000);
    assert.equal(result.state.records.length, 2);
  }
});
