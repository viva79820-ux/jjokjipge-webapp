import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import ts from "typescript";

function load(file, adapters = {}) {
  const source = readFileSync(
    new URL(`../lib/admin/${file}.ts`, import.meta.url),
    "utf8",
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const exports = {};
  new Function("require", "exports", outputText)((name) => {
    assert.ok(name in adapters, name);
    return adapters[name];
  }, exports);
  return exports;
}

const orderId = "abcdef00-0000-4000-8000-000000000001";
const refundId = "abcdef00-0000-4000-8000-000000000002";
const adminId = "abcdef00-0000-4000-8000-000000000003";
const paidAt = "2026-01-19T00:00:00.000Z";
const receivedAt = "2026-01-19T12:34";
const receiptUtc = "2026-01-19T03:34:00.000Z";
const basis = "손님 요청을 확인함";
const previous = { success: false, message: "" };
const loginRedirect = new Error("관리자 로그인으로 이동");
const pointRpc = "apply_saju_chat_point_refund";

function fixture({
  method = "points",
  access = "admin",
  inProgress = 0,
  used = 3,
} = {}) {
  const state = {
    inProgress,
    refund: null,
    rpcError: null,
    loseResponse: null,
    omitAppliedAt: false,
    restored: 0,
    paymentStatus: "paid",
    passStatus: "paid",
  };
  const calls = [];
  const revalidated = [];
  const failedAssertions = [];
  const origin = "https://points-refund.example.invalid";
  const db = createClient(origin, "fixture-service", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      async fetch(input, init) {
        try {
          const url = new URL(input);
          const select = url.searchParams.get("select");
          const id = url.searchParams.get("id");
          const name = url.pathname.split("/").at(-1);
          const args = init.body ? JSON.parse(init.body) : null;
          calls.push({ name, select, args });
          assert.equal(url.origin, origin);
          assert.equal(
            new Headers(init.headers).get("authorization"),
            "Bearer fixture-service",
          );
          const row = (value) => Response.json(value ? [value] : []);
          const error = (message, code = "P0001") =>
            Response.json({ message, code }, { status: 400 });

          if (name === "saju_chat_orders") {
            if (id !== `eq.${orderId}`) return row(null);
            return row({
              id: orderId,
              payment_method: method,
              payment_status: state.paymentStatus,
              saju_chat_passes: {
                id: orderId,
                payment_status: state.passStatus,
                questions_used: used,
                questions_total: 10,
              },
            });
          }
          if (name === "saju_chat_pass_uses") {
            assert.equal(init.method, "HEAD");
            assert.equal(url.searchParams.get("status"), "eq.consumed");
            return new Response(null, {
              headers: { "content-range": `*/${state.inProgress}` },
            });
          }
          if (name === "saju_chat_partial_refunds") {
            assert.doesNotMatch(select, /point_restore_id/);
            const refund = state.refund;
            if (!refund || (id && id !== `eq.${refund.id}`)) return row(null);
            const kind = url.searchParams.get("refund_kind");
            if (kind && kind !== `eq.${refund.refund_kind}`) return row(null);
            if (
              url.searchParams.get("voided_at") === "is.null" &&
              refund.voided_at
            )
              return row(null);
            return row({
              ...refund,
              saju_chat_orders: { payment_method: method },
            });
          }

          assert.ok(url.pathname.startsWith("/rest/v1/rpc/"));
          assert.equal(init.method, "POST");
          if (name === "void_saju_chat_partial_refund") {
            assert.deepEqual(args, { p_refund_id: state.refund.id });
            assert.equal(state.refund.applied_at, null);
            state.refund.voided_at = paidAt;
            state.passStatus = "paid";
            return row(state.refund);
          }
          assert.equal(args.p_admin_id, adminId);
          assert.equal(method, "points");
          if (state.rpcError) return error(...state.rpcError);
          if (name === pointRpc) {
            assert.deepEqual(args, {
              p_refund_id: state.refund?.id,
              p_admin_id: adminId,
            });
            assert.equal(select, "applied_at");
            const { refund } = state;
            if (refund.voided_at || refund.expected_amount === null)
              return error("POINT_REFUND_INVALID_STATE");
            if (state.omitAppliedAt) return row({ applied_at: null });
            if (!refund.applied_at) {
              refund.applied_at = paidAt;
              state.restored += refund.expected_amount;
              state.passStatus =
                refund.refund_kind === "full"
                  ? "refunded"
                  : "partially_refunded";
              if (refund.refund_kind === "full")
                state.paymentStatus = "refunded";
            }
          } else {
            assert.match(name, /^prepare_saju_chat_(?:full|partial)_refund$/);
            assert.equal(select, "id,voided_at");
            assert.deepEqual(args, {
              p_order_id: orderId,
              p_refund_id: args.p_refund_id,
              p_admin_id: adminId,
              p_received_at: receiptUtc,
              p_eligibility_basis: basis,
            });
            const kind = name.includes("_full_") ? "full" : "partial";
            if (
              state.refund &&
              state.refund.id !== args.p_refund_id &&
              !state.refund.voided_at
            )
              return error("PARTIAL_REFUND_INVALID_STATE");
            if (state.refund?.id !== args.p_refund_id) {
              state.refund = {
                id: args.p_refund_id,
                order_id: orderId,
                refund_kind: kind,
                received_at: args.p_received_at,
                eligibility_basis: args.p_eligibility_basis,
                expected_amount: null,
                questions_to_revoke: null,
                applied_at: null,
                voided_at: null,
              };
              state.passStatus = "refund_pending";
            }
            if (!state.refund.voided_at && !state.inProgress) {
              if (kind === "partial" && [0, 10].includes(used)) {
                state.refund.voided_at = paidAt;
                state.passStatus = "paid";
              } else {
                state.refund.questions_to_revoke = 10 - used;
                state.refund.expected_amount =
                  kind === "full" ? 9_900 : (10 - used) * 990;
              }
            }
          }
          if (state.loseResponse === name) {
            state.loseResponse = null;
            return error("모형에서 기록한 뒤 응답을 잃음");
          }
          return row(
            name === pointRpc
              ? { applied_at: state.refund.applied_at }
              : state.refund,
          );
        } catch (error) {
          failedAssertions.push(error);
          throw error;
        }
      },
    },
  });
  const setup = {
    "server-only": {},
    "next/cache": { revalidatePath: (path) => revalidated.push(path) },
    "@/lib/payments/kcp": { cancelKcpPayment: () => assert.fail("KCP 호출") },
    "@/lib/supabase/server": {
      createClient: () => assert.fail("회원용 DB 호출"),
    },
    "@/lib/supabase/admin": {
      createAdminClient: () => {
        assert.equal(access, "admin");
        calls.push({ name: "service" });
        return db;
      },
    },
    "./auth": {
      async requireAdmin() {
        calls.push({ name: "admin" });
        if (access === "guest") throw loginRedirect;
        return access === "admin" ? { userId: adminId } : null;
      },
    },
    "./saju-order-rules": load("saju-order-rules"),
    "./saju-chat-refund-input": load("saju-chat-refund-input"),
  };
  const point = load("saju-chat-point-refund-actions", setup);
  const { voidSajuChatPartialRefund } = load(
    "saju-chat-partial-refund-actions",
    setup,
  );
  const { getSajuChatOrder } = load("saju-chat", setup);
  const run = async (action, input) => {
    const data = new FormData();
    for (const [name, value] of Object.entries(input)) data.set(name, value);
    const result = await action(previous, data);
    assert.deepEqual(failedAssertions, []);
    return result;
  };
  return {
    calls,
    revalidated,
    state,
    prepare: (input = {}) =>
      run(point.prepareSajuChatPointRefund, {
        orderId,
        refundId,
        refundKind: "partial",
        receivedAt,
        eligibilityBasis: `  ${basis} `,
        adminId: "브라우저가 보낸 값",
        ...input,
      }),
    apply: (input = {}) =>
      run(point.applySajuChatPointRefund, {
        refundId,
        adminId: "브라우저가 보낸 값",
        amount: "1",
        ...input,
      }),
    void: () => run(voidSajuChatPartialRefund, { refundId }),
    async lookup() {
      const result = await getSajuChatOrder(orderId);
      assert.deepEqual(failedAssertions, []);
      assert.equal(result.status, "found");
      return result;
    },
  };
}

test("비로그인과 일반 회원은 두 액션 모두 관리자 확인에서 중단한다", async () => {
  const guest = fixture({ access: "guest" });
  await assert.rejects(guest.prepare(), (error) => error === loginRedirect);
  await assert.rejects(guest.apply(), (error) => error === loginRedirect);
  const member = fixture({ access: "member" });
  assert.match((await member.prepare()).message, /관리자 권한/);
  assert.match((await member.apply()).message, /관리자 권한/);
  for (const f of [guest, member])
    assert.deepEqual(f.calls, [{ name: "admin" }, { name: "admin" }]);
});

for (const kind of ["full", "partial"]) {
  test(`포인트 ${kind === "full" ? "전액" : "부분"} 환불 확정·반영·재조회`, async () => {
    const f = fixture();
    assert.equal((await f.prepare({ refundKind: kind })).success, true);
    const amount = kind === "full" ? 9900 : 6930;
    const prepared = (await f.lookup()).partialRefund;
    assert.equal(prepared.refund.expected_amount, amount);
    assert.equal(prepared.refund.applied_at, null);
    assert.equal(f.state.restored, 0);

    assert.equal((await f.apply()).success, true);
    const completed = await f.lookup();
    assert.equal(
      completed.order.payment_status,
      kind === "full" ? "refunded" : "paid",
    );
    assert.equal(completed.partialRefund.refund.applied_at, paidAt);
    assert.equal(completed.partialRefund.refund.eligibility_basis, basis);
    assert.equal(f.state.restored, amount);
    assert.deepEqual(f.revalidated, ["/admin/saju-chat", "/admin/saju-chat"]);
  });
}

test("진행 중인 질문에는 반영을 거절하고, 준비 취소 후 새로 접수할 수 있다", async () => {
  const f = fixture({ inProgress: 1 });
  assert.equal((await f.prepare()).success, true);
  const waiting = (await f.lookup()).partialRefund;
  assert.equal(waiting.refund.expected_amount, null);
  assert.equal(waiting.inProgress, 1);
  assert.equal(waiting.answered, 2);
  assert.match((await f.apply()).message, /환불 상태가 바뀌었습니다/);
  assert.equal((await f.void()).success, true);
  assert.equal((await f.lookup()).partialRefund.refund, null);
  assert.match((await f.apply()).message, /환불 상태가 바뀌었습니다/);
  assert.equal(f.state.restored, 0);
  const newId = "abcdef00-0000-4000-8000-000000000004";
  assert.equal((await f.prepare({ refundId: newId })).success, true);
  f.state.inProgress = 0;
  assert.equal(
    (await f.prepare({ refundId: newId, receivedAt: "", eligibilityBasis: "" }))
      .success,
    true,
  );
  assert.equal((await f.lookup()).partialRefund.refund.expected_amount, 6930);
  assert.equal((await f.apply({ refundId: newId })).success, true);
});

test("부분 환불 대상이 아니면 종료된 준비를 알리고 적용하지 않는다", async () => {
  const f = fixture({ used: 0 });
  const result = await f.prepare();
  assert.equal(result.success, false);
  assert.equal(result.voided, true);
  assert.match(result.message, /답변을 받은 질문과 남은 질문/);
  assert.equal((await f.lookup()).partialRefund.refund, null);
  assert.equal(f.state.restored, 0);
});

test("준비·반영 뒤 응답을 잃어도 같은 환불 ID의 동시 재시도로 한 번만 돌려준다", async () => {
  const f = fixture();
  const prepareRpc = "prepare_saju_chat_full_refund";
  f.state.loseResponse = prepareRpc;
  assert.match((await f.prepare({ refundKind: "full" })).message, /같은 요청/);
  assert.equal(
    (
      await f.prepare({
        refundKind: "full",
        receivedAt: "",
        eligibilityBasis: "",
      })
    ).success,
    true,
  );
  assert.equal(f.state.refund.id, refundId);

  f.state.loseResponse = pointRpc;
  assert.match((await f.apply()).message, /같은 요청/);
  assert.equal(f.state.restored, 9900);
  const results = await Promise.all([f.apply(), f.apply()]);
  assert.ok(results.every((result) => result.success));
  assert.equal(f.state.restored, 9900);
  const rpcCalls = f.calls.filter(({ args }) => args);
  assert.equal(rpcCalls.length, 5);
  assert.ok(rpcCalls.every(({ args }) => args.p_refund_id === refundId));
});

test("무통장·KCP·옛 포트원 주문은 이미 반영된 환불이라도 두 액션에서 거절한다", async () => {
  for (const method of [
    "bank_transfer",
    "kcp_test",
    "kcp_live",
    "portone_test",
    "portone_live",
  ]) {
    const f = fixture({ method });
    f.state.refund = { id: refundId, applied_at: paidAt };
    assert.match((await f.prepare()).message, /포인트로 결제한 상담권 주문만/);
    assert.match((await f.apply()).message, /포인트로 결제한 상담권 주문만/);
    assert.equal(
      f.calls.some(({ args }) => args !== null && args !== undefined),
      false,
    );
    assert.deepEqual(f.revalidated, []);
  }
});

test("잘못된 주문·환불 ID, 종류, 접수 시각과 환불 근거로는 RPC를 호출하지 않는다", async () => {
  const f = fixture();
  for (const input of [
    { orderId: "잘못됨" },
    { refundId: "" },
    { refundKind: "다른 종류" },
  ])
    assert.match((await f.prepare(input)).message, /환불 상태/);
  assert.match((await f.apply({ refundId: "" })).message, /환불 상태/);
  assert.match(
    (await f.prepare({ receivedAt: "2099-12-01T10:00" })).message,
    /접수 시각/,
  );
  for (const eligibilityBasis of [" ", "가".repeat(1001)])
    assert.match((await f.prepare({ eligibilityBasis })).message, /환불 근거/);
  assert.ok(f.calls.every(({ args }) => !args));
});

test("준비 및 반영 오류를 구분하고 applied_at 없는 응답은 성공으로 처리하지 않는다", async () => {
  const f = fixture();
  for (const [message, code, expected] of [
    ["PARTIAL_REFUND_INVALID_STATE", "P0001", /환불 상태가 바뀌었습니다/],
    ["lock not available", "55P03", /다른 처리가 진행 중.*잠시 후/],
  ]) {
    f.state.rpcError = [message, code];
    assert.match((await f.prepare()).message, expected);
  }
  f.state.rpcError = null;
  assert.equal((await f.prepare()).success, true);
  for (const [message, code, expected] of [
    ["POINT_REFUND_INVALID_ADMIN", "P0001", /관리자 권한/],
    ["POINT_REFUND_INVALID_STATE", "P0001", /환불 상태가 바뀌었습니다/],
    ["POINT_SPEND_NOT_FOUND", "P0001", /포인트 사용 기록/],
    ["lock not available", "55P03", /다른 처리가 진행 중.*잠시 후/],
    ["unexpected", "P0001", /같은 요청으로 다시/],
  ]) {
    f.state.rpcError = [message, code];
    const result = await f.apply();
    assert.equal(result.success, false);
    assert.match(result.message, expected);
  }
  f.state.rpcError = null;
  f.state.omitAppliedAt = true;
  assert.equal((await f.apply()).success, false);
  assert.equal(f.state.refund.applied_at, null);
  assert.equal(f.state.restored, 0);
});
