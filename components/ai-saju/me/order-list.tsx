import { Button } from "@/components/ui/button";
import { BankTransferAccount } from "@/components/payments/bank-transfer-account";
import type { SajuLookupOrder } from "@/lib/ai-saju/lookup-actions";
import type { BankTransferConfig } from "@/lib/bank-transfer-config";
import { formatWon } from "@/lib/products/rules";
import {
  bankPaymentLabel,
  formatDepositDue,
  orderActionLabel,
  orderActionVariant,
  orderReportPath,
  orderStatusLine,
  paidLine,
} from "./me-text";

export function OrderList({
  orders,
  now,
  bank,
}: {
  orders: SajuLookupOrder[];
  now: number;
  bank: BankTransferConfig | null;
}) {
  return (
    <div className="flex flex-col gap-4">
      {orders.map((order) => {
        const href = orderReportPath(order, now);
        const bankLabel = bankPaymentLabel(order);
        return (
          <article
            key={order.id}
            className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4"
          >
            <div className="flex flex-col gap-0.5">
              <h2 className="text-body font-extrabold">{order.productName}</h2>
              {bankLabel ? (
                <>
                  <p className="text-caption text-muted">
                    주문번호 {order.orderNo}
                  </p>
                  <p className="text-caption font-bold text-brand-deep">
                    {bankLabel}
                  </p>
                </>
              ) : null}
              {order.paymentStatus === "paid" ? (
                <>
                  {order.paymentMethod !== "bank_transfer" ? (
                    <p className="text-caption text-muted">
                      {paidLine(order.paidAt)}
                    </p>
                  ) : null}
                  <p className="text-caption font-bold text-brand-deep">
                    {orderStatusLine(order, now)}
                  </p>
                </>
              ) : null}
            </div>
            {order.paymentStatus === "pending" && order.deposit ? (
              <section className="min-w-0 rounded-input bg-background p-3 text-label wrap-anywhere">
                <h3 className="font-bold">입금 안내</h3>
                <BankTransferAccount account={bank ?? undefined} />
                <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
                  <dt>입금 금액</dt>
                  <dd className="font-bold">
                    {formatWon(order.deposit.amount)}
                  </dd>
                  <dt>입금자명</dt>
                  <dd>{order.deposit.depositorName}</dd>
                  <dt>입금 기한</dt>
                  <dd>{formatDepositDue(order.deposit.dueAt)} (한국 시간)</dd>
                </dl>
              </section>
            ) : null}
            {order.paymentStatus === "paid" && href ? (
              <Button
                href={href}
                variant={orderActionVariant(order.reportStatus)}
                className="h-12 w-full"
              >
                {orderActionLabel(order.reportStatus)}
              </Button>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}
