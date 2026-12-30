"use server";

import { calculateSlots, koreanDate } from "@/lib/booking-time";
import { scheduleAdminNotice } from "@/lib/email/notify-admin";
import { notifyReservationConfirmed } from "@/lib/email/notify-reservation";
import { getConfirmedUser } from "@/lib/member-auth/session";
import { won } from "@/lib/phone-consult-offer";
import { isPointsEnabled } from "@/lib/points/feature";
import { getMemberPointSummary } from "@/lib/points/member";
import { createAdminClient } from "@/lib/supabase/admin";
import { isHoneypotTripped, isSubmitTooFast } from "./abuse-guard";
import {
  getAvailableSlots,
  getBookingProduct,
  uuidPattern,
} from "./availability";
import { releaseExpiredDepositHolds } from "./expire-reservations";
import { duplicateMessage } from "./rules";
import type { BookingState } from "./types";
import { validateReservation } from "./validation";

const failureMessage =
  "예약 중 문제가 생겼어요. 잠시 후 다시 시도하거나 매장으로 연락해 주세요.";
const loginMessage = "로그인한 회원만 포인트를 사용할 수 있어요.";
const unavailableMessage = "예약 가능한 상담사와 상품을 다시 선택해 주세요.";
const invalidTimeMessage = "예약 가능한 날짜와 시간을 다시 선택해 주세요.";
const conflictMessage =
  "같은 요청의 예약 정보가 달라요. 예약 조회에서 확인해 주세요.";
const duplicate: BookingState = {
  errors: { startsAt: duplicateMessage },
  message: duplicateMessage,
};

type PointReservationRow = {
  counselor_id: string;
  counselors: { name: string; slug: string };
  product_name: string;
  starts_at: string;
  ends_at: string;
  price: number;
  status: string;
};

type CreatedPointReservation = {
  reservation_id: string;
  reservation_no: string;
  confirmed_at: string;
  replayed: boolean;
};

export async function getBookingPointOption(): Promise<number | null> {
  if (!isPointsEnabled()) return null;
  try {
    const user = await getConfirmedUser();
    if (user.status !== "ok") return null;
    const summary = await getMemberPointSummary(user.id);
    if (!summary.ok) return null;
    const balance = summary.data.totalBalance;
    return Number.isSafeInteger(balance) && balance >= 0 ? balance : null;
  } catch {
    return null;
  }
}

async function readPointReservation(
  db: ReturnType<typeof createAdminClient>,
  id: string,
  userId: string,
) {
  const { data, error } = await db
    .from("reservations")
    .select(
      "counselor_id,counselors(name,slug),product_name,starts_at,ends_at,price,status",
    )
    .eq("id", id)
    .eq("user_id", userId)
    .eq("payment_method", "points")
    .maybeSingle<PointReservationRow>();
  if (error) throw error;
  return data;
}

function priceReview(productId: string, price: number): BookingState {
  return {
    message: `상담 금액이 ${won(price)}으로 바뀌었어요. 금액을 확인한 뒤 다시 예약해 주세요.`,
    priceReview: { productId, price },
  };
}

function validPrice(price: number) {
  return Number.isSafeInteger(price) && price >= 1 && price <= 2147483647;
}

async function checkNewBooking(
  slug: string,
  productId: string,
  shownPrice: FormDataEntryValue | null,
  start: string,
  now: number,
): Promise<{ booking: PointReservationRow } | { failure: BookingState }> {
  const context = await getBookingProduct(slug, productId);
  if (!context) return { failure: { message: unavailableMessage } };
  const { counselor, product } = context;
  if (!validPrice(product.price))
    return { failure: { message: "이 상품은 포인트로 결제할 수 없어요." } };
  if (shownPrice !== String(product.price))
    return { failure: priceReview(productId, product.price) };

  const date = koreanDate(new Date(start));
  const clock = new Date(now);
  if (
    !calculateSlots(date, product.minutes, [], clock).some(
      (slot) => slot.startsAt === start && slot.available,
    )
  )
    return { failure: { message: invalidTimeMessage } };

  const slots = await getAvailableSlots(slug, productId, date, clock);
  if (!slots.some((slot) => slot.startsAt === start && slot.available))
    return { failure: duplicate };

  return {
    booking: {
      counselor_id: counselor.id,
      counselors: { name: counselor.name, slug },
      product_name: product.name,
      starts_at: start,
      ends_at: new Date(
        Date.parse(start) + product.minutes * 60_000,
      ).toISOString(),
      price: product.price,
      status: "confirmed",
    },
  };
}

export async function createPointReservation(
  formData: FormData,
): Promise<BookingState> {
  if (!isPointsEnabled()) return { message: "포인트 결제를 이용할 수 없어요." };
  if (!(formData instanceof FormData))
    return { message: "입력한 내용을 확인해 주세요." };
  const now = Date.now();
  if (isHoneypotTripped(formData) || isSubmitTooFast(formData, now))
    return { message: failureMessage };

  const id = formData.get("reservationId");
  if (typeof id !== "string" || !uuidPattern.test(id))
    return { message: "예약 정보를 다시 확인해 주세요." };
  // 카드 예약과 같이 입금자명은 받지 않고 공통 예약 필드만 검증한다.
  const sharedFields = new FormData();
  for (const [key, value] of formData) sharedFields.append(key, value);
  sharedFields.set("paymentMethod", "bank_transfer");
  sharedFields.delete("depositor");
  const { errors, values } = validateReservation(sharedFields);
  if (Object.keys(errors).length)
    return { errors, message: "입력한 내용을 확인해 주세요." };

  try {
    const user = await getConfirmedUser();
    if (user.status !== "ok") return { message: loginMessage };
    const db = createAdminClient();
    const { counselorSlug, productId, startsAt, name, phone, email } = values;
    const start = new Date(startsAt).toISOString();
    const shownPrice = formData.get("displayedPrice");
    const read = () => readPointReservation(db, id, user.id);
    let booking = await read();
    if (!booking) {
      const checked = await checkNewBooking(
        counselorSlug,
        productId,
        shownPrice,
        start,
        now,
      );
      if ("failure" in checked) {
        // 첫 조회 뒤 같은 요청이 확정되면 방금 읽은 시간표에도 이미 차 있다.
        booking = await read();
        if (!booking) return checked.failure;
      } else {
        booking = checked.booking;
      }
    }

    // 재요청은 현재 상품이나 잔액으로 걸러내지 않는다. DB가 원래 요청과 비교한다.
    const price = typeof shownPrice === "string" ? Number(shownPrice) : NaN;
    if (
      booking.counselors.slug !== counselorSlug ||
      !validPrice(price) ||
      shownPrice !== String(price)
    )
      return { message: conflictMessage };
    const save = () =>
      db
        .rpc("create_point_reservation", {
          p_reservation_id: id,
          p_user_id: user.id,
          p_counselor_id: booking.counselor_id,
          p_product_id: productId,
          p_price: price,
          p_starts_at: start,
          p_customer_name: name,
          p_customer_phone: phone,
          p_customer_email: email,
        })
        .single<CreatedPointReservation>();
    let saved = await save();
    if (saved.error?.code === "23P01") {
      await releaseExpiredDepositHolds(db, {
        counselorId: booking.counselor_id,
        startsAt: start,
        endsAt: booking.ends_at,
        now: Date.now(),
      });
      saved = await save();
    }
    if (saved.error?.code === "23P01") return duplicate;
    if (saved.error) {
      switch (saved.error.message) {
        case "POINT_BALANCE_INSUFFICIENT":
          return { message: "결제할 포인트가 부족해요." };
        case "POINT_PRODUCT_UNAVAILABLE":
          return { message: unavailableMessage };
        case "POINT_PRICE_CHANGED": {
          const current = await getBookingProduct(counselorSlug, productId);
          return current && validPrice(current.product.price)
            ? priceReview(productId, current.product.price)
            : { message: unavailableMessage };
        }
        case "POINT_REQUEST_CONFLICT":
          return { message: conflictMessage };
        case "POINT_INVALID_INPUT":
          return { message: invalidTimeMessage };
        case "POINT_MEMBER_NOT_FOUND":
          return { message: loginMessage };
        default:
          return { message: failureMessage };
      }
    }
    if (!saved.data) return { message: failureMessage };

    const receipt = await read().catch(() => null);
    const booked = receipt ?? booking;
    if (booked.status === "cancelled")
      return {
        message: "이미 취소된 예약이에요. 예약 조회에서 확인해 주세요.",
      };
    const { reservation_id, reservation_no, confirmed_at, replayed } =
      saved.data;
    if (replayed === false) {
      scheduleAdminNotice({
        kind: "reservation",
        number: reservation_no,
        counselorName: booked.counselors.name,
        productName: booked.product_name,
        startsAt: booked.starts_at,
        amount: booked.price,
        paymentMethod: "points",
        receivedAt: confirmed_at,
      });
      try {
        await notifyReservationConfirmed({
          id: reservation_id,
          reservationNo: reservation_no,
          counselors: { name: booked.counselors.name },
          productName: booked.product_name,
          startsAt: booked.starts_at,
          confirmedAt: confirmed_at,
          email,
        });
      } catch {
        // 메일을 보내지 못해도 포인트 결제와 예약 확정은 유지한다.
      }
    }
    return {
      success: {
        reservationNo: reservation_no,
        counselorName: booked.counselors.name,
        productName: booked.product_name,
        startsAt: booked.starts_at,
        endsAt: booked.ends_at,
        price: booked.price,
        paymentMethod: "points",
      },
    };
  } catch {
    return { message: failureMessage };
  }
}
