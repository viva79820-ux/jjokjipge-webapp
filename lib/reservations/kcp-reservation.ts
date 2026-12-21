// createKcpReservation(formData) → { ok: true, reservationId, reservationNumber, orderNo, amount, productName }
//   또는 { ok: false, error }. 무통장 예약과 같은 폼 검증을 거치되 입금자명은 받지 않는다.
// abandonKcpReservation({ orderNo }) → 취소했으면 true, 대상이 없으면 false. DB 오류는 던진다.
// configuredKcpReservationMethod() → "kcp_test" | "kcp_live" | null.
import "server-only";

import { randomUUID } from "node:crypto";
import { bookingConfig } from "@/lib/booking-config";
import { calculateSlots, koreanDate } from "@/lib/booking-time";
import { setKcpCheckoutCookie } from "@/lib/payments/kcp-checkout-access";
import { won } from "@/lib/phone-consult-offer";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  isHoneypotTripped,
  isSubmitTooFast,
  samePendingContact,
} from "./abuse-guard";
import { getAvailableSlots, getBookingProduct } from "./availability";
import {
  isExpiredReservationHold,
  kcpReservationMethods,
  pendingWindowStart,
} from "./deposit-expiry";
import { releaseExpiredDepositHolds } from "./expire-reservations";
import { duplicateMessage } from "./rules";
import { validateReservation } from "./validation";

export const kcpReservationOrderNoPattern = /^b[0-9a-f]{32}$/;

const failureMessage =
  "예약 중 문제가 생겼어요. 잠시 후 다시 시도하거나 매장으로 연락해 주세요.";
// 결제창 이용 시간에 거래 등록과 복귀 승인에 걸리는 시간까지 더해 넉넉히 잡는다.
const holdMs = 20 * 60 * 1000;

export function configuredKcpReservationMethod() {
  const env = process.env.KCP_ENV;
  return env === "test" || env === "live" ? (`kcp_${env}` as const) : null;
}

type CreateResult =
  | {
      ok: true;
      reservationId: string;
      reservationNumber: string;
      orderNo: string;
      amount: number;
      productName: string;
    }
  | { ok: false; error: string };

export async function createKcpReservation(
  formData: FormData,
): Promise<CreateResult> {
  const method = configuredKcpReservationMethod();
  if (!method) return { ok: false, error: "카드 결제를 이용할 수 없어요." };
  if (!(formData instanceof FormData))
    return { ok: false, error: "입력한 내용을 확인해 주세요." };
  const now = Date.now();
  if (isHoneypotTripped(formData) || isSubmitTooFast(formData, now))
    return { ok: false, error: failureMessage };

  // 기존 검증기의 무통장 전용 필드만 대체한다. 원본 폼은 바꾸지 않는다.
  const sharedFields = new FormData();
  for (const [key, value] of formData) sharedFields.append(key, value);
  sharedFields.set("paymentMethod", "bank_transfer");
  sharedFields.delete("depositor");
  const { errors, values } = validateReservation(sharedFields);
  const validationError = Object.values(errors)[0];
  if (validationError) return { ok: false, error: validationError };

  try {
    const { counselorSlug, productId, startsAt, name, phone, email } = values;
    const context = await getBookingProduct(counselorSlug, productId);
    if (!context)
      return {
        ok: false,
        error: "예약 가능한 상담사와 상품을 다시 선택해 주세요.",
      };
    const { counselor, product } = context;
    const amount = product.price;
    if (!Number.isSafeInteger(amount) || amount < 1)
      return { ok: false, error: "이 상품은 카드로 결제할 수 없어요." };
    if (formData.get("displayedPrice") !== String(amount))
      return {
        ok: false,
        error: `상담 금액이 ${won(amount)}으로 바뀌었어요. 금액을 확인한 뒤 다시 예약해 주세요.`,
      };

    const start = new Date(startsAt).toISOString();
    const date = koreanDate(new Date(start));
    const clock = new Date(now);
    if (
      !calculateSlots(date, product.minutes, [], clock).some(
        (slot) => slot.startsAt === start && slot.available,
      )
    )
      return {
        ok: false,
        error: "예약 가능한 날짜와 시간을 다시 선택해 주세요.",
      };
    const slots = await getAvailableSlots(
      counselorSlug,
      productId,
      date,
      clock,
    );
    if (!slots.some((slot) => slot.startsAt === start && slot.available))
      return { ok: false, error: duplicateMessage };

    const auth = await createClient();
    const { data: claims, error: authError } = await auth.auth.getClaims();
    if (authError && authError.name !== "AuthSessionMissingError")
      throw authError;
    const db = createAdminClient();
    const pending = await db
      .from("reservations")
      .select(
        "customer_phone,customer_email,payment_method,created_at,kcp_hold_until",
      )
      .eq("status", "pending_payment")
      .gte("created_at", pendingWindowStart(now));
    if (pending.error) throw pending.error;
    const pendingCount = (pending.data ?? []).filter(
      (row) =>
        samePendingContact(row, phone, email) &&
        !isExpiredReservationHold(row, now),
    ).length;
    if (pendingCount >= bookingConfig.maxPendingPerContact)
      return {
        ok: false,
        error:
          "결제 대기 중인 예약이 있어요. 기존 예약을 확인한 뒤 다시 예약해 주세요.",
      };

    const id = randomUUID();
    const orderNo = `b${id.replaceAll("-", "")}`;
    const endsAt = new Date(
      Date.parse(start) + product.minutes * 60_000,
    ).toISOString();
    const payload = {
      id,
      user_id: claims?.claims?.sub || null,
      counselor_id: counselor.id,
      product_id: product.id,
      product_name: product.name,
      minutes: product.minutes,
      price: amount,
      starts_at: start,
      ends_at: endsAt,
      customer_name: name,
      customer_phone: phone,
      customer_email: email,
      payment_method: method,
      status: "pending_payment",
      depositor_name: null,
      kcp_order_no: orderNo,
      kcp_hold_until: new Date(Date.now() + holdMs).toISOString(),
    };
    const save = () =>
      db.from("reservations").insert(payload).select("reservation_no").single();
    let saved = await save();
    if (saved.error?.code === "23P01") {
      await releaseExpiredDepositHolds(db, {
        counselorId: counselor.id,
        startsAt: start,
        endsAt,
        now: Date.now(),
      });
      saved = await save();
    }
    if (saved.error?.code === "23P01")
      return { ok: false, error: duplicateMessage };
    if (saved.error || !saved.data) return { ok: false, error: failureMessage };
    await setKcpCheckoutCookie("booking", id);
    return {
      ok: true,
      reservationId: id,
      reservationNumber: saved.data.reservation_no,
      orderNo,
      amount,
      productName: product.name,
    };
  } catch {
    return { ok: false, error: failureMessage };
  }
}

// 실패 화면의 호출부는 주문번호 외에 결제 시작 쿠키나 본인 세션을 검증해야 한다.
export async function abandonKcpReservation({ orderNo }: { orderNo: string }) {
  if (!kcpReservationOrderNoPattern.test(orderNo)) return false;
  const { data, error } = await createAdminClient()
    .from("reservations")
    .update({
      status: "cancelled",
      cancelled_at: new Date().toISOString(),
      cancel_reason: "카드 결제 중단",
      kcp_hold_until: null,
    })
    .eq("kcp_order_no", orderNo)
    .in("payment_method", kcpReservationMethods)
    .eq("status", "pending_payment")
    .is("kcp_tno", null)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  return data !== null;
}
