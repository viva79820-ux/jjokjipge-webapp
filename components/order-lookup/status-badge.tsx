import type { OrderStatus } from "@/lib/orders/types";
import type { OrderPaymentMethod } from "@/lib/orders/lookup/types";

export const orderStatusLabels: Record<OrderStatus, string> = {
  pending_payment: "입금 대기",
  payment_confirmed: "입금 확인",
  shipping: "배송 중",
  completed: "완료",
  cancelled: "취소",
};

const paymentStatusLabels: Partial<Record<OrderStatus, string>> = {
  pending_payment: "결제 대기",
  payment_confirmed: "결제 완료",
};

export const orderTotalLabels: Record<OrderPaymentMethod, string> = {
  bank_transfer: "총 입금액",
  card: "총 결제 금액",
};

const tones: Record<OrderStatus, string> = {
  pending_payment: "bg-halo text-foreground",
  payment_confirmed: "bg-brand text-on-brand",
  shipping: "bg-brand-soft text-brand-deep",
  completed: "bg-brand-soft text-brand-deep",
  cancelled: "bg-border text-foreground",
};

export function OrderStatusBadge({
  status,
  paymentMethod,
}: {
  status: OrderStatus;
  paymentMethod?: OrderPaymentMethod;
}) {
  const label =
    paymentMethod === "bank_transfer"
      ? orderStatusLabels[status]
      : (paymentStatusLabels[status] ?? orderStatusLabels[status]);
  return (
    <span
      data-order-status={status}
      className={`inline-flex min-h-6 items-center rounded-full px-2.5 text-fine font-bold ${tones[status]}`}
    >
      {label}
    </span>
  );
}
