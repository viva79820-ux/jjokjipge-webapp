// pendingWindowStart(now) → ISO 시각; isPastDepositDeadline(createdAt, now) → 만료 여부.
// isExpiredReservationHold(row, now) → 결제 대기 행의 수단별 만료 여부.
// depositExpiryPatch(now), kcpHoldExpiryPatch(now) → 수단별 취소 갱신값.
// cancellationStatusLabel(status, cancelReason, fallback) → 상태 표시 문구.
import { bookingConfig } from "@/lib/booking-config";

export const depositExpiredReason = "입금 기한 경과";
export const depositExpiredStatusLabel = "입금 기한 경과로 취소";
export const kcpReservationMethods = ["kcp_test", "kcp_live"] as const;
export const kcpHoldExpiredReason = "카드 결제 시간 초과";

// Reservations created at this instant are still inside the deposit window.
export function pendingWindowStart(now: number) {
  return new Date(
    now - bookingConfig.depositHours * 60 * 60 * 1000,
  ).toISOString();
}

export function isPastDepositDeadline(createdAt: string, now: number) {
  const created = Date.parse(createdAt);
  return (
    Number.isFinite(created) && created < Date.parse(pendingWindowStart(now))
  );
}

// 호출부에서 결제 대기 행만 넘긴다. 기존 card에는 KCP 점유 기한이 없다.
export function isExpiredReservationHold(
  row: {
    payment_method: string;
    created_at: string;
    kcp_hold_until: string | null;
  },
  now: number,
) {
  if (row.payment_method === "bank_transfer")
    return isPastDepositDeadline(row.created_at, now);
  return (
    (row.payment_method === "kcp_test" || row.payment_method === "kcp_live") &&
    row.kcp_hold_until !== null &&
    Date.parse(row.kcp_hold_until) <= now
  );
}

export function depositExpiryPatch(now: number) {
  return {
    status: "cancelled" as const,
    cancelled_at: new Date(now).toISOString(),
    cancel_reason: depositExpiredReason,
  };
}

export function kcpHoldExpiryPatch(now: number) {
  return {
    ...depositExpiryPatch(now),
    cancel_reason: kcpHoldExpiredReason,
    kcp_hold_until: null,
  };
}

export function cancellationStatusLabel(
  status: string,
  cancelReason: string | null | undefined,
  fallback: string,
) {
  if (status === "cancelled" && cancelReason === depositExpiredReason)
    return depositExpiredStatusLabel;
  return fallback;
}
