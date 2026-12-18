"use server";

import { cookies } from "next/headers";
import { kcpFailureMessages } from "@/components/ai-saju/pay/payment-id";
import { registerKcpLitePay } from "@/lib/payments/kcp";
import { productionOrigin, publicAbsoluteOrigin } from "@/lib/site-origin";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  abandonKcpReservation,
  configuredKcpReservationMethod as reservationMethod,
  createKcpReservation as createReservationHold,
} from "@/lib/reservations/kcp-reservation";

type CheckoutResult =
  | { ok: true; payUrl: string; fields: Record<string, string> }
  | { ok: false; message: string };

export type BookingKcpReturnView = {
  outcome: "paid" | "failed" | "unknown";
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
const checkoutCookie = "booking_kcp_checkout";
const cookieMaxAge = 20 * 60;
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

    // 주소의 예약 id만으로는 대기를 취소하지 않는다. 이 쿠키가 같을 때만 취소한다.
    (await cookies()).set(checkoutCookie, reservationId, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: cookieMaxAge,
    });
    const userId = typeof row.user_id === "string" ? row.user_id : "";
    return {
      ok: true,
      payUrl: registration.payUrl,
      fields: {
        approval_key: registration.approvalKey,
        ordr_idxx: orderNo,
        shop_user_id: userId || orderNo,
      },
    };
  } catch {
    return { ok: false, message: registrationFailed };
  }
}

// result는 화면 분기다. 예약 확정은 복귀 경로가 이미 끝낸 뒤에만 보여 준다.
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
  const result = input?.result;
  const outcome =
    result === "paid" ? "paid" : result === "failed" ? "failed" : "unknown";
  const view: BookingKcpReturnView = {
    ...empty,
    outcome,
    failureCode: outcome === "failed" ? failureCode(input?.code ?? null) : null,
  };
  if (outcome === "unknown") return view;
  const rawId = input?.orderId;
  const reservationId =
    typeof rawId === "string" && isReservationId(rawId.toLowerCase())
      ? rawId.toLowerCase()
      : null;
  if (!reservationId) return view;

  const cookie = (await cookies()).get(checkoutCookie)?.value ?? "";
  const cookieMatch = cookie === reservationId;
  if (outcome === "failed" && cookieMatch) {
    try {
      await abandonKcpReservation({ orderNo: orderNoFor(reservationId) });
    } catch {
      // 취소가 실패해도 실패 화면은 연다. 남은 대기는 점유 만료가 닫는다.
    }
  }

  try {
    const { data: row, error } = await createAdminClient()
      .from("reservations")
      .select(
        "reservation_no, starts_at, ends_at, payment_method, user_id, counselors(name)",
      )
      .eq("id", reservationId)
      .maybeSingle();
    if (error || !row) return view;
    const method = row.payment_method;
    if (method !== "kcp_test" && method !== "kcp_live") return view;

    let userId = "";
    try {
      const auth = await createClient();
      const { data, error: authError } = await auth.auth.getClaims();
      if (!authError || authError.name === "AuthSessionMissingError") {
        const sub = data?.claims?.sub;
        if (typeof sub === "string") userId = sub;
      }
    } catch {
      userId = "";
    }
    const owns = userId !== "" && row.user_id === userId;
    if (!cookieMatch && !owns) return view;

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
    return view;
  }
}
