import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const portoneSdk = require("@portone/server-sdk");

const sourceUrl = new URL(
  "../lib/payments/portone-webhook.ts",
  import.meta.url,
);
const routeUrl = new URL(
  "../app/api/portone/webhook/route.ts",
  import.meta.url,
);
const source = readFileSync(sourceUrl, "utf8").replace(/\r\n/g, "\n");
const route = readFileSync(routeUrl, "utf8").replace(/\r\n/g, "\n");

const webhookPrefix = "whsec_";
const orderId = "a1111111-1111-4111-8111-111111111111";
const chatPaymentId = `saju-chat-${orderId}`;
const paidAt = "2026-12-08T04:00:00Z";
const secretBytes = Buffer.from("fixture-portone-webhook-secret");
const webhookSecret = `${webhookPrefix}${secretBytes.toString("base64")}`;
const otherSecret = `${webhookPrefix}${Buffer.from("other-portone-webhook-secret").toString("base64")}`;

function loadModule(file, adapters, env = {}) {
  const compiled = ts.transpileModule(
    readFileSync(new URL(file, import.meta.url), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  const exports = {};
  new Function("require", "exports", "process", compiled)(
    (name) => {
      if (!Object.hasOwn(adapters, name)) {
        throw new Error(`Unexpected dependency: ${name}`);
      }
      return adapters[name];
    },
    exports,
    { env },
  );
  return exports;
}

const webhook = loadModule("../lib/payments/portone-webhook.ts", {
  "server-only": {},
  "@portone/server-sdk": portoneSdk,
});
const { verifyPortoneWebhook, sajuOrderIdFromPaidEvent } = webhook;

// @portone/server-sdk 0.20.4 dist/webhook.mjs의 sign과 같다.
// 시크릿은 whsec_를 떼고 Base64로 푼 뒤, `${id}.${timestamp}.${payload}`를 HMAC-SHA256 한다.
function signPortoneWebhook(secret, messageId, timestamp, payload) {
  const secretBase64 = secret.startsWith(webhookPrefix)
    ? secret.slice(webhookPrefix.length)
    : secret;
  const rawSecret = Buffer.from(secretBase64, "base64");
  const signed = `${messageId}.${timestamp}.${payload}`;
  const digest = createHmac("sha256", rawSecret)
    .update(signed)
    .digest("base64");
  return `v1,${digest}`;
}

function paidPayload(paymentId) {
  return JSON.stringify({
    type: "Transaction.Paid",
    timestamp: "2026-12-04T00:00:00.000Z",
    data: {
      paymentId,
      storeId: "store-test",
      transactionId: "tx-test",
    },
  });
}

function webhookHeaders(payload, secret, overrides = {}) {
  const messageId = overrides.id ?? "msg_test";
  const timestamp =
    overrides.timestamp ?? String(Math.floor(Date.now() / 1000));
  const signature =
    overrides.signature ??
    signPortoneWebhook(secret, messageId, timestamp, payload);
  return {
    "webhook-id": messageId,
    "webhook-timestamp": timestamp,
    "webhook-signature": signature,
  };
}

function webhookRequest(paymentId, { secret = webhookSecret, type } = {}) {
  const event = JSON.parse(paidPayload(paymentId));
  if (type) event.type = type;
  const body = JSON.stringify(event);
  return new Request("https://webhook.example.test/api/portone/webhook", {
    method: "POST",
    headers: webhookHeaders(body, secret),
    body,
  });
}

function routeModel(options = {}) {
  const calls = [];
  const scheduled = [];
  const passes = new Map();
  const order = {
    id: orderId,
    payment_id: chatPaymentId,
    payment_method: "portone_test",
    payment_status: "pending",
    amount: 9900,
    currency: "KRW",
  };
  let { failIssue, failLookup, failVerification } = options;
  const dbOrigin = "https://webhook-db.example.test";
  const db = createClient(dbOrigin, "fixture-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    db: { retry: false },
    global: {
      async fetch(input, init) {
        const url = new URL(input);
        assert.equal(url.origin, dbOrigin);
        if (url.pathname === "/rest/v1/saju_chat_orders") {
          const matches = [...url.searchParams]
            .filter(([column]) => column !== "select")
            .every(([column, filter]) => filter === `eq.${order[column]}`);
          if (init.method === "GET") {
            const select = url.searchParams.get("select");
            const lookup = select === "payment_id";
            calls.push(lookup ? "lookup" : "read");
            if (lookup && failLookup) {
              failLookup = false;
              return Response.json({}, { status: 503 });
            }
            const fields = Object.fromEntries(
              select.split(",").map((column) => [column, order[column]]),
            );
            return Response.json(matches ? [fields] : []);
          }

          assert.equal(init.method, "PATCH");
          calls.push("save");
          if (!matches) return Response.json([]);
          Object.assign(order, JSON.parse(init.body));
          return Response.json([{ id: orderId }]);
        }

        assert.equal(url.pathname, "/rest/v1/rpc/issue_saju_chat_pass");
        assert.equal(init.method, "POST");
        calls.push("issue");
        assert.equal(order.payment_status, "paid");
        if (failIssue) {
          failIssue = false;
          return Response.json({}, { status: 503 });
        }
        const { p_order_id: passOrderId } = JSON.parse(init.body);
        assert.equal(passOrderId, orderId);
        if (!passes.has(passOrderId)) {
          passes.set(passOrderId, { id: "fixture-pass" });
        }
        return Response.json(passes.get(passOrderId));
      },
    },
  });
  const admin = { createAdminClient: () => db };
  const chatPayment = loadModule("../lib/ai-saju/chat/pass-payment.ts", {
    "server-only": {},
    "@/lib/supabase/admin": admin,
    "@/lib/payments/portone": {
      async verifyPortonePaid(id, amount) {
        calls.push("verify");
        assert.equal(id, chatPaymentId);
        assert.equal(amount, 9900);
        if (failVerification) {
          failVerification = false;
          return { ok: false, reason: "timeout" };
        }
        return { ok: true, paidAt };
      },
    },
  });
  const { POST } = loadModule(
    "../app/api/portone/webhook/route.ts",
    {
      "next/server": { after: (task) => scheduled.push(task) },
      "@/lib/supabase/admin": admin,
      "@/lib/payments/portone-webhook": webhook,
      "@/lib/ai-saju/chat/pass-payment": chatPayment,
      "@/lib/ai-saju/order-actions": {
        async confirmSajuPayment(id) {
          assert.equal(id, orderId);
          calls.push("confirm report payment");
          return { ok: true };
        },
      },
      "@/lib/ai-saju/report": {
        async generateSajuReport(id) {
          assert.equal(id, orderId);
          calls.push("generate report");
          return { ok: true, status: "completed" };
        },
      },
    },
    {
      PORTONE_WEBHOOK_SECRET: webhookSecret,
      AI_SAJU_ENABLED: "0",
      AI_SAJU_CHAT_ENABLED: "0",
    },
  );
  return { POST, calls, order, passes, scheduled };
}

test("the webhook module stays on the server", () => {
  assert.match(source, /^import "server-only";/);
});

test("a correct signature verifies the paid event", async () => {
  const payload = paidPayload(`saju-${orderId}`);
  const headers = webhookHeaders(payload, webhookSecret);
  const verified = await verifyPortoneWebhook(payload, headers, webhookSecret);
  assert.equal(verified.ok, true);
  if (!verified.ok) return;
  assert.equal(verified.event.type, "Transaction.Paid");
  assert.equal(sajuOrderIdFromPaidEvent(verified.event), orderId);

  const fromHeaders = await verifyPortoneWebhook(
    payload,
    new Headers(headers),
    webhookSecret,
  );
  assert.equal(fromHeaders.ok, true);
});

test("a wrong signature, secret, or timestamp is rejected", async () => {
  const payload = paidPayload(`saju-${orderId}`);
  const headers = webhookHeaders(payload, webhookSecret);
  const wrongSignature = await verifyPortoneWebhook(
    payload,
    { ...headers, "webhook-signature": "v1,aaaaaaaa" },
    webhookSecret,
  );
  assert.deepEqual(wrongSignature, { ok: false, reason: "invalid_signature" });

  const wrongSecret = await verifyPortoneWebhook(payload, headers, otherSecret);
  assert.deepEqual(wrongSecret, { ok: false, reason: "invalid_signature" });

  const staleTimestamp = String(Math.floor(Date.now() / 1000) - 10 * 60);
  const staleHeaders = webhookHeaders(payload, webhookSecret, {
    timestamp: staleTimestamp,
  });
  const wrongTimestamp = await verifyPortoneWebhook(
    payload,
    staleHeaders,
    webhookSecret,
  );
  assert.deepEqual(wrongTimestamp, { ok: false, reason: "timestamp" });
});

test("only a paid saju payment id becomes an order id", () => {
  const paid = {
    type: "Transaction.Paid",
    timestamp: "2026-12-04T00:00:00.000Z",
    data: {
      paymentId: `saju-${orderId}`,
      storeId: "store-test",
      transactionId: "tx-test",
    },
  };
  assert.equal(sajuOrderIdFromPaidEvent(paid), orderId);
  assert.equal(
    sajuOrderIdFromPaidEvent({
      ...paid,
      data: { ...paid.data, paymentId: `saju-${orderId.toUpperCase()}` },
    }),
    orderId,
  );
  assert.equal(
    sajuOrderIdFromPaidEvent({ ...paid, type: "Transaction.Cancelled" }),
    null,
  );
  assert.equal(
    sajuOrderIdFromPaidEvent({
      ...paid,
      data: { ...paid.data, paymentId: orderId },
    }),
    null,
  );
  assert.equal(
    sajuOrderIdFromPaidEvent({
      ...paid,
      data: { ...paid.data, paymentId: "saju-not-a-uuid" },
    }),
    null,
  );
  assert.equal(
    sajuOrderIdFromPaidEvent({
      ...paid,
      data: {
        ...paid.data,
        paymentId: "saju-11111111-1111-4111-1111-111111111111",
      },
    }),
    null,
  );
});

test("the webhook route answers 500, 400, and schedules one report", () => {
  const configAt = route.indexOf('console.error("portone-webhook config")');
  const missingSecretStatus = route.indexOf("webhookResponse(500)", configAt);
  const verifyAt = route.indexOf("verifyPortoneWebhook(");
  assert.ok(configAt >= 0);
  assert.ok(missingSecretStatus > configAt);
  assert.ok(missingSecretStatus < verifyAt);

  const rejectedAt = route.indexOf("if (!verified.ok)");
  const rejectedStatus = route.indexOf("webhookResponse(400)", rejectedAt);
  assert.ok(rejectedAt > verifyAt);
  assert.ok(rejectedStatus > rejectedAt);

  assert.match(
    route,
    /after\(async \(\) => \{[\s\S]*generateSajuReport\(orderId\)/,
  );
  assert.match(route, /confirmSajuPayment\(orderId\)/);
  assert.match(route, /export async function POST/);
  assert.doesNotMatch(route, /export async function GET/);
  assert.doesNotMatch(
    route,
    /export const (dynamic|maxDuration|revalidate|runtime)/,
  );
  assert.doesNotMatch(route, /grantSajuAccess/);

  const logs = route.match(/console\.(?:info|error|warn|log)\([\s\S]*?\);/g);
  assert.ok(logs && logs.length >= 4);
  for (const call of logs) {
    assert.equal(call.includes("rawBody"), false);
    assert.equal(call.includes("secret"), false);
    assert.equal(call.includes("verified.event"), false);
    assert.equal(/customer|phone|birth|name/i.test(call), false);
  }
});

test("잘못된 웹훅 서명은 주문을 조회하기 전에 거부한다", async () => {
  const { POST, calls, scheduled } = routeModel();
  const response = await POST(
    webhookRequest(chatPaymentId, { secret: otherSecret }),
  );
  assert.equal(response.status, 400);
  assert.deepEqual(calls, []);
  assert.deepEqual(scheduled, []);
});

test("잘못된 상담권 결제 ID와 결제 완료 이외의 이벤트는 무시한다", async () => {
  const { POST, calls, scheduled } = routeModel();
  for (const request of [
    webhookRequest("saju-chat-not-a-uuid"),
    webhookRequest(`${chatPaymentId}\n`),
    webhookRequest(chatPaymentId, { type: "Transaction.Cancelled" }),
  ]) {
    assert.equal((await POST(request)).status, 200);
  }
  assert.deepEqual(calls, []);
  assert.deepEqual(scheduled, []);
});

test("주문이 없거나 저장된 결제 ID가 다르면 결제를 확인하지 않는다", async () => {
  const { POST, calls, passes } = routeModel();
  const unknownPayment = "saju-chat-21111111-1111-4111-8111-111111111111";
  const differentCase = `saju-chat-${orderId.toUpperCase()}`;
  assert.equal((await POST(webhookRequest(unknownPayment))).status, 200);
  assert.equal((await POST(webhookRequest(differentCase))).status, 200);
  assert.deepEqual(calls, ["lookup", "lookup"]);
  assert.equal(passes.size, 0);
});

test("스위치를 꺼도 같은 이벤트를 두 번 받으면 상담권을 한 번만 발급한다", async () => {
  const { POST, calls, passes, scheduled } = routeModel();
  assert.equal((await POST(webhookRequest(chatPaymentId))).status, 200);
  assert.equal((await POST(webhookRequest(chatPaymentId))).status, 200);
  assert.deepEqual(calls, [
    "lookup",
    "read",
    "verify",
    "save",
    "issue",
    "lookup",
    "read",
    "issue",
  ]);
  assert.equal(passes.size, 1);
  assert.deepEqual(scheduled, []);
});

test("상담권 발급 실패는 500으로 응답하고 재전송 시 발급부터 이어 간다", async () => {
  const { POST, order, calls, passes } = routeModel({ failIssue: true });
  assert.equal((await POST(webhookRequest(chatPaymentId))).status, 500);
  assert.equal(order.payment_status, "paid");
  assert.equal(order.paid_at, paidAt);
  assert.equal(passes.size, 0);

  assert.equal((await POST(webhookRequest(chatPaymentId))).status, 200);
  assert.deepEqual(calls, [
    "lookup",
    "read",
    "verify",
    "save",
    "issue",
    "lookup",
    "read",
    "issue",
  ]);
  assert.equal(passes.size, 1);
});

test("일시적인 주문 조회와 결제 확인 실패도 재전송으로 복구한다", async () => {
  const { POST, calls, order, passes } = routeModel({
    failLookup: true,
    failVerification: true,
  });
  assert.equal((await POST(webhookRequest(chatPaymentId))).status, 500);
  assert.deepEqual(calls, ["lookup"]);
  assert.equal((await POST(webhookRequest(chatPaymentId))).status, 500);
  assert.deepEqual(calls, ["lookup", "lookup", "read", "verify"]);
  assert.equal(order.payment_status, "pending");
  assert.equal((await POST(webhookRequest(chatPaymentId))).status, 200);
  assert.equal(passes.size, 1);
});

test("기존 결과지 결제를 확인하고 응답 뒤에 결과지를 생성한다", async () => {
  const { POST, calls, scheduled } = routeModel();
  const response = await POST(webhookRequest(`saju-${orderId}`));
  assert.equal(response.status, 200);
  assert.deepEqual(calls, ["confirm report payment"]);
  assert.equal(scheduled.length, 1);
  await scheduled[0]();
  assert.deepEqual(calls, ["confirm report payment", "generate report"]);
});
