// getBookingProduct(slug, productId) → { counselor, product } 또는 null.
// getAvailableSlots(counselorSlug, productId, date, now?) → 날짜의 시간 칸 배열.
// getAvailabilityCalendar(counselorSlug, productId, nowMs?) → { date, slots } 배열.
import "server-only";
import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  addDays,
  bookingDates,
  calculateSlots,
  isBookingDate,
} from "@/lib/booking-time";
import { isExpiredReservationHold } from "./deposit-expiry";

export const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export async function getBookingProduct(slug: string, productId: string) {
  if (
    slug.length > 100 ||
    !slugPattern.test(slug) ||
    !uuidPattern.test(productId)
  )
    return null;
  const db = createAdminClient();
  const counselor = await db
    .from("counselors")
    .select("id,name")
    .eq("slug", slug)
    .eq("is_active", true)
    .eq("approval_status", "approved")
    .maybeSingle();
  if (counselor.error) throw counselor.error;
  if (!counselor.data) return null;
  const product = await db
    .from("consult_products")
    .select("id,name,minutes,price")
    .eq("id", productId)
    .eq("counselor_id", counselor.data.id)
    .eq("is_active", true)
    .maybeSingle();
  if (product.error) throw product.error;
  if (!product.data) return null;
  return { counselor: counselor.data, product: product.data };
}

// Same request only. React cache misses when a key is a Date, because each call makes a new object.
const requestNowMs = cache(() => Date.now());

const loadBusyIntervals = cache(async function loadBusyIntervals(
  counselorId: string,
  first: string,
  last: string,
  nowMs: number,
) {
  // 대기와 확정을 한 번에 읽어 조회 도중 확정된 점유가 빠지지 않게 한다.
  const { data, error } = await createAdminClient()
    .from("reservations")
    .select("starts_at,ends_at,status,payment_method,created_at,kcp_hold_until")
    .eq("counselor_id", counselorId)
    .in("status", ["pending_payment", "confirmed"])
    .lt("starts_at", `${addDays(last, 1)}T00:00:00+09:00`)
    .gt("ends_at", `${first}T00:00:00+09:00`);
  if (error) throw error;
  return (data ?? []).filter(
    (row) =>
      row.status !== "pending_payment" || !isExpiredReservationHold(row, nowMs),
  );
});

async function getBusyIntervals(
  counselorId: string,
  first: string,
  last: string,
  now: Date,
) {
  const busy = await loadBusyIntervals(counselorId, first, last, now.getTime());
  return busy.slice();
}

export async function getAvailableSlots(
  counselorSlug: string,
  productId: string,
  date: string,
  now = new Date(),
) {
  if (!isBookingDate(date, now)) return [];
  const context = await getBookingProduct(counselorSlug, productId);
  if (!context) return [];
  const busy = await getBusyIntervals(context.counselor.id, date, date, now);
  return calculateSlots(date, context.product.minutes, busy, now);
}

export async function getAvailabilityCalendar(
  counselorSlug: string,
  productId: string,
  nowMs = requestNowMs(),
) {
  const context = await getBookingProduct(counselorSlug, productId);
  if (!context) return [];
  const now = new Date(nowMs);
  const dates = bookingDates(now);
  const busy = await getBusyIntervals(
    context.counselor.id,
    dates[0],
    dates[dates.length - 1],
    now,
  );
  return dates.map((date) => ({
    date,
    slots: calculateSlots(date, context.product.minutes, busy, now),
  }));
}
