import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const member = { id: "10000000-0000-4000-8000-000000000001" };
const otherMember = { id: "10000000-0000-4000-8000-000000000002" };
const orderId = "20000000-0000-4000-8000-000000000001";
const paymentId = `saju-chat-${orderId}`;
const unissuedOrderId = "20000000-0000-4000-8000-000000000002";
const otherOrderId = "20000000-0000-4000-8000-000000000003";
const unpaidOrderId = "20000000-0000-4000-8000-000000000004";
const refundedOrderId = "20000000-0000-4000-8000-000000000005";
const pendingBankId = "30000000-0000-4000-8000-000000000001";
const overdueBankId = "30000000-0000-4000-8000-000000000002";
const cancelledBankId = "30000000-0000-4000-8000-000000000003";
const issuedBankId = "30000000-0000-4000-8000-000000000004";
const otherBankId = "30000000-0000-4000-8000-000000000005";
const depositDueAt = "2026-12-10T01:00:00Z";
const dbUrl = "https://chat-pass-history.example.test";

function loadModule(filename, adapters) {
  const source = readFileSync(
    new URL(`../lib/ai-saju/chat/${filename}`, import.meta.url),
    "utf8",
  );
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const exports = {};
  new Function("require", "exports", compiled)((name) => {
    assert.ok(Object.hasOwn(adapters, name), name);
    return adapters[name];
  }, exports);
  return exports;
}

function model({
  user = member,
  authError = null,
  readError = false,
  enabled = true,
  issueBankDuringLoad = false,
} = {}) {
  const ownPass = {
    id: "own-pass",
    user_id: member.id,
    order_id: orderId,
    payment_id: paymentId,
    paid_at: "2026-12-01T00:00:00Z",
    expires_at: "2099-01-01T00:00:00Z",
    questions_total: 10,
    questions_used: 3,
    payment_status: "paid",
  };
  const passes = [
    ownPass,
    {
      ...ownPass,
      id: "expired",
      order_id: null,
      expires_at: "2026-12-02T00:00:00Z",
    },
    { ...ownPass, id: "refunded", order_id: null, payment_status: "refunded" },
    { ...ownPass, id: "used", questions_used: 10, order_id: null },
    { ...ownPass, id: "bank-pass", order_id: issuedBankId, payment_id: null },
    { ...ownPass, id: "others-pass", order_id: null, user_id: otherMember.id },
  ];
  const portoneOrders = [
    { id: orderId, user_id: member.id, payment_status: "paid" },
    { id: unissuedOrderId, user_id: member.id, payment_status: "paid" },
    { id: otherOrderId, user_id: otherMember.id, payment_status: "paid" },
    { id: unpaidOrderId, user_id: member.id, payment_status: "pending" },
    { id: refundedOrderId, user_id: member.id, payment_status: "refunded" },
  ].map((row) => ({ ...row, payment_method: "portone_test" }));
  const bankOrder = {
    id: pendingBankId,
    user_id: member.id,
    amount: 9900,
    created_at: "2026-12-09T01:00:00Z",
    depositor_name: "가상입금자",
    deposit_due_at: depositDueAt,
    payment_method: "bank_transfer",
    payment_status: "pending",
  };
  const orders = [
    ...portoneOrders,
    bankOrder,
    {
      ...bankOrder,
      id: overdueBankId,
      created_at: "2026-12-08T01:00:00Z",
      deposit_due_at: "2026-12-09T01:00:00Z",
    },
    { ...bankOrder, id: cancelledBankId, payment_status: "cancelled" },
    { ...bankOrder, id: issuedBankId, payment_status: "paid" },
    {
      ...bankOrder,
      id: otherBankId,
      user_id: otherMember.id,
      depositor_name: "다른 가상입금자",
    },
  ];
  const calls = [];
  const refreshedPaths = [];
  let failIssue = false;
  const db = createClient(dbUrl, "fixture-key", {
    global: {
      async fetch(input, init) {
        const url = new URL(input);
        assert.equal(url.origin, dbUrl);
        const params = url.searchParams;

        if (url.pathname === "/rest/v1/saju_chat_orders") {
          assert.equal(init.method, "GET");
          assert.equal(params.get("user_id"), `eq.${user.id}`);
          const idFilter = params.get("id");
          calls.push(idFilter ? "read-order" : "list-orders");
          if (readError) return Response.json({}, { status: 403 });
          const owned = orders.filter(
            (row) => `eq.${row.user_id}` === params.get("user_id"),
          );
          if (idFilter) {
            assert.equal(params.get("select"), "id");
            assert.equal(params.get("payment_status"), "eq.paid");
            return Response.json(
              owned
                .filter(
                  (row) =>
                    `eq.${row.id}` === idFilter &&
                    row.payment_status === "paid",
                )
                .map(({ id }) => ({ id })),
            );
          }
          assert.equal(
            params.get("or"),
            "(payment_status.eq.paid,and(payment_method.eq.bank_transfer,payment_status.in.(pending,cancelled)))",
          );
          assert.equal(params.get("saju_chat_passes"), "is.null");
          const columns = params.get("select").split(",");
          assert.deepEqual(columns, [
            "id",
            "amount",
            "created_at",
            "depositor_name",
            "deposit_due_at",
            "payment_status",
            "saju_chat_passes()",
          ]);
          const matching = owned.filter(
            (row) =>
              (row.payment_status === "paid" ||
                (row.payment_method === "bank_transfer" &&
                  ["pending", "cancelled"].includes(row.payment_status))) &&
              !passes.some((pass) => pass.order_id === row.id),
          );
          if (issueBankDuringLoad) {
            passes.push({
              ...ownPass,
              id: "new-bank-pass",
              order_id: pendingBankId,
              payment_id: null,
            });
          }
          return Response.json(
            matching.map((row) =>
              Object.fromEntries(columns.map((key) => [key, row[key]])),
            ),
          );
        }

        if (url.pathname === "/rest/v1/rpc/issue_saju_chat_pass") {
          calls.push("issue");
          assert.equal(init.method, "POST");
          assert.equal(params.get("select"), "id");
          const { p_order_id: id } = JSON.parse(init.body);
          const order = orders.find((row) => row.id === id);
          if (failIssue || !order || order.payment_status !== "paid") {
            return Response.json({ message: paymentId }, { status: 400 });
          }
          // 기존 RPC처럼 주문 하나에 상담권 하나를 연결한다.
          let pass = passes.find((row) => row.order_id === id);
          if (!pass) {
            pass = {
              ...ownPass,
              id: `issued-${id}`,
              order_id: id,
              user_id: order.user_id,
              questions_used: 0,
            };
            passes.push(pass);
          }
          return Response.json({ id: pass.id });
        }

        calls.push("read-passes");
        assert.equal(url.pathname, "/rest/v1/saju_chat_passes");
        assert.equal(init.method, "GET");
        assert.equal(params.get("user_id"), `eq.${user.id}`);
        const columns = params.get("select").split(",");
        assert.ok(columns.includes("order_id"));
        assert.ok(!columns.includes("payment_id"));
        if (readError) return Response.json({}, { status: 500 });
        return Response.json(
          passes
            .filter(
              (row) => `eq.${row.user_id}` === url.searchParams.get("user_id"),
            )
            .map((row) =>
              Object.fromEntries(columns.map((key) => [key, row[key]])),
            ),
        );
      },
    },
  });

  const adapters = {
    "server-only": {},
    "next/cache": {
      revalidatePath(path) {
        refreshedPaths.push(path);
      },
    },
    "@/lib/ai-saju/feature": { isAiSajuChatEnabled: () => enabled },
    "@/lib/supabase/server": {
      async createClient() {
        return {
          auth: {
            async getUser() {
              calls.push("auth");
              return { data: { user }, error: authError };
            },
          },
        };
      },
    },
    "@/lib/supabase/admin": {
      createAdminClient() {
        calls.push("admin");
        return db;
      },
    },
  };
  return {
    load: loadModule("pass-history.ts", adapters).loadChatPassHistory,
    retry: loadModule("pass-issue-retry-action.ts", adapters)
      .retrySajuChatPassIssue,
    calls,
    refreshedPaths,
    passes,
    setIssueFailure(value) {
      failIssue = value;
    },
  };
}

test("회원별 상담권, 주문 UUID, 상태별 남은 질문만 반환한다", async () => {
  const { load, calls } = model();
  const result = await load();
  assert.equal(result.kind, "list");
  assert.deepEqual(calls, ["auth", "admin", "list-orders", "read-passes"]);
  assert.deepEqual(result.unissuedOrderIds, [unissuedOrderId]);
  assert.deepEqual(
    result.items.map(({ id, status, remaining }) => [id, status, remaining]),
    [
      ["own-pass", "사용 가능", 7],
      ["expired", "만료", 0],
      ["refunded", "환불", 0],
      ["used", "사용 완료", 0],
      ["bank-pass", "사용 가능", 7],
    ],
  );
  assert.equal(result.items[0].orderId, orderId);
  assert.equal(result.items[0].paidAt, "2026-12-01T00:00:00Z");
  assert.equal(result.items[0].expiresAt, "2099-01-01T00:00:00Z");
  assert.equal(result.items[3].orderId, null);
  assert.ok(!JSON.stringify(result).includes(paymentId));

  const otherResult = await model({ user: otherMember }).load();
  assert.equal(otherResult.kind, "list");
  assert.deepEqual(otherResult.unissuedOrderIds, [otherOrderId]);
  assert.deepEqual(
    otherResult.items.map(({ id }) => id),
    ["others-pass"],
  );
});

test("본인 무통장 주문의 입금 상태와 안내 링크 조건을 반환한다", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-09T02:00:00Z"));
  const result = await model().load();
  assert.equal(result.kind, "list");
  assert.deepEqual(result.bankOrders[0], {
    id: pendingBankId,
    amount: 9900,
    createdAt: "2026-12-09T01:00:00Z",
    depositorName: "가상입금자",
    depositDueAt,
    status: "입금 대기",
    isOverdue: false,
    canViewDepositGuide: true,
  });
  assert.deepEqual(
    result.bankOrders.map(({ id, status, canViewDepositGuide }) => [
      id,
      status,
      canViewDepositGuide,
    ]),
    [
      [pendingBankId, "입금 대기", true],
      [overdueBankId, "입금 기한 지남", true],
      [cancelledBankId, "미입금 취소", false],
    ],
  );
  assert.ok(!JSON.stringify(result).includes("다른 가상입금자"));
  const otherHistory = await model({ user: otherMember }).load();
  assert.deepEqual(
    otherHistory.bankOrders.map(({ id }) => id),
    [otherBankId],
  );
});

test("입금 기한과 현재 시각이 같으면 기한 지남으로 표시한다", async (t) => {
  t.mock.method(Date, "now", () => Date.parse(depositDueAt));
  const { bankOrders } = await model().load();
  const order = bankOrders.find(({ id }) => id === pendingBankId);
  assert.equal(order.status, "입금 기한 지남");
  assert.equal(order.isOverdue, true);
  assert.equal(order.canViewDepositGuide, true);
});

test("무통장 주문 조회 중에 발급된 상담권은 한 번만 표시한다", async () => {
  const result = await model({ issueBankDuringLoad: true }).load();
  assert.equal(result.kind, "list");
  assert.ok(!result.bankOrders.some(({ id }) => id === pendingBankId));
  assert.deepEqual(result.unissuedOrderIds, [unissuedOrderId]);
  assert.deepEqual(
    result.items.filter(({ orderId }) => orderId === pendingBankId),
    [
      {
        id: "new-bank-pass",
        orderId: pendingBankId,
        paidAt: "2026-12-01T00:00:00Z",
        expiresAt: "2099-01-01T00:00:00Z",
        status: "사용 가능",
        remaining: 7,
        questionsTotal: 10,
      },
    ],
  );
});

test("부분 환불을 준비하거나 반영한 상담권은 남은 질문이 0개다", async () => {
  const { load, passes } = model();
  for (const [paymentStatus, label] of [
    ["refund_pending", "환불 처리 중"],
    ["partially_refunded", "부분 환불"],
  ]) {
    passes[0].payment_status = paymentStatus;
    const result = await load();
    assert.equal(result.kind, "list");
    const item = result.items.find(({ id }) => id === "own-pass");
    assert.equal(item.status, label);
    assert.equal(item.remaining, 0);
  }
});

test("미로그인·익명 세션·인증 오류는 상담권을 조회하지 않는다", async () => {
  for (const session of [
    {
      user: null,
      authError: { name: "AuthSessionMissingError" },
      kind: "login",
    },
    { user: { ...member, is_anonymous: true }, kind: "login" },
    { authError: { name: "AuthRetryableFetchError" }, kind: "error" },
  ]) {
    const { load, calls } = model(session);
    assert.deepEqual(await load(), { kind: session.kind });
    assert.deepEqual(calls, ["auth"]);
  }
});

test("상담권 조회 오류는 빈 목록으로 표시하지 않는다", async () => {
  const { load } = model({ readError: true });
  assert.deepEqual(await load(), { kind: "error" });
});

test("발급 실패 뒤 다시 확인하면 상담권이 내역에 표시된다", async () => {
  const fixture = model();
  fixture.setIssueFailure(true);
  assert.match(await fixture.retry(unissuedOrderId), /다시 시도/);
  assert.deepEqual(fixture.refreshedPaths, []);
  assert.deepEqual((await fixture.load()).unissuedOrderIds, [unissuedOrderId]);

  fixture.setIssueFailure(false);
  assert.equal(await fixture.retry(unissuedOrderId), null);
  assert.deepEqual(fixture.refreshedPaths, ["/ai-saju/chat/history/passes"]);
  const history = await fixture.load();
  assert.deepEqual(history.unissuedOrderIds, []);
  const issued = history.items.find(
    ({ orderId }) => orderId === unissuedOrderId,
  );
  assert.equal(issued?.status, "사용 가능");
  assert.equal(issued?.remaining, 10);
});

test("동시에 발급을 확인해도 주문당 상담권은 하나만 생긴다", async () => {
  const { retry, passes, calls, refreshedPaths } = model();
  assert.deepEqual(
    await Promise.all([retry(unissuedOrderId), retry(unissuedOrderId)]),
    [null, null],
  );
  assert.equal(calls.filter((call) => call === "issue").length, 2);
  assert.equal(
    passes.filter((pass) => pass.order_id === unissuedOrderId).length,
    1,
  );
  assert.equal(refreshedPaths.length, 2);
});

test("이미 발급된 주문은 기존 상담권을 유지하고 내역을 갱신한다", async () => {
  const { retry, passes, refreshedPaths } = model();
  const before = structuredClone(passes);
  assert.equal(await retry(orderId), null);
  assert.deepEqual(passes, before);
  assert.deepEqual(refreshedPaths, ["/ai-saju/chat/history/passes"]);
});

test("타인·미결제·환불 주문은 발급 RPC를 호출하지 않는다", async () => {
  const { retry, calls, refreshedPaths } = model();
  for (const id of [otherOrderId, unpaidOrderId, refundedOrderId]) {
    assert.match(await retry(id), /확인할 수 있는 주문이 없어요/);
  }
  assert.equal(calls.filter((call) => call === "read-order").length, 3);
  assert.ok(!calls.includes("issue"));
  assert.deepEqual(refreshedPaths, []);
});

test("미로그인·익명 세션·잘못된 UUID·기능 꺼짐은 주문을 조회하지 않는다", async () => {
  for (const [options, id] of [
    [{ user: null }, unissuedOrderId],
    [{ user: { ...member, is_anonymous: true } }, unissuedOrderId],
    [{ authError: { name: "AuthRetryableFetchError" } }, unissuedOrderId],
    [{}, `${unissuedOrderId}\n`],
    [{ enabled: false }, unissuedOrderId],
  ]) {
    const { retry, calls, refreshedPaths } = model(options);
    assert.equal(typeof (await retry(id)), "string");
    assert.ok(!calls.includes("admin"));
    assert.deepEqual(refreshedPaths, []);
  }
});
