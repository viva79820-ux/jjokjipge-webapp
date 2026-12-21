"use server";

import { kcpFailureMessages } from "@/components/ai-saju/pay/payment-id";
import { registerKcpLitePay } from "@/lib/payments/kcp";
import {
  hasKcpCheckoutCookie,
  kcpCheckoutSessionUserId,
  setKcpCheckoutCookie,
} from "@/lib/payments/kcp-checkout-access";
import { productionOrigin, publicAbsoluteOrigin } from "@/lib/site-origin";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  abandonKcpReservation,
  configuredKcpReservationMethod as reservationMethod,
  createKcpReservation as createReservationHold,
} from "@/lib/reservations/kcp-reservation";

type CheckoutResult =
  | { ok: true; payUrl: string; fields: Record<string, string> }
  | { ok: false; message: string };

export type BookingKcpReturnView = {
  outcome: "paid" | "pending" | "failed" | "unknown";
  failureCode: keyof typeof kcpFailureMessages | null;
  testPayment: boolean;
  reservation: {
    reservationNumber: string;
    startsAt: string;
    endsAt: string;
    counselorName: string;
  } | null;
};

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const unavailable = "카드 결제를 이용할 수 없어요.";
const invalidReservation = "카드 결제를 진행할 수 있는 예약을 찾지 못했어요.";
const expiredHold = "결제 시간이 지났어요. 다시 예약해 주세요.";
const registrationFailed =
  "결제창을 열지 못했어요. 잠시 뒤 다시 시도해 주세요.";

function isReservationId(value: unknown): value is string {
  return typeof value === "string" && uuidPattern.test(value);
}

function orderNoFor(reservationId: string) {
  return `b${reservationId.replaceAll("-", "")}`;
}

function holdExpired(value: unknown, now: number) {
  if (typeof value !== "string") return true;
  const hold = Date.parse(value);
  return !Number.isFinite(hold) || hold <= now;
}

function counselorName(value: unknown) {
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row !== "object") return null;
  const name = (row as { name?: unknown }).name;
  return typeof name === "string" && name.trim() ? name.trim() : null;
}

function failureCode(value: string | null): keyof typeof kcpFailureMessages {
  return value && Object.hasOwn(kcpFailureMessages, value)
    ? (value as keyof typeof kcpFailureMessages)
    : "invalid";
}

export async function configuredKcpReservationMethod() {
  return reservationMethod();
}

export async function createKcpReservation(formData: FormData) {
  return createReservationHold(formData);
}

export async function startBookingKcpCheckout(input: {
  reservationId: string;
  device: "web" | "mobile";
}): Promise<CheckoutResult> {
  const { reservationId, device } = input ?? {};
  if (
    !isReservationId(reservationId) ||
    (device !== "web" && device !== "mobile")
  ) {
    return { ok: false, message: invalidReservation };
  }
  const method = reservationMethod();
  if (!method) return { ok: false, message: unavailable };

  try {
    const { data: row, error } = await createAdminClient()
      .from("reservations")
      .select(
        "status, payment_method, price, product_name, kcp_order_no, kcp_hold_until, user_id",
      )
      .eq("id", reservationId)
      .maybeSingle();
    if (error) return { ok: false, message: registrationFailed };
    const orderNo = orderNoFor(reservationId);
    if (
      !row ||
      row.status !== "pending_payment" ||
      row.payment_method !== method ||
      row.kcp_order_no !== orderNo ||
      typeof row.product_name !== "string" ||
      !row.product_name.trim() ||
      !Number.isSafeInteger(row.price) ||
      row.price < 1
    ) {
      return { ok: false, message: invalidReservation };
    }
    const canStart =
      row.user_id === null
        ? await hasKcpCheckoutCookie("booking", reservationId)
        : row.user_id === (await kcpCheckoutSessionUserId());
    if (!canStart) return { ok: false, message: invalidReservation };
    if (holdExpired(row.kcp_hold_until, Date.now())) {
      return { ok: false, message: expiredHold };
    }

    const origin = publicAbsoluteOrigin() ?? productionOrigin;
    const failUrl = new URL("/booking/pay/return", origin);
    failUrl.search = new URLSearchParams({
      order: reservationId,
      result: "failed",
      code: "approve_failed",
    }).toString();
    const registration = await registerKcpLitePay({
      orderNo,
      amount: row.price,
      productName: row.product_name,
      payMethod: "CARD",
      regType: device,
      returnUrl: `${origin}/api/kcp/return`,
      failUrl: failUrl.href,
    });
    if (!registration.ok) return { ok: false, message: registrationFailed };

    await setKcpCheckoutCookie("booking", reservationId);
    return {
      ok: true,
      payUrl: registration.payUrl,
      fields: {
        approval_key: registration.approvalKey,
        ordr_idxx: orderNo,
        shop_user_id: orderNo,
      },
    };
  } catch {
    return { ok: false, message: registrationFailed };
  }
}

export async function readBookingKcpReturn(input: {
  orderId: string | null;
  result: string | null;
  code: string | null;
}): Promise<BookingKcpReturnView> {
  const empty: BookingKcpReturnView = {
    outcome: "unknown",
    failureCode: null,
    testPayment: false,
    reservation: null,
  };
  const failedReturn = input?.result === "failed";
  const hiddenView: BookingKcpReturnView = failedReturn
    ? { ...empty, outcome: "failed", failureCode: failureCode(input.code) }
    : empty;
  const rawId = input?.orderId;
  const reservationId =
    typeof rawId === "string" && isReservationId(rawId.toLowerCase())
      ? rawId.toLowerCase()
      : null;
  if (!reservationId) return hiddenView;

  try {
    const cookieMatches = await hasKcpCheckoutCookie("booking", reservationId);
    const userId = cookieMatches ? null : await kcpCheckoutSessionUserId();
    if (!cookieMatches && !userId) return hiddenView;

    const { data: row, error } = await createAdminClient()
      .from("reservations")
      .select(
        "reservation_no, starts_at, ends_at, payment_method, user_id, status, kcp_tno, counselors(name)",
      )
      .eq("id", reservationId)
      .maybeSingle();
    if (error || !row || (!cookieMatches && row.user_id !== userId)) {
      return hiddenView;
    }
    const method = row.payment_method;
    if (method !== "kcp_test" && method !== "kcp_live") return hiddenView;

    let status = row.status;
    if (status === "pending_payment" && failedReturn && cookieMatches) {
      const abandoned = await abandonKcpReservation({
        orderNo: orderNoFor(reservationId),
      }).catch(() => false);
      if (abandoned) status = "cancelled";
    }
    const view: BookingKcpReturnView = {
      ...empty,
      testPayment: method === "kcp_test",
    };
    if (status === "confirmed" && row.kcp_tno?.trim()) {
      view.outcome = "paid";
    } else if (status === "pending_payment") {
      view.outcome = "pending";
    } else if (status === "cancelled" && failedReturn) {
      view.outcome = "failed";
      view.failureCode = failureCode(input.code);
    }

    const name = counselorName(row.counselors);
    if (
      typeof row.reservation_no !== "string" ||
      !row.reservation_no.trim() ||
      typeof row.starts_at !== "string" ||
      typeof row.ends_at !== "string" ||
      !Number.isFinite(Date.parse(row.starts_at)) ||
      !Number.isFinite(Date.parse(row.ends_at)) ||
      !name
    ) {
      return view;
    }
    return {
      ...view,
      testPayment: method === "kcp_test",
      reservation: {
        reservationNumber: row.reservation_no,
        startsAt: row.starts_at,
        endsAt: row.ends_at,
        counselorName: name,
      },
    };
  } catch {
    return hiddenView;
  }
}
