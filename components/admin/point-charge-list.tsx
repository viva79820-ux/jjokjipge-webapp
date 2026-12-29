import { PointChargeControls } from "@/components/admin/point-charge-controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  type listPointCharges,
  pointChargeConfirmClosedMessage,
  pointChargeStatuses,
  pointChargesPath,
  pointChargesUrl,
} from "@/lib/admin/point-charges";
import { formatTime } from "@/lib/admin/reservation-rules";

type Props = Extract<
  Awaited<ReturnType<typeof listPointCharges>>,
  { kind: "ready" }
>;

export function PointChargeList({
  status,
  orderNo,
  page,
  orders,
  hasNext,
}: Props) {
  return (
    <>
      {orders.length ? (
        <ul aria-label="충전 주문 목록" className="space-y-3">
          {orders.map((order) => {
            const pending = order.payment_status === "pending";
            return (
              <li
                key={order.id}
                className="min-w-0 space-y-3 rounded-card border border-border bg-surface p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-subtitle font-bold wrap-anywhere">
                    {order.order_no}
                  </h2>
                  <Badge
                    tone={
                      pending
                        ? "wait"
                        : order.payment_status === "paid"
                          ? "done"
                          : "quiet"
                    }
                  >
                    {order.pastDue
                      ? "기한 지남"
                      : pointChargeStatuses[order.payment_status]}
                  </Badge>
                </div>
                <dl className="grid gap-3 text-body @3xl/app:grid-cols-3">
                  <div className="min-w-0">
                    <dt className="text-caption text-muted">회원 이름</dt>
                    <dd className="wrap-anywhere">{order.memberName}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-caption text-muted">입금자명</dt>
                    <dd className="font-bold wrap-anywhere">
                      {order.depositor_name}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-caption text-muted">입금액</dt>
                    <dd className="font-bold">
                      {order.amount.toLocaleString("ko-KR")}원
                    </dd>
                  </div>
                  <div>
                    <dt className="text-caption text-muted">보너스</dt>
                    <dd>
                      {order.bonus_points.toLocaleString("ko-KR")}포인트 (
                      {order.bonus_percent}%)
                    </dd>
                  </div>
                  <OrderTime label="주문 시각" value={order.created_at} />
                  <OrderTime label="입금 기한" value={order.deposit_due_at} />
                  {order.paid_at && (
                    <OrderTime label="입금 확인 시각" value={order.paid_at} />
                  )}
                  {order.cancelled_at && (
                    <OrderTime label="취소 시각" value={order.cancelled_at} />
                  )}
                </dl>
                {pending && order.confirmClosed && (
                  <p className="text-body text-muted">
                    {pointChargeConfirmClosedMessage}
                  </p>
                )}
                {pending && (
                  <PointChargeControls
                    key={order.updated_at}
                    orderId={order.id}
                    orderNo={order.order_no}
                    depositorName={order.depositor_name}
                    amount={order.amount}
                    bonusPoints={order.bonus_points}
                    updatedAt={order.updated_at}
                    hasMember={order.user_id !== null}
                    confirmClosed={order.confirmClosed}
                  />
                )}
                {order.payment_status === "paid" && (
                  <Button
                    href={`${pointChargesPath}/${order.id}`}
                    variant="secondary"
                  >
                    상세·환불
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-card border border-border bg-surface p-4 text-body text-muted">
          {page > 1
            ? "이 페이지에 충전 주문이 없습니다."
            : "조건에 맞는 충전 주문이 없습니다."}
        </p>
      )}
      {(page > 1 || hasNext) && (
        <nav
          aria-label="충전 주문 페이지"
          className="flex flex-wrap items-center gap-3"
        >
          {page > 1 && (
            <Button
              href={pointChargesUrl(status, page - 1, orderNo)}
              variant="secondary"
            >
              이전
            </Button>
          )}
          <span className="text-label">{page}쪽</span>
          {hasNext && (
            <Button
              href={pointChargesUrl(status, page + 1, orderNo)}
              variant="secondary"
            >
              다음
            </Button>
          )}
        </nav>
      )}
    </>
  );
}

function OrderTime({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-caption text-muted">{label}</dt>
      <dd>
        <time dateTime={value}>{formatTime(value)}</time>
      </dd>
    </div>
  );
}
