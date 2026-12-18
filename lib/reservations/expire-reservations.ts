// cancelExpiredDeposits(db, now) → 만료 무통장 취소 건수.
// expireDepositReservations(now?) → 만료 무통장과 KCP 취소 건수 합계.
// releaseExpiredDepositHolds(db, { counselorId, startsAt, endsAt, now }) → 겹친 만료 대기 해제(void).
// handleDepositExpiryRequest(authorization, secret, now?) → { status: 200, count } 또는 { status: 401 | 500 }.
import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { authorizationMatches } from "./cron-auth";
import {
  depositExpiryPatch,
  kcpHoldExpiryPatch,
  kcpReservationMethods,
  pendingWindowStart,
} from "./deposit-expiry";

type Admin = ReturnType<typeof createAdminClient>;

function expiredDeposits(db: Admin, now: number) {
  return db
    .from("reservations")
    .update(depositExpiryPatch(now))
    .eq("status", "pending_payment")
    .eq("payment_method", "bank_transfer")
    .lt("created_at", pendingWindowStart(now));
}

function expiredKcpHolds(db: Admin, now: number) {
  return db
    .from("reservations")
    .update(kcpHoldExpiryPatch(now))
    .eq("status", "pending_payment")
    .in("payment_method", kcpReservationMethods)
    .lte("kcp_hold_until", new Date(now).toISOString());
}

function cancelledCount({ data, error }: { data: unknown; error: unknown }) {
  if (error || !Array.isArray(data)) throw error ?? new Error("expire failed");
  return data.length;
}

export async function cancelExpiredDeposits(db: Admin, now: number) {
  return cancelledCount(await expiredDeposits(db, now).select("id"));
}

export async function expireDepositReservations(now = Date.now()) {
  const db = createAdminClient();
  const [deposits, cards] = await Promise.all([
    expiredDeposits(db, now).select("id"),
    expiredKcpHolds(db, now).select("id"),
  ]);
  return cancelledCount(deposits) + cancelledCount(cards);
}

// 만료된 대기도 취소하기 전까지는 시간 겹침 제약에 남는다.
export async function releaseExpiredDepositHolds(
  db: Admin,
  hold: {
    counselorId: string;
    startsAt: string;
    endsAt: string;
    now: number;
  },
) {
  const updates = await Promise.all(
    [expiredDeposits(db, hold.now), expiredKcpHolds(db, hold.now)].map(
      (query) =>
        query
          .eq("counselor_id", hold.counselorId)
          .lt("starts_at", hold.endsAt)
          .gt("ends_at", hold.startsAt),
    ),
  );
  for (const { error } of updates) if (error) throw error;
}

export async function handleDepositExpiryRequest(
  authorization: string | null,
  secret: string | undefined,
  now = Date.now(),
) {
  if (!authorizationMatches(authorization, secret))
    return { status: 401 as const };
  try {
    const count = await expireDepositReservations(now);
    return { status: 200 as const, count };
  } catch {
    console.error("Reservation deposit expiry failed");
    return { status: 500 as const };
  }
}
