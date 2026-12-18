import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import ts from "typescript";

const route = ts.transpileModule(
  readFileSync(
    new URL("../app/api/kcp/return/route.ts", import.meta.url),
    "utf8",
  ),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;

const origin = "https://shop.example.test";
const dbOrigin = "https://db.example.test";
const reportId = "a1111111-1111-4111-8111-111111111111";
const chatId = "b2222222-2222-4222-8222-222222222222";
const tno = "01234567890123";
const merchantNo = (chat) =>
  `${chat ? "c" : "r"}${(chat ? chatId : reportId).replaceAll("-", "")}`;

function paymentForm(chat, fields = {}) {
  const body = new URLSearchParams({
    ordr_idxx: merchantNo(chat),
    res_cd: "0000",
    enc_data: "fixture-data+/=",
    enc_info: "fixture-info+=/",
    tran_cd: "00100000",
    good_mny: "1",
    pay_type: "PABK",
    tno: "not-an-approved-tno",
    card_no: "fixture-card",
  });
  for (const [key, value] of Object.entries(fields)) {
    body.delete(key);
    if (value !== null) {
      for (const entry of Array.isArray(value) ? value : [value]) {
        body.append(key, entry);
      }
    }
  }
  return new Request(`${origin}/api/kcp/return?ignored=1`, {
    method: "POST",
    body,
  });
}

function assertRedirect(
  response,
  { chat = false, code, id = chat ? chatId : reportId } = {},
) {
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  const query = new URLSearchParams();
  if (id) query.set("order", id);
  query.set("result", code ? "failed" : "paid");
  if (code) query.set("code", code);
  assert.equal(
    response.headers.get("location"),
    `/ai-saju${chat ? "/chat" : ""}/pay/return?${query}`,
  );
}

function setup(options = {}) {
  const chat = options.chat ?? false;
  const id = chat ? chatId : reportId;
  const orderNo = merchantNo(chat);
  const env = options.env ?? "test";
  const order = {
    id,
    payment_id: orderNo,
    payment_method: `kcp_${env}`,
    payment_status: "pending",
    kcp_tno: null,
    kcp_approval_started_at: null,
    amount: chat ? 9900 : 24000,
    ...options.order,
  };
  const calls = [];
  const scheduled = [];
  const logs = [];
  const db = createClient(dbOrigin, "fixture", {
    auth: { persistSession: false, autoRefreshToken: false },
    db: { retry: false },
    global: {
      async fetch(input, init) {
        const url = new URL(input);
        assert.equal(url.origin, dbOrigin);
        assert.equal(
          url.pathname,
          `/rest/v1/${chat ? "saju_chat_orders" : "saju_orders"}`,
        );
        const filters = new URLSearchParams(url.search);
        filters.delete("select");
        const matches = [...filters].every(
          ([key, filter]) =>
            filter === (order[key] === null ? "is.null" : `eq.${order[key]}`),
        );
        if (init.method === "GET") {
          calls.push("read");
          const row = { ...order };
          await options.afterRead?.();
          return Response.json(matches ? [row] : []);
        }

        calls.push("claim");
        assert.equal(init.method, "PATCH");
        assert.deepEqual(Object.fromEntries(filters), {
          id: `eq.${id}`,
          payment_id: `eq.${orderNo}`,
          payment_method: `eq.${order.payment_method}`,
          payment_status: "eq.pending",
          amount: `eq.${order.amount}`,
          kcp_approval_started_at: "is.null",
        });
        const update = JSON.parse(init.body);
        assert.deepEqual(Object.keys(update), ["kcp_approval_started_at"]);
        assert.ok(Number.isFinite(Date.parse(update.kcp_approval_started_at)));
        if (!matches) return Response.json([]);
        Object.assign(order, update);
        return Response.json([{ id }]);
      },
    },
  });

  const paid = (approval) => {
    assert.deepEqual(approval, { orderNo, tno, amount: order.amount });
    order.payment_status = "paid";
    order.kcp_tno = tno;
  };
  const confirm = (kind) => async (approval) => {
    calls.push(`save ${kind}`);
    assert.equal(kind, chat ? "chat" : "report");
    if (options.save) return options.save(approval, paid);
    paid(approval);
    return chat
      ? { ok: true, passId: "fixture-pass-id" }
      : { ok: true, orderId: id };
  };
  const modules = {
    "next/server": { after: (task) => scheduled.push(task) },
    "@/lib/ai-saju/access": {
      async grantSajuAccess(ids) {
        assert.deepEqual(ids, [id]);
        calls.push("grant");
      },
    },
    "@/lib/ai-saju/chat/pass-payment": {
      confirmSajuChatKcpPassPayment: confirm("chat"),
    },
    "@/lib/ai-saju/order-actions": { confirmSajuKcpPayment: confirm("report") },
    "@/lib/ai-saju/report": {
      async generateSajuReport(orderId) {
        assert.equal(orderId, id);
        assert.equal(order.payment_status, "paid");
        calls.push("generate");
        return options.generate?.() ?? { ok: true, status: "completed" };
      },
    },
    "@/lib/payments/kcp": {
      async approveKcpPayment(approval) {
        calls.push("approve");
        assert.ok(order.kcp_approval_started_at);
        assert.deepEqual(approval, {
          orderNo,
          amount: order.amount,
          payType: "PACA",
          tranCd: "00100000",
          encData: "fixture-data+/=",
          encInfo: "fixture-info+=/",
        });
        return options.approve
          ? options.approve()
          : { ok: true, tno, amount: order.amount, cardName: "fixture-card" };
      },
      async cancelKcpPayment(input) {
        calls.push(`cancel ${input.reason}`);
        assert.deepEqual(input, { tno, reason: input.reason });
        return options.cancel?.() ?? { ok: true };
      },
    },
    "@/lib/supabase/admin": { createAdminClient: () => db },
  };
  const exports = {};
  new Function("require", "exports", "process", "console", route)(
    (name) => {
      assert.ok(Object.hasOwn(modules, name), `unexpected import: ${name}`);
      return modules[name];
    },
    exports,
    { env: { KCP_ENV: env } },
    { error: (...args) => logs.push(args) },
  );
  return {
    submit: (fields) => exports.POST(paymentForm(chat, fields)),
    POST: exports.POST,
    order,
    calls,
    scheduled,
    logs,
  };
}

test("결과지: DB 금액으로 승인하고 저장한 뒤 열람 권한을 주고 결과지를 생성한다", async () => {
  const { submit, calls, scheduled, order } = setup();
  assertRedirect(await submit());
  assert.deepEqual(calls, ["read", "claim", "approve", "save report", "grant"]);
  assert.equal(order.kcp_tno, tno);
  assert.equal(scheduled.length, 1);
  await scheduled[0]();
  assert.equal(calls.at(-1), "generate");

  assertRedirect(await submit());
  assert.equal(scheduled.length, 1);
  assert.deepEqual(calls.slice(5), ["generate", "read"]);
});

test("상담권: 운영 모드 카드 주문을 승인·발급하고 상담권 주문 주소로 보낸다", async () => {
  const { submit, calls, scheduled, order } = setup({
    chat: true,
    env: "live",
  });
  assertRedirect(await submit(), { chat: true });
  assertRedirect(await submit(), { chat: true });
  assert.equal(order.kcp_tno, tno);
  assert.deepEqual(calls, ["read", "claim", "approve", "save chat", "read"]);
  assert.deepEqual(scheduled, []);
});

test("이미 결제된 결과지 번호만으로는 열람 쿠키를 발급하지 않는다", async () => {
  const { submit, calls, scheduled } = setup({
    order: { payment_status: "paid", kcp_tno: tno },
  });
  assertRedirect(await submit());
  assert.deepEqual(calls, ["read"]);
  assert.deepEqual(scheduled, []);
});

test("결제창 인증 실패·손님 취소는 암호문 없이 받고 승인이나 취소를 요청하지 않는다", async () => {
  for (const chat of [false, true]) {
    const { submit, calls } = setup({ chat });
    assertRedirect(
      await submit({
        res_cd: "3001",
        enc_data: null,
        enc_info: null,
        tran_cd: null,
      }),
      { chat, code: "cancelled" },
    );
    assert.deepEqual(calls, []);
  }
});

test("승인 거절 또는 통신 실패 뒤 같은 주문의 승인 요청을 반복하지 않는다", async () => {
  for (const code of ["8350", "network"]) {
    const { submit, calls, order } = setup({
      approve: () => ({
        ok: false,
        code,
        message: "unsanitized gateway message",
      }),
    });
    assertRedirect(await submit(), { code: "approve_failed" });
    assertRedirect(await submit(), { code: "approve_failed" });
    assert.equal(order.payment_status, "pending");
    assert.deepEqual(calls, ["read", "claim", "approve", "read"]);
  }
});

test("승인 금액이 다르면 DB에 저장하지 않고 전체 취소한다", async () => {
  for (const approve of [
    () => ({ ok: false, needsCancel: true, tno }),
    () => ({ ok: true, tno, amount: 1 }),
  ]) {
    const { submit, calls } = setup({ approve });
    assertRedirect(await submit(), { code: "amount_mismatch" });
    assert.deepEqual(calls, [
      "read",
      "claim",
      "approve",
      "cancel amount_mismatch",
    ]);
  }
});

test("승인 거래번호가 있지만 승인 응답이 불완전하면 전체 취소한다", async () => {
  const { submit, calls } = setup({
    approve: () => ({ ok: false, code: "invalid_response", tno }),
  });
  assertRedirect(await submit(), { code: "approve_failed" });
  assert.deepEqual(calls, [
    "read",
    "claim",
    "approve",
    "cancel approve_failed",
  ]);
});

test("저장 실패 응답은 결과지·상담권 모두 전체 취소하고 동일 실패 주소를 사용한다", async () => {
  for (const chat of [false, true]) {
    for (const reason of [
      "not_found",
      "amount_mismatch",
      "already_paid_other",
      "failed",
    ]) {
      const { submit, calls, order } = setup({
        chat,
        save: () => ({ ok: false, reason }),
      });
      assertRedirect(await submit(), { chat, code: "save_failed" });
      assert.equal(calls.at(-1), "cancel save_failed");
      assert.equal(order.kcp_tno, null);
      assert.ok(!calls.includes("grant"));
    }
  }
});

test("저장 응답이 끊겼어도 DB에 같은 거래번호가 기록됐으면 취소하지 않는다", async () => {
  const { submit, calls } = setup({
    save(approval, paid) {
      paid(approval);
      throw new Error("fixture save response lost");
    },
  });
  assertRedirect(await submit());
  assert.deepEqual(calls, [
    "read",
    "claim",
    "approve",
    "save report",
    "read",
    "grant",
  ]);
});

test("전체 취소 실패 로그에는 주문 아이디와 승인 거래번호만 남긴다", async () => {
  for (const cancel of [
    () => ({ ok: false, message: "fixture-info and fixture-card" }),
    () => {
      throw new Error("fixture-data");
    },
  ]) {
    const { submit, logs } = setup({
      approve: () => ({ ok: false, needsCancel: true, tno }),
      cancel,
    });
    assertRedirect(await submit(), { code: "amount_mismatch" });
    assert.deepEqual(logs, [["kcp-return cancel_failed", reportId, tno]]);
  }
});

test("상담권 발급이 실패해도 결제를 유지하고 발급만 다시 시도할 수 있게 한다", async () => {
  const { submit, calls, order } = setup({
    chat: true,
    save(approval, paid) {
      paid(approval);
      return { ok: false, reason: "issue_failed" };
    },
  });
  assertRedirect(await submit(), { chat: true });
  assert.equal(order.payment_status, "paid");
  assert.deepEqual(calls, ["read", "claim", "approve", "save chat"]);
});

test("결과지 생성 실패는 저장된 결제를 취소하지 않는다", async () => {
  const { submit, calls, scheduled, order } = setup({
    generate: () => ({ ok: false, error: "provider_error" }),
  });
  assertRedirect(await submit());
  await scheduled[0]();
  assert.equal(order.payment_status, "paid");
  assert.deepEqual(calls, [
    "read",
    "claim",
    "approve",
    "save report",
    "grant",
    "generate",
  ]);
});

test(
  "동시 POST가 둘 다 대기 상태를 읽어도 DB 선점에 성공한 하나만 승인·저장한다",
  { timeout: 5000 },
  async () => {
    let releaseReads;
    const readsReady = new Promise((resolve) => {
      releaseReads = resolve;
    });
    let releaseApproval;
    const approvalReady = new Promise((resolve) => {
      releaseApproval = resolve;
    });
    let reads = 0;
    const { submit, calls } = setup({
      async afterRead() {
        if (++reads === 2) releaseReads();
        await readsReady;
      },
      async approve() {
        await approvalReady;
        return { ok: true, tno, amount: 24000 };
      },
    });
    const a = submit();
    const b = submit();
    try {
      assertRedirect(await Promise.race([a, b]), { code: "approve_failed" });
      assert.equal(calls.filter((call) => call === "claim").length, 2);
    } finally {
      releaseApproval();
    }
    const responses = await Promise.all([a, b]);
    assertRedirect(
      responses.find((response) =>
        response.headers.get("location").endsWith("=paid"),
      ),
    );
    assert.equal(calls.filter((call) => call === "approve").length, 1);
    assert.equal(calls.filter((call) => call === "save report").length, 1);
    assert.equal(calls.filter((call) => call === "grant").length, 1);
  },
);

test("지원하지 않는 본문, 주문번호 형식 및 누락·중복 승인 필드를 거부한다", async () => {
  const { POST, submit, calls } = setup();
  const brokenBody = new Request(
    `${origin}/api/kcp/return?ordr_idxx=${merchantNo(false)}`,
    {
      method: "POST",
      body: "not a form",
    },
  );
  assertRedirect(await POST(brokenBody), { code: "invalid", id: null });
  for (const ordr_idxx of [
    null,
    "x" + merchantNo(false).slice(1),
    `${merchantNo(false)}\n`,
    ["broken", merchantNo(false)],
  ]) {
    assertRedirect(await submit({ ordr_idxx }), { code: "invalid", id: null });
  }
  for (const fields of [
    { res_cd: null },
    { res_cd: ["0000", "3001"] },
    { enc_data: " " },
    { enc_info: null },
    { tran_cd: "0010000X" },
  ]) {
    assertRedirect(await submit(fields), { code: "invalid" });
  }
  assert.deepEqual(calls, []);
});

test("DB 주문번호와 상태·결제수단이 맞는 주문만 KCP에 보낸다", async () => {
  for (const order of [
    { payment_id: "another-order" },
    { payment_method: "bank_transfer" },
    { payment_method: "portone_test" },
    { payment_status: "refunded", kcp_tno: tno },
    { amount: 0 },
  ]) {
    const { submit, calls } = setup({ order });
    assertRedirect(await submit(), { code: "invalid" });
    assert.deepEqual(calls, ["read"]);
  }
  const { submit, calls, order } = setup({
    order: { payment_method: "kcp_live" },
  });
  assertRedirect(await submit(), { code: "approve_failed" });
  assert.deepEqual(calls, ["read"]);
  assert.equal(order.kcp_approval_started_at, null);
});
