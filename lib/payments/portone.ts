import "server-only";

// 응답 본문, 시크릿, 요청 헤더는 로그와 반환 값에 넣지 않는다.

const portoneApiBase = "https://api.portone.io";
const portoneTimeoutMs = 10_000;
const sajuChatPassAmount = 9_900;

export type PortoneDeps = {
  fetchImpl?: typeof fetch;
  env?: NodeJS.ProcessEnv;
};

type PortoneLookupError =
  | "config_missing"
  | "not_found"
  | "http_error"
  | "invalid_response"
  | "timeout";

type PortoneLookupFailure = { ok: false; error: PortoneLookupError };

export type PortonePaymentResult =
  ({ ok: true } & PaidPaymentFields) | PortoneLookupFailure;

export type PortoneVerifyResult =
  | { ok: true; paidAt: string | null }
  | {
      ok: false;
      reason:
        | "not_paid"
        | "amount_mismatch"
        | "currency_mismatch"
        | PortoneLookupError;
    };

export type SajuChatFullRefundResult =
  | { ok: true }
  | {
      ok: false;
      reason: PortoneLookupError | "invalid_payment_id" | "not_full_refund";
    };

type PaidPaymentFields = {
  status: string;
  amountTotal: number;
  currency: string;
  paidAt: string | null;
};

export function sajuPaymentId(orderId: string): string {
  return `saju-${orderId}`;
}

function portoneSecret(env: NodeJS.ProcessEnv): string | null {
  const secret = env.PORTONE_API_SECRET;
  if (typeof secret !== "string") return null;
  const trimmed = secret.trim();
  if (trimmed === "") return null;
  return trimmed;
}

function isTimeout(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  if ("name" in error && error.name === "TimeoutError") return true;
  if (!("cause" in error) || typeof error.cause !== "object") return false;
  if (error.cause === null) return false;
  return "name" in error.cause && error.cause.name === "TimeoutError";
}

async function discardBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // 오류 본문은 읽지 않는다.
  }
}

function readPayment(body: unknown): PaidPaymentFields | null {
  if (typeof body !== "object" || body === null) return null;
  if (!("status" in body) || typeof body.status !== "string") return null;
  if (body.status.length === 0) return null;
  if (!("amount" in body) || typeof body.amount !== "object") return null;
  if (body.amount === null || !("total" in body.amount)) return null;
  if (typeof body.amount.total !== "number") return null;
  if (!Number.isSafeInteger(body.amount.total)) return null;
  if (!("currency" in body) || typeof body.currency !== "string") return null;
  if (body.currency.length === 0) return null;

  let paidAt: string | null = null;
  if ("paidAt" in body && body.paidAt != null) {
    if (typeof body.paidAt !== "string" || body.paidAt.length === 0) {
      return null;
    }
    paidAt = body.paidAt;
  }

  return {
    status: body.status,
    amountTotal: body.amount.total,
    currency: body.currency,
    paidAt,
  };
}

async function lookupPortonePayment<Fields>(
  paymentId: string,
  readFields: (body: unknown) => Fields | null,
  deps?: PortoneDeps,
): Promise<{ ok: true; fields: Fields } | PortoneLookupFailure> {
  const secret = portoneSecret(deps?.env ?? process.env);
  if (secret === null) return { ok: false, error: "config_missing" };

  const fetchImpl = deps?.fetchImpl ?? fetch;
  const url = `${portoneApiBase}/payments/${encodeURIComponent(paymentId)}`;
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "GET",
      headers: { Authorization: `PortOne ${secret}` },
      signal: AbortSignal.timeout(portoneTimeoutMs),
      cache: "no-store",
    });
  } catch (error) {
    if (isTimeout(error)) return { ok: false, error: "timeout" };
    return { ok: false, error: "http_error" };
  }

  if (response.status === 404) {
    await discardBody(response);
    return { ok: false, error: "not_found" };
  }
  if (!response.ok) {
    await discardBody(response);
    return { ok: false, error: "http_error" };
  }

  try {
    const fields = readFields(await response.json());
    if (fields === null) return { ok: false, error: "invalid_response" };
    return { ok: true, fields };
  } catch (error) {
    if (isTimeout(error)) return { ok: false, error: "timeout" };
    return { ok: false, error: "invalid_response" };
  }
}

export async function getPortonePayment(
  paymentId: string,
  deps?: PortoneDeps,
): Promise<PortonePaymentResult> {
  const payment = await lookupPortonePayment(paymentId, readPayment, deps);
  if (!payment.ok) return payment;
  return { ok: true, ...payment.fields };
}

export async function verifyPortonePaid(
  paymentId: string,
  expectedAmount: number,
  deps?: PortoneDeps,
): Promise<PortoneVerifyResult> {
  const payment = await getPortonePayment(paymentId, deps);
  if (!payment.ok) return { ok: false, reason: payment.error };
  if (payment.status !== "PAID") return { ok: false, reason: "not_paid" };
  if (payment.amountTotal !== expectedAmount) {
    return { ok: false, reason: "amount_mismatch" };
  }
  if (payment.currency !== "KRW") {
    return { ok: false, reason: "currency_mismatch" };
  }
  return { ok: true, paidAt: payment.paidAt };
}

function isSajuChatFullRefund(body: unknown, paymentId: string): boolean {
  if (typeof body !== "object" || body === null) return false;
  if (!("id" in body) || body.id !== paymentId) return false;
  if (!("status" in body) || body.status !== "CANCELLED") return false;
  if (!("currency" in body) || body.currency !== "KRW") return false;
  if (!("amount" in body) || typeof body.amount !== "object") return false;
  const amount = body.amount;
  return (
    amount !== null &&
    "total" in amount &&
    amount.total === sajuChatPassAmount &&
    "cancelled" in amount &&
    amount.cancelled === sajuChatPassAmount
  );
}

export async function verifySajuChatFullRefund(
  storedPaymentId: string | null | undefined,
  deps?: PortoneDeps,
): Promise<SajuChatFullRefundResult> {
  if (typeof storedPaymentId !== "string" || storedPaymentId.trim() === "") {
    return { ok: false, reason: "invalid_payment_id" };
  }

  const refund = await lookupPortonePayment(
    storedPaymentId,
    (body) => isSajuChatFullRefund(body, storedPaymentId),
    deps,
  );
  if (!refund.ok) return { ok: false, reason: refund.error };
  if (!refund.fields) return { ok: false, reason: "not_full_refund" };
  return { ok: true };
}
