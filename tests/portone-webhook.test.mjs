import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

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
const orderId = "11111111-1111-4111-8111-111111111111";
const secretBytes = Buffer.from("fixture-portone-webhook-secret");
const webhookSecret = `${webhookPrefix}${secretBytes.toString("base64")}`;
const otherSecret = `${webhookPrefix}${Buffer.from("other-portone-webhook-secret").toString("base64")}`;

function loadModule(file, adapters) {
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
  new Function("require", "exports", compiled)((name) => {
    if (!(name in adapters)) throw new Error(`Unexpected dependency: ${name}`);
    return adapters[name];
  }, exports);
  return exports;
}

const { verifyPortoneWebhook, sajuOrderIdFromPaidEvent } = loadModule(
  "../lib/payments/portone-webhook.ts",
  {
    "server-only": {},
    "@portone/server-sdk": portoneSdk,
  },
);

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
