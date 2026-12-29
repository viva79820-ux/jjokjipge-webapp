import { cancellationStatusLabel } from "@/lib/reservations/deposit-expiry";
import { statusLabels } from "@/lib/reservations/lookup/display";
import type {
  PaymentMethod,
  ReservationStatus,
} from "@/lib/reservations/lookup/types";

const statusTone: Record<ReservationStatus, string> = {
  pending_payment: "bg-halo text-foreground",
  confirmed: "bg-brand text-on-brand",
  completed: "bg-brand-soft text-brand-deep",
  cancelled: "bg-border text-foreground",
};

export function StatusBadge({
  status,
  cancelReason,
  paymentMethod,
}: {
  status: ReservationStatus;
  cancelReason?: string | null;
  paymentMethod?: PaymentMethod;
}) {
  const pendingLabel =
    status === "pending_payment" &&
    (paymentMethod === "kcp_test" || paymentMethod === "kcp_live")
      ? "카드 결제 대기"
      : statusLabels[status];
  return (
    <span
      data-reservation-status={status}
      className={`inline-flex h-6.5 min-w-18 shrink-0 items-center justify-center rounded-full px-2.5 text-fine font-extrabold ${statusTone[status]}`}
    >
      {cancellationStatusLabel(status, cancelReason, pendingLabel)}
    </span>
  );
}
