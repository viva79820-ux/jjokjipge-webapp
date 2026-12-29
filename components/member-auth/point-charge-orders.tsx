import {
  PointChargeDepositDetails,
  PointChargeReloadButton,
} from "@/components/member-auth/point-charge-form";
import { Badge } from "@/components/ui/badge";
import type { BankTransferConfig } from "@/lib/bank-transfer-config";
import type { PointChargeOrder } from "@/lib/points/charge";

const statusLabels = {
  pending: "입금 대기",
  paid: "충전 완료",
  cancelled: "취소",
};
const number = new Intl.NumberFormat("ko-KR");

export function PointChargeOrders({
  orders,
  account,
}: {
  orders: PointChargeOrder[] | null;
  account: BankTransferConfig;
}) {
  return (
    <section aria-labelledby="point-charge-orders" className="space-y-3">
      <h2 id="point-charge-orders" className="text-title font-bold">
        최근 충전 주문
      </h2>
      {orders === null ? (
        <div className="rounded-card border border-border bg-surface p-3 @3xl/app:p-4">
          <p role="status" className="text-body text-muted">
            충전 주문을 불러오지 못했어요.
          </p>
          <PointChargeReloadButton />
        </div>
      ) : orders.length === 0 ? (
        <p className="rounded-card border border-border bg-surface p-3 text-body text-muted @3xl/app:p-4">
          아직 충전 주문이 없어요.
        </p>
      ) : (
        <ul className="space-y-3">
          {orders.map((order) => (
            <li
              key={order.id}
              className="space-y-2 rounded-card border border-border bg-surface p-3 wrap-anywhere @3xl/app:p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-label font-bold">{order.orderNo}</p>
                <Badge>{statusLabels[order.status]}</Badge>
              </div>
              <p className="text-body">
                {number.format(order.amount)}원 · 보너스{" "}
                {number.format(order.bonusPoints)}포인트
              </p>
              <p className="text-caption text-muted">
                주문 {order.createdAtLabel}
                {order.status === "paid" && order.paidAtLabel && (
                  <> · 입금 확인 {order.paidAtLabel}</>
                )}
              </p>
              {order.overdue && (
                <p className="text-label text-brand-deep">
                  입금 기한이 지났어요. 이미 입금하셨다면 확인 후 충전해 드려요.
                </p>
              )}
              {order.status === "pending" && (
                <details className="border-t border-border">
                  <summary className="min-h-11 cursor-pointer py-3 text-label font-bold text-brand focus-visible:outline-2 focus-visible:outline-brand">
                    계좌 다시 보기
                  </summary>
                  <PointChargeDepositDetails
                    receipt={order}
                    account={account}
                  />
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
