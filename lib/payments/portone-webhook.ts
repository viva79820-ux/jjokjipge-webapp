import "server-only";

import { Webhook } from "@portone/server-sdk";

// 본문, 시크릿, 이름, 전화, 생년월일은 로그와 실패 사유에 넣지 않는다.

const paymentIdPrefix = "saju-";
const chatPaymentIdPrefix = "saju-chat-";
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export type PortoneWebhookEvent = Awaited<ReturnType<typeof Webhook.verify>>;

export type PortoneWebhookVerifyReason =
  | "missing_headers"
  | "invalid_signature"
  | "timestamp"
  | "invalid_input"
  | "invalid_payload";

export type PortoneWebhookVerifyResult =
  | { ok: true; event: PortoneWebhookEvent }
  | { ok: false; reason: PortoneWebhookVerifyReason };

type HeaderValue = string | string[] | undefined;

export type PortoneWebhookHeaders = Headers | Record<string, HeaderValue>;

function headerValue(headers: Headers, name: string): string | undefined {
  const value = headers.get(name);
  if (value == null || value === "") return undefined;
  return value;
}

function isHeaders(headers: PortoneWebhookHeaders): headers is Headers {
  return typeof Headers !== "undefined" && headers instanceof Headers;
}

function headerRecord(
  headers: PortoneWebhookHeaders,
): Record<string, HeaderValue> {
  if (isHeaders(headers)) {
    return {
      "webhook-id": headerValue(headers, "webhook-id"),
      "webhook-timestamp": headerValue(headers, "webhook-timestamp"),
      "webhook-signature": headerValue(headers, "webhook-signature"),
    };
  }
  return headers;
}

function verifyReason(error: unknown): PortoneWebhookVerifyReason {
  if (error instanceof Webhook.WebhookVerificationError) {
    if (error.reason === "MISSING_REQUIRED_HEADERS") return "missing_headers";
    if (
      error.reason === "TIMESTAMP_TOO_OLD" ||
      error.reason === "TIMESTAMP_TOO_NEW"
    ) {
      return "timestamp";
    }
    return "invalid_signature";
  }
  if (error instanceof Webhook.InvalidInputError) return "invalid_input";
  return "invalid_payload";
}

export async function verifyPortoneWebhook(
  rawBody: string,
  headers: PortoneWebhookHeaders,
  secret: string,
): Promise<PortoneWebhookVerifyResult> {
  try {
    const event = await Webhook.verify(secret, rawBody, headerRecord(headers));
    return { ok: true, event };
  } catch (error) {
    return { ok: false, reason: verifyReason(error) };
  }
}

function orderIdFromPaymentId(
  paymentId: string,
  prefix: string,
): string | null {
  if (!paymentId.startsWith(prefix)) return null;
  const orderId = paymentId.slice(prefix.length).toLowerCase();
  if (orderId.length !== 36 || !uuidPattern.test(orderId)) return null;
  return orderId;
}

function paymentIdFromPaidEvent(event: PortoneWebhookEvent): string | null {
  if (typeof event !== "object" || event === null) return null;
  if (!("type" in event) || event.type !== "Transaction.Paid") return null;
  if (
    !("data" in event) ||
    typeof event.data !== "object" ||
    event.data === null ||
    !("paymentId" in event.data) ||
    typeof event.data.paymentId !== "string"
  ) {
    return null;
  }
  return event.data.paymentId;
}

export function sajuOrderIdFromPaidEvent(
  event: PortoneWebhookEvent,
): string | null {
  const paymentId = paymentIdFromPaidEvent(event);
  return paymentId === null
    ? null
    : orderIdFromPaymentId(paymentId, paymentIdPrefix);
}

export function sajuChatPaymentFromPaidEvent(event: PortoneWebhookEvent) {
  const paymentId = paymentIdFromPaidEvent(event);
  if (paymentId === null) return null;

  const orderId = orderIdFromPaymentId(paymentId, chatPaymentIdPrefix);
  return orderId === null ? null : { orderId, paymentId };
}
