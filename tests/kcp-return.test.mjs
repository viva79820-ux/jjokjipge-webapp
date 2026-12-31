import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import ts from "typescript";

function compile(path, ...parameters) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  return new Function(...parameters, outputText);
}

const loadReturn = compile(
  "../app/api/kcp/return/route.ts",
  "require",
  "exports",
  "process",
  "console",
);
const loadNotice = compile(
  "../lib/email/notify-admin.ts",
  "require",
  "exports",
  "process",
  "console",
);
const noticeMessage = {};
compile("../lib/email/admin-notice-message.ts", "exports")(noticeMessage);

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
  {
    chat = false,
    code,
    id = chat ? chatId : reportId,
    path = `/ai-saju${chat ? "/chat" : ""}/pay/return`,
  } = {},
) {
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  const query = new URLSearchParams();
  if (id) query.set("order", id);
  query.set("result", code ? "failed" : "paid");
  if (code) query.set("code", code);
  assert.equal(response.headers.get("location"), `${path}?${query}`);
}

const receivedAt = "2026-12-31T03:05:00Z";
const fixtureOrderDetails = {
  reservations: {
    columns:
      "reservation_no,product_name,price,starts_at,created_at,counselors(name)",
    row: {
      reservation_no: "R-20261231-0001",
      product_name: "전화 사주 30분",
      price: 27000,
      starts_at: "2026-12-31T06:00:00Z",
      counselors: { name: "가상 상담사" },
    },
  },
  orders: {
    columns: "order_no,total,created_at,order_items(product_name,quantity)",
    row: {
      order_no: "O-20261231-0001",
      total: "18500.00",
      order_items: [{ product_name: "가상 부적", quantity: 2 }],
    },
  },
  saju_orders: {
    columns: "order_no,product_name,amount,created_at",
    row: {
      order_no: "A-20261231-0001",
      product_name: "가상 사주 결과지",
      amount: 24000,
    },
  },
  saju_chat_orders: {
    columns: "id,amount,created_at",
    row: { id: chatId, amount: 9900 },
  },
};

function loadRoute(modules, env, options = {}) {
  const exports = {};
  const logs = [];
  const notices = { scheduled: [], reads: [], mail: [] };
  const console = { error: (...args) => logs.push(args) };
  const notify = {};
  const noticeModules = {
    "server-only": {},
    "next/server": {
      after(task) {
        if (options.failSchedule) throw new Error("fixture schedule failure");
        notices.scheduled.push(task);
      },
    },
    "@/lib/site-origin": { productionOrigin: origin },
    "@/lib/supabase/admin": {
      createAdminClient() {
        return createClient(dbOrigin, "fixture", {
          auth: { persistSession: false, autoRefreshToken: false },
          db: { retry: false },
          global: {
            async fetch(input, init) {
              const url = new URL(input);
              const table = url.pathname.split("/").at(-1);
              notices.reads.push([table, Object.fromEntries(url.searchParams)]);
              assert.equal(url.origin, dbOrigin);
              assert.equal(init.method, "GET");
              if (options.failRead) {
                return Response.json(
                  { message: "fixture private data" },
                  { status: 403 },
                );
              }
              return Response.json([
                { ...fixtureOrderDetails[table].row, created_at: receivedAt },
              ]);
            },
          },
        });
      },
    },
    "./admin-notice-message": noticeMessage,
    "./send-resend": {
      async sendResendMail(mail) {
        notices.mail.push(mail);
        if (options.failSend) throw new Error("fixture private data");
        return { ok: true };
      },
    },
  };
  loadNotice(
    (name) => noticeModules[name],
    notify,
    {
      env: options.noRecipient
        ? {}
        : { ADMIN_NOTICE_EMAILS: "admin@example.test" },
    },
    console,
  );
  loadReturn(
    (name) => {
      if (name === "@/lib/email/notify-admin") return notify;
      assert.ok(Object.hasOwn(modules, name), `unexpected import: ${name}`);
      return modules[name];
    },
    exports,
    { env: { KCP_ENV: env } },
    console,
  );
  return { POST: exports.POST, logs, notices };
}

async function assertOneNotice(notices, { table, kind, id, subject, amount }) {
  assert.equal(notices.scheduled.length, 1);
  assert.deepEqual(notices.reads, []);
  assert.deepEqual(notices.mail, []);
  await notices.scheduled[0]();
  assert.deepEqual(notices.reads, [
    [
      table,
      {
        select: fixtureOrderDetails[table].columns,
        id: `eq.${id}`,
        ...(table === "orders" ? { "order_items.order": "line_no.asc" } : {}),
      },
    ],
  ]);
  assert.equal(notices.mail.length, 1);
  const [mail] = notices.mail;
  assert.equal(mail.to, "admin@example.test");
  assert.equal(mail.idempotencyKey, `admin-notice/card/${kind}/${id}/1`);
  assert.equal(mail.subject, `${subject} · 카드 결제 완료`);
  assert.ok(mail.text.includes(`카드 결제 금액: ${amount}`));
  assert.ok(!JSON.stringify(mail).includes(tno));
  return mail;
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

        assert.equal(init.method, "PATCH");
        const update = JSON.parse(init.body);
        assert.deepEqual(Object.keys(update), ["kcp_approval_started_at"]);
        if (update.kcp_approval_started_at === null) {
          calls.push("release");
          assert.deepEqual(Object.fromEntries(filters), {
            id: `eq.${id}`,
            payment_id: `eq.${orderNo}`,
            payment_method: `eq.${order.payment_method}`,
            payment_status: "eq.pending",
            kcp_tno: "is.null",
          });
          if (matches) Object.assign(order, update);
          return new Response(null, { status: 204 });
        }

        calls.push("claim");
        assert.deepEqual(Object.fromEntries(filters), {
          id: `eq.${id}`,
          payment_id: `eq.${orderNo}`,
          payment_method: `eq.${order.payment_method}`,
          payment_status: "eq.pending",
          amount: `eq.${order.amount}`,
          kcp_approval_started_at: "is.null",
        });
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
    "@/lib/orders/kcp-confirm": {},
    "@/lib/reservations/kcp-confirm": {},
    "@/lib/reservations/kcp-reservation": {},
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
  const { POST, logs, notices } = loadRoute(modules, env, options.notice);
  return {
    submit: (fields) => POST(paymentForm(chat, fields)),
    POST,
    order,
    calls,
    scheduled,
    logs,
    notices,
  };
}

test("결과지: DB 금액으로 승인하고 저장한 뒤 열람 권한을 주고 결과지를 생성한다", async () => {
  const { submit, calls, scheduled, order, notices } = setup();
  assertRedirect(await submit());
  assert.deepEqual(calls, ["read", "claim", "approve", "save report", "grant"]);
  assert.equal(order.kcp_tno, tno);
  assert.equal(scheduled.length, 1);
  await scheduled[0]();
  assert.equal(calls.at(-1), "generate");

  assertRedirect(await submit());
  assert.equal(scheduled.length, 1);
  assert.deepEqual(calls.slice(5), ["generate", "read"]);
  const mail = await assertOneNotice(notices, {
    table: "saju_orders",
    kind: "saju-report",
    id: reportId,
    subject: "[쪽집게천사] 새 AI 사주 결과지 주문 · 24,000원 · A-20261231-0001",
    amount: "24,000원",
  });
  assert.match(mail.text, /상품: 가상 사주 결과지/);
});

test("상담권: 운영 모드 카드 주문을 승인·발급하고 상담권 주문 주소로 보낸다", async () => {
  const { submit, calls, scheduled, order, notices } = setup({
    chat: true,
    env: "live",
  });
  assertRedirect(await submit(), { chat: true });
  assertRedirect(await submit(), { chat: true });
  assert.equal(order.kcp_tno, tno);
  assert.deepEqual(calls, ["read", "claim", "approve", "save chat", "read"]);
  assert.deepEqual(scheduled, []);
  const mail = await assertOneNotice(notices, {
    table: "saju_chat_orders",
    kind: "saju-chat",
    id: chatId,
    subject: `[쪽집게천사] 새 AI 대화 상담권 주문 · 9,900원 · ${chatId}`,
    amount: "9,900원",
  });
  assert.match(mail.text, /상담권은 자동으로 발급돼요/);
});

test("이미 결제된 결과지 번호만으로는 열람 쿠키를 발급하지 않는다", async () => {
  const { submit, calls, scheduled, notices } = setup({
    order: { payment_status: "paid", kcp_tno: tno },
  });
  assertRedirect(await submit());
  assert.deepEqual(calls, ["read"]);
  assert.deepEqual(scheduled, []);
  assert.deepEqual(notices.scheduled, []);
});

test("결제창 인증 실패·손님 취소는 암호문 없이 받고 승인이나 취소를 요청하지 않는다", async () => {
  for (const chat of [false, true]) {
    const { submit, calls, notices } = setup({ chat });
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
    assert.deepEqual(notices.scheduled, []);
  }
});

const unresolvedApprovalCodes = [
  null, // 승인 호출 자체가 시간 초과
  "network",
  "http",
  "invalid_response",
  "8044", // KCP가 외부 서버 응답을 받기 전에 시간 초과
  "CC72", // 카드사 시간 초과
  "8128", // 중복 거래는 원래 결제 결과를 알려 주지 않는다.
  "ZZZZ",
  "V000", // 가상계좌 발급 성공
];

for (const chat of [false, true]) {
  const name = chat ? "상담권" : "결과지";

  test(`${name}: 명확한 승인 거절 뒤 선점을 풀고 다음 승인을 허용한다`, async () => {
    let first = true;
    const { submit, calls, order, notices } = setup({
      chat,
      approve: () => {
        if (!first) return { ok: true, tno, amount: order.amount };
        first = false;
        return { ok: false, code: chat ? "CC07" : "8350" };
      },
    });
    assertRedirect(await submit(), { chat, code: "approve_failed" });
    assert.equal(order.payment_status, "pending");
    assert.equal(order.kcp_approval_started_at, null);
    assert.deepEqual(calls, ["read", "claim", "approve", "release"]);
    assert.deepEqual(notices.scheduled, []);
    assertRedirect(await submit(), { chat });
    assert.equal(order.payment_status, "paid");
  });

  test(`${name}: 거절을 확정할 수 없는 응답은 선점을 유지한다`, async () => {
    for (const code of unresolvedApprovalCodes) {
      const { submit, calls, order, notices } = setup({
        chat,
        approve: () => {
          if (code === null) throw new DOMException("timeout", "TimeoutError");
          return { ok: false, code };
        },
      });
      assertRedirect(await submit(), { chat, code: "approve_failed" });
      const claim = order.kcp_approval_started_at;
      assert.ok(claim);
      assertRedirect(await submit(), { chat, code: "approve_failed" });
      assert.equal(order.payment_status, "pending");
      assert.equal(order.kcp_approval_started_at, claim);
      assert.deepEqual(calls, ["read", "claim", "approve", "read"]);
      assert.deepEqual(notices.scheduled, []);
    }
  });
}

test("승인 금액이 다르면 DB에 저장하지 않고 전체 취소한다", async () => {
  for (const chat of [false, true]) {
    for (const approve of [
      () => ({ ok: false, needsCancel: true, tno }),
      () => ({ ok: true, tno, amount: 1 }),
    ]) {
      const { submit, calls, notices } = setup({ chat, approve });
      assertRedirect(await submit(), { chat, code: "amount_mismatch" });
      assert.deepEqual(calls, [
        "read",
        "claim",
        "approve",
        "cancel amount_mismatch",
      ]);
      assert.deepEqual(notices.scheduled, []);
    }
  }
});

test("승인 거래번호가 있지만 승인 응답이 불완전하면 전체 취소한다", async () => {
  const { submit, calls, notices } = setup({
    approve: () => ({ ok: false, code: "invalid_response", tno }),
  });
  assertRedirect(await submit(), { code: "approve_failed" });
  assert.deepEqual(calls, [
    "read",
    "claim",
    "approve",
    "cancel approve_failed",
  ]);
  assert.deepEqual(notices.scheduled, []);
});

test("저장 실패 응답은 결과지·상담권 모두 전체 취소하고 동일 실패 주소를 사용한다", async () => {
  for (const chat of [false, true]) {
    for (const reason of [
      "not_found",
      "amount_mismatch",
      "already_paid_other",
      "failed",
    ]) {
      const { submit, calls, order, notices } = setup({
        chat,
        save: () => ({ ok: false, reason }),
      });
      assertRedirect(await submit(), { chat, code: "save_failed" });
      assert.equal(calls.at(-1), "cancel save_failed");
      assert.equal(order.kcp_tno, null);
      assert.ok(!calls.includes("grant"));
      assert.deepEqual(notices.scheduled, []);
    }
  }
});

test("저장 응답이 끊겼어도 DB에 같은 거래번호가 기록됐으면 취소하지 않는다", async () => {
  for (const chat of [false, true]) {
    const { submit, calls, notices } = setup({
      chat,
      save(approval, paid) {
        paid(approval);
        throw new Error("fixture save response lost");
      },
    });
    assertRedirect(await submit(), { chat });
    assert.deepEqual(calls, [
      "read",
      "claim",
      "approve",
      chat ? "save chat" : "save report",
      "read",
      ...(chat ? [] : ["grant"]),
    ]);
    assertRedirect(await submit(), { chat });
    assert.equal(notices.scheduled.length, 1);
    await notices.scheduled[0]();
    assert.equal(notices.mail.length, 1);
  }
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
  const { submit, calls, order, notices } = setup({
    chat: true,
    save(approval, paid) {
      paid(approval);
      return { ok: false, reason: "issue_failed" };
    },
  });
  assertRedirect(await submit(), { chat: true });
  assert.equal(order.payment_status, "paid");
  assert.deepEqual(calls, ["read", "claim", "approve", "save chat"]);
  assertRedirect(await submit(), { chat: true });
  const mail = await assertOneNotice(notices, {
    table: "saju_chat_orders",
    kind: "saju-chat",
    id: chatId,
    subject: `[쪽집게천사] 새 AI 대화 상담권 주문 · 9,900원 · ${chatId}`,
    amount: "9,900원",
  });
  assert.match(mail.html, /상담권 확인이 필요해요/);
  assert.match(mail.text, /카드 결제는 끝났지만 상담권이 발급되지 않았어요/);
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

for (const [scenario, notice, reads, sends, log] of [
  ["조회 실패", { failRead: true }, 1, 0, "details_failed"],
  ["발송 실패", { failSend: true }, 1, 1, "send_failed"],
  ["받는 사람 없음", { noRecipient: true }, 0, 0],
  ["응답 후 작업 등록 실패", { failSchedule: true }, 0, 0, "schedule_failed"],
]) {
  test(`결과지: 관리자 메일 ${scenario}에도 결제와 결과지 생성을 유지한다`, async () => {
    const { submit, calls, scheduled, order, notices, logs } = setup({
      notice,
    });
    assertRedirect(await submit());
    assert.deepEqual(notices.reads, []);
    assert.deepEqual(notices.mail, []);
    assert.equal(notices.scheduled.length, reads);
    await Promise.all(
      [...notices.scheduled, ...scheduled].map((task) => task()),
    );
    assert.equal(notices.reads.length, reads);
    assert.equal(notices.mail.length, sends);
    assert.deepEqual(logs, log ? [["admin-notice:saju-report", log]] : []);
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
}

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
    const { submit, calls, notices } = setup({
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
    assert.equal(notices.scheduled.length, 1);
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

function setupCheckout(booking, options = {}) {
  const kind = booking ? "b" : "s";
  const id = booking
    ? "d4444444-4444-4444-8444-444444444444"
    : "e3333333-3333-4333-8333-333333333333";
  const orderNo = `${kind}${id.replaceAll("-", "")}`;
  const path = booking ? "/booking/pay/return" : "/shop/order/pay/return";
  const env = booking ? "live" : "test";
  const paidStatus = booking ? "confirmed" : "payment_confirmed";
  const amount = booking ? 27000 : 18500;
  const row = {
    id,
    kcp_order_no: orderNo,
    payment_method: `kcp_${env}`,
    status: "pending_payment",
    kcp_tno: null,
    kcp_approval_started_at: null,
    kcp_hold_until: booking ? "2026-12-18T04:30:00Z" : null,
    [booking ? "price" : "total"]: booking ? amount : `${amount}.00`,
    ...options.row,
  };
  const calls = [];
  const db = createClient(dbOrigin, "fixture", {
    auth: { persistSession: false, autoRefreshToken: false },
    db: { retry: false },
    global: {
      async fetch(input, init) {
        const url = new URL(input);
        assert.equal(url.origin, dbOrigin);
        if (url.pathname === "/rest/v1/rpc/release_shop_kcp_approval") {
          assert.equal(booking, false);
          assert.equal(init.method, "POST");
          assert.deepEqual(JSON.parse(init.body), { p_order_no: orderNo });
          calls.push("release");
          if (options.releaseError)
            return Response.json({ code: "PGRST202" }, { status: 404 });
          const pending =
            row.status === "pending_payment" && row.kcp_tno === null;
          if (pending) row.kcp_approval_started_at = null;
          return Response.json(pending);
        }
        assert.equal(
          url.pathname,
          `/rest/v1/${booking ? "reservations" : "orders"}`,
        );
        if (init.method === "PATCH") {
          assert.equal(booking, true);
          assert.deepEqual(JSON.parse(init.body), {
            kcp_approval_started_at: null,
          });
          assert.deepEqual(Object.fromEntries(url.searchParams), {
            id: `eq.${id}`,
            kcp_order_no: `eq.${orderNo}`,
            payment_method: `eq.kcp_${env}`,
            status: "eq.pending_payment",
            kcp_tno: "is.null",
          });
          calls.push("release");
          if (row.status === "pending_payment" && row.kcp_tno === null)
            row.kcp_approval_started_at = null;
          return new Response(null, { status: 204 });
        }

        calls.push("read");
        assert.equal(init.method, "GET");
        assert.deepEqual(Object.fromEntries(url.searchParams), {
          select: `amount:${booking ? "price" : "total"},payment_method,status,kcp_tno`,
          id: `eq.${id}`,
          kcp_order_no: `eq.${orderNo}`,
        });
        if (row.id !== id || row.kcp_order_no !== orderNo)
          return Response.json([]);
        return Response.json([
          {
            amount: booking ? row.price : row.total,
            payment_method: row.payment_method,
            status: row.status,
            kcp_tno: row.kcp_tno,
          },
        ]);
      },
    },
  });
  const settled = () =>
    Object.assign(row, {
      status: paidStatus,
      kcp_tno: tno,
      kcp_hold_until: null,
    });
  const claim = (expectedKind) => async (input) => {
    calls.push(`claim ${expectedKind}`);
    assert.equal(expectedKind, kind);
    assert.deepEqual(input, { orderNo });
    if (options.claim) return options.claim(row, settled);
    if (row.kcp_approval_started_at) return false;
    row.kcp_approval_started_at = new Date().toISOString();
    return true;
  };
  const confirm = (expectedKind) => async (input) => {
    calls.push(`save ${expectedKind}`);
    assert.equal(expectedKind, kind);
    assert.deepEqual(input, { orderNo, tno, amount });
    if (options.save) return options.save(row, settled);
    settled();
    return booking
      ? { ok: true, reservationId: id }
      : { ok: true, orderId: id };
  };
  const { POST, logs, notices } = loadRoute(
    {
      "next/server": {},
      "@/lib/ai-saju/access": {},
      "@/lib/ai-saju/chat/pass-payment": {},
      "@/lib/ai-saju/order-actions": {},
      "@/lib/ai-saju/report": {},
      "@/lib/orders/kcp-confirm": {
        claimShopKcpApproval: claim("s"),
        confirmShopKcpPayment: confirm("s"),
      },
      "@/lib/reservations/kcp-confirm": {
        claimKcpReservationApproval: claim("b"),
        confirmKcpReservation: confirm("b"),
      },
      "@/lib/reservations/kcp-reservation": {
        async abandonKcpReservation(input) {
          calls.push("abandon");
          assert.equal(kind, "b");
          assert.deepEqual(input, { orderNo });
          if (options.abandon) return options.abandon();
          if (row.status !== "pending_payment" || row.kcp_tno !== null)
            return false;
          Object.assign(row, { status: "cancelled", kcp_hold_until: null });
          return true;
        },
      },
      "@/lib/payments/kcp": {
        async approveKcpPayment(input) {
          calls.push("approve");
          assert.ok(row.kcp_approval_started_at);
          assert.deepEqual(input, {
            orderNo,
            amount,
            payType: "PACA",
            tranCd: "00100000",
            encData: "fixture-data+/=",
            encInfo: "fixture-info+=/",
          });
          return options.approve?.(amount) ?? { ok: true, tno, amount };
        },
        async cancelKcpPayment(input) {
          calls.push(`cancel ${input.reason}`);
          assert.deepEqual(input, { tno, reason: input.reason });
          return options.cancel?.() ?? { ok: true };
        },
      },
      "@/lib/supabase/admin": { createAdminClient: () => db },
    },
    env,
    options.notice,
  );
  return {
    kind,
    id,
    orderNo,
    row,
    calls,
    logs,
    notices,
    async submit(code, fields) {
      const response = await POST(
        paymentForm(false, { ordr_idxx: orderNo, ...fields }),
      );
      assertRedirect(response, { id, path, code });
    },
  };
}

test("천사샵 선점 해제 함수가 없으면 결제 실패 화면과 주문 식별자 로그만 남긴다", async () => {
  const { submit, id, row, calls, logs } = setupCheckout(false, {
    releaseError: true,
    approve: () => ({ ok: false, code: "8350" }),
  });
  await submit("approve_failed");
  assert.ok(row.kcp_approval_started_at);
  assert.deepEqual(calls, ["read", "claim s", "approve", "release"]);
  assert.deepEqual(logs, [["kcp-return release_failed", id]]);
});

for (const booking of [false, true]) {
  const name = booking ? "예약" : "천사샵";

  test(`${name}: 선점 후 DB 금액으로 카드 승인·저장하고 이미 결제된 재호출은 승인하지 않는다`, async () => {
    const { submit, calls, kind, id, row, notices } = setupCheckout(booking);
    await submit();
    row.status = booking ? "completed" : "shipping";
    await submit();
    assert.deepEqual(calls, [
      "read",
      `claim ${kind}`,
      "approve",
      `save ${kind}`,
      "read",
    ]);
    assert.equal(row.kcp_tno, tno);
    const mail = await assertOneNotice(notices, {
      table: booking ? "reservations" : "orders",
      kind: booking ? "reservation" : "shop",
      id,
      subject: booking
        ? "[쪽집게천사] 새 예약 · 12월 31일 15:00 · R-20261231-0001"
        : "[쪽집게천사] 새 천사샵 주문 · 18,500원 · O-20261231-0001",
      amount: booking ? "27,000원" : "18,500원",
    });
    if (booking) {
      assert.match(mail.text, /상담사: 가상 상담사/);
      assert.match(mail.text, /상담 일시: 2026년 12월 31일 15:00/);
      assert.match(mail.text, /상품: 전화 사주 30분/);
    } else {
      assert.match(mail.text, /상품: 가상 부적 × 2/);
    }
  });

  test(`${name}: 결제창 손님 취소는 쿠키를 확인하는 실패 화면으로만 보낸다`, async () => {
    const { submit, calls, notices } = setupCheckout(booking);
    await submit("cancelled", {
      res_cd: "3001",
      enc_data: null,
      enc_info: null,
      tran_cd: null,
    });
    assert.deepEqual(calls, []);
    assert.deepEqual(notices.scheduled, []);
  });

  test(`${name}: 명확한 승인 거절 뒤 선점을 풀고 다음 승인을 허용한다`, async () => {
    let first = true;
    const { submit, calls, kind, row, notices } = setupCheckout(booking, {
      approve: (amount) => {
        if (!first) return { ok: true, tno, amount };
        first = false;
        return { ok: false, code: booking ? "S006" : "8059" };
      },
    });
    await submit("approve_failed");
    assert.equal(row.kcp_approval_started_at, null);
    assert.equal(row.status, "pending_payment");
    assert.deepEqual(calls, ["read", `claim ${kind}`, "approve", "release"]);
    assert.deepEqual(notices.scheduled, []);
    await submit();
    assert.equal(row.kcp_tno, tno);
  });

  test(`${name}: 거절을 확정할 수 없는 응답은 선점을 유지한다`, async () => {
    for (const code of unresolvedApprovalCodes) {
      const { submit, calls, kind, row, notices } = setupCheckout(booking, {
        approve: () => {
          if (code === null) throw new DOMException("timeout", "TimeoutError");
          return { ok: false, code };
        },
      });
      await submit("approve_failed");
      const claim = row.kcp_approval_started_at;
      assert.ok(claim);
      await submit("approve_failed");
      assert.equal(row.status, "pending_payment");
      assert.equal(row.kcp_approval_started_at, claim);
      assert.deepEqual(calls, [
        "read",
        `claim ${kind}`,
        "approve",
        "read",
        `claim ${kind}`,
        "read",
      ]);
      assert.deepEqual(notices.scheduled, []);
    }
  });

  test(`${name}: 승인 금액이 다르거나 TNO가 있는 불완전한 승인 응답은 전체 취소한다`, async () => {
    for (const [approve, code] of [
      [() => ({ ok: false, needsCancel: true, tno }), "amount_mismatch"],
      [() => ({ ok: true, tno, amount: 1 }), "amount_mismatch"],
      [() => ({ ok: false, code: "invalid_response", tno }), "approve_failed"],
    ]) {
      const { submit, calls, kind, row, logs, notices } = setupCheckout(
        booking,
        {
          approve,
        },
      );
      await submit(code);
      assert.deepEqual(calls, [
        "read",
        `claim ${kind}`,
        "approve",
        "read",
        `cancel ${code}`,
        ...(booking ? ["abandon"] : []),
      ]);
      assert.deepEqual(logs, []);
      assert.deepEqual(notices.scheduled, []);
      assert.equal(row.status, booking ? "cancelled" : "pending_payment");
      assert.equal(row.kcp_hold_until, null);
    }
  });

  test(`${name}: 저장 거절은 전체 취소하고 예약은 아직 대기일 때만 시간을 비운다`, async () => {
    for (const reason of [
      "not_found",
      "amount_mismatch",
      "already_paid_other",
      "cancelled",
      ...(booking ? ["expired"] : []),
      "failed",
    ]) {
      const { submit, calls, kind, row, logs, notices } = setupCheckout(
        booking,
        {
          save(row, settled) {
            if (reason === "already_paid_other") {
              settled();
              row.kcp_tno = "98765432109876";
            } else if (reason === "cancelled") {
              Object.assign(row, { status: "cancelled", kcp_hold_until: null });
            }
            return { ok: false, reason };
          },
        },
      );
      await submit("save_failed");
      assert.deepEqual(calls, [
        "read",
        `claim ${kind}`,
        "approve",
        `save ${kind}`,
        "read",
        "cancel save_failed",
        ...(booking ? ["abandon"] : []),
      ]);
      assert.deepEqual(logs, []);
      assert.deepEqual(notices.scheduled, []);
      if (reason === "already_paid_other") {
        assert.equal(row.status, booking ? "confirmed" : "payment_confirmed");
        assert.equal(row.kcp_tno, "98765432109876");
      } else {
        assert.equal(
          row.status,
          booking || reason === "cancelled" ? "cancelled" : "pending_payment",
        );
        assert.equal(row.kcp_hold_until, null);
      }
    }
  });

  test(`${name}: 저장 응답이 유실되거나 환불되어도 동일한 저장 TNO를 다시 취소하지 않는다`, async () => {
    for (const cancelled of [false, true]) {
      const { submit, calls, kind, notices } = setupCheckout(booking, {
        save(row, settled) {
          settled();
          if (cancelled) {
            row.status = "cancelled";
            return { ok: false, reason: "cancelled" };
          }
          throw new Error("fixture save response lost");
        },
      });
      await submit(cancelled ? "cancelled" : undefined);
      assert.deepEqual(calls, [
        "read",
        `claim ${kind}`,
        "approve",
        `save ${kind}`,
        "read",
      ]);
      assert.equal(notices.scheduled.length, cancelled ? 0 : 1);
      if (!cancelled) {
        await submit();
        assert.equal(notices.scheduled.length, 1);
        await notices.scheduled[0]();
        assert.equal(notices.mail.length, 1);
      }
    }
  });

  test(`${name}: 선점 실패 뒤 바뀐 DB 상태에 따라 이동하고 승인하지 않는다`, async () => {
    for (const [status, code] of [
      ["pending_payment", "approve_failed"],
      ["paid", undefined],
      ["cancelled", "cancelled"],
    ]) {
      const { submit, calls, kind, notices } = setupCheckout(booking, {
        claim(row, settled) {
          if (status === "paid") settled();
          else row.status = status;
          return false;
        },
      });
      await submit(code);
      assert.deepEqual(calls, ["read", `claim ${kind}`, "read"]);
      assert.deepEqual(notices.scheduled, []);
    }
  });

  test(
    `${name}: 두 콜백이 겹쳐도 선점한 한 건만 승인하고 저장한다`,
    { timeout: 5000 },
    async () => {
      let markApproval;
      const approvalStarted = new Promise((resolve) => {
        markApproval = resolve;
      });
      let releaseApproval;
      const approvalCanFinish = new Promise((resolve) => {
        releaseApproval = resolve;
      });
      const { submit, calls, kind, notices } = setupCheckout(booking, {
        async approve(amount) {
          markApproval();
          await approvalCanFinish;
          return { ok: true, tno, amount };
        },
      });
      const first = submit();
      try {
        await Promise.race([approvalStarted, first]);
        await submit("approve_failed");
      } finally {
        releaseApproval();
        await first;
      }
      assert.equal(calls.filter((call) => call === "approve").length, 1);
      assert.equal(calls.filter((call) => call === `save ${kind}`).length, 1);
      assert.ok(!calls.some((call) => call.startsWith("cancel")));
      assert.equal(notices.scheduled.length, 1);
    },
  );

  test(`${name}: 잘못된 승인 필드와 DB 주문번호·수단·금액을 거부한다`, async () => {
    const { submit, calls } = setupCheckout(booking);
    for (const fields of [
      { res_cd: ["0000", "3001"] },
      { enc_data: ["data", "duplicate"] },
      { enc_info: null },
      { tran_cd: "0010000X" },
    ]) {
      await submit("invalid", fields);
    }
    assert.deepEqual(calls, []);
    for (const row of [
      { kcp_order_no: "another-order" },
      { id: reportId },
      { payment_method: "bank_transfer" },
      { [booking ? "price" : "total"]: 0 },
      { [booking ? "price" : "total"]: "1.01" },
    ]) {
      const invalid = setupCheckout(booking, { row });
      await invalid.submit("invalid");
      assert.deepEqual(invalid.calls, ["read"]);
    }
    const wrongEnv = setupCheckout(booking, {
      row: { payment_method: booking ? "kcp_test" : "kcp_live" },
    });
    await wrongEnv.submit("approve_failed");
    assert.deepEqual(wrongEnv.calls, ["read"]);
  });

  test(`${name}: 전액 취소 실패 로그는 아이디와 TNO만 남기고 예약 시간을 즉시 풀지 않는다`, async () => {
    for (const cancel of [
      () => ({ ok: false, message: "fixture-info and fixture-card" }),
      () => {
        throw new Error("fixture-data");
      },
    ]) {
      const { submit, calls, id, logs, row } = setupCheckout(booking, {
        save: () => ({ ok: false, reason: "failed" }),
        cancel,
      });
      await submit("save_failed");
      assert.deepEqual(logs, [["kcp-return cancel_failed", id, tno]]);
      assert.equal(calls.at(-1), "cancel save_failed");
      assert.equal(row.status, "pending_payment");
      if (booking) assert.ok(row.kcp_hold_until);
    }
  });
}

test("예약 시간 해제 오류는 저장 실패 응답을 유지하고 식별자만 기록한다", async () => {
  const { submit, calls, id, logs } = setupCheckout(true, {
    save: () => ({ ok: false, reason: "expired" }),
    abandon: () => {
      throw new Error("fixture-info");
    },
  });
  await submit("save_failed");
  assert.deepEqual(calls.slice(-2), ["cancel save_failed", "abandon"]);
  assert.deepEqual(logs, [["kcp-return abandon_failed", id, tno]]);
});
