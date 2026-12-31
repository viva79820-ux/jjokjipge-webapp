"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { bookingConfig } from "@/lib/booking-config";
import { scheduleAdminNotice } from "@/lib/email/notify-admin";
import { readBankTransferAccount } from "@/lib/payments/bank-account";
import { won } from "@/lib/phone-consult-offer";
import { calculateSlots, koreanDate } from "@/lib/booking-time";
import {
  getReservationBlockMessage,
  pendingLimitMessage,
  samePendingContact,
} from "./abuse-guard";
import { getAvailableSlots, getBookingProduct } from "./availability";
import { isExpiredReservationHold, pendingWindowStart } from "./deposit-expiry";
import { releaseExpiredDepositHolds } from "./expire-reservations";
import { validateReservation } from "./validation";
import type { BookingState } from "./types";
import { duplicateMessage } from "./rules";

const failureMessage =
  "예약 중 문제가 생겼어요. 잠시 후 다시 시도하거나 매장으로 연락해 주세요.";

// 화면 금액은 비교에만 쓴다. 저장하는 금액은 서버가 읽은 상품 가격이다.
function readStoredPrice(price: unknown) {
  if (typeof price !== "number" || !Number.isSafeInteger(price) || price < 0)
    return null;
  return price;
}

function readDisplayedPrice(value: FormDataEntryValue | null) {
  if (typeof value !== "string" || !/^(0|[1-9]\d*)$/.test(value)) return null;
  const price = Number(value);
  if (!Number.isSafeInteger(price) || price < 0) return null;
  return price;
}

export async function createReservation(
  _prevState: BookingState,
  formData: FormData,
): Promise<BookingState> {
  if (!(formData instanceof FormData))
    return { message: "입력한 내용을 확인해 주세요." };
  const now = Date.now();
  const blocked = getReservationBlockMessage(formData);
  if (blocked) return { message: blocked };
  const { errors, values } = validateReservation(formData);
  if (Object.keys(errors).length)
    return { errors, message: "입력한 내용을 확인해 주세요." };
  try {
    const { counselorSlug, productId, startsAt } = values;
    const context = await getBookingProduct(counselorSlug, productId);
    if (!context)
      return {
        errors: {
          productId: "예약 가능한 상담사와 상품을 다시 선택해 주세요.",
        },
      };
    const currentPrice = readStoredPrice(context.product.price);
    if (currentPrice === null) return { message: failureMessage };
    const shownPrice = readDisplayedPrice(formData.get("displayedPrice"));
    if (shownPrice === null || shownPrice !== currentPrice)
      return {
        message: `상담 금액이 ${won(currentPrice)}으로 바뀌었어요. 금액을 확인한 뒤 다시 예약해 주세요.`,
        priceReview: {
          productId: context.product.id,
          price: currentPrice,
        },
      };
    const start = new Date(startsAt).toISOString();
    const date = koreanDate(new Date(start));
    if (
      !calculateSlots(date, context.product.minutes, []).some(
        (slot) => slot.startsAt === start && slot.available,
      )
    ) {
      return {
        errors: { startsAt: "예약 가능한 날짜와 시간을 다시 선택해 주세요." },
        message: "예약 가능한 날짜와 시간을 다시 선택해 주세요.",
      };
    }
    const slots = await getAvailableSlots(counselorSlug, productId, date);
    const slot = slots.find((item) => item.startsAt === start);
    if (!slot?.available)
      return {
        errors: { startsAt: duplicateMessage },
        message: duplicateMessage,
      };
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
        samePendingContact(row, values.phone, values.email) &&
        !isExpiredReservationHold(row, now),
    ).length;
    if (pendingCount >= bookingConfig.maxPendingPerContact)
      return { message: pendingLimitMessage() };
    const endsAt = new Date(
      Date.parse(start) + context.product.minutes * 60000,
    ).toISOString();
    const payload = {
      user_id: claims?.claims?.sub || null,
      counselor_id: context.counselor.id,
      product_id: context.product.id,
      product_name: context.product.name,
      minutes: context.product.minutes,
      price: context.product.price,
      starts_at: start,
      ends_at: endsAt,
      customer_name: values.name,
      customer_phone: values.phone,
      customer_email: values.email,
      payment_method: "bank_transfer",
      depositor_name: values.depositor,
    };
    const save = () =>
      db
        .from("reservations")
        .insert(payload)
        .select("reservation_no,product_name,starts_at,ends_at,price,created_at")
        .single();
    let saved = await save();
    // The exclusion constraint still counts unpaid rows until they are cancelled.
    if (saved.error?.code === "23P01") {
      await releaseExpiredDepositHolds(db, {
        counselorId: context.counselor.id,
        startsAt: start,
        endsAt,
        now,
      });
      saved = await save();
    }
    if (saved.error) {
      if (saved.error.code === "23P01")
        return {
          errors: { startsAt: duplicateMessage },
          message: duplicateMessage,
        };
      throw saved.error;
    }
    const data = saved.data;
    if (!data) throw new Error("Reservation insert returned no row");
    scheduleAdminNotice({
      kind: "reservation",
      number: data.reservation_no,
      productName: data.product_name,
      counselorName: context.counselor.name,
      startsAt: data.starts_at,
      amount: data.price,
      receivedAt: data.created_at,
    });
    return {
      success: {
        reservationNo: data.reservation_no,
        counselorName: context.counselor.name,
        productName: data.product_name,
        startsAt: data.starts_at,
        endsAt: data.ends_at,
        price: data.price,
        paymentMethod: "bank_transfer",
        bank: readBankTransferAccount(),
      },
    };
  } catch (error) {
    // Never log raw database messages, form values, or authentication tokens.
    const code =
      error &&
      typeof error === "object" &&
      "code" in error &&
      typeof error.code === "string" &&
      /^[0-9A-Z]{5}$/.test(error.code)
        ? error.code
        : "UNKNOWN";
    console.error("Reservation creation failed", { code });
    return { message: failureMessage };
  }
}
