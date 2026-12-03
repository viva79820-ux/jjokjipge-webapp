import { Button } from "@/components/ui/button";
import {
  orderActionLabel,
  orderActionVariant,
  orderStatusLine,
  paidLine,
  reportPath,
  type ListedOrder,
} from "./me-text";

export function OrderList({
  orders,
  now,
}: {
  orders: ListedOrder[];
  now: number;
}) {
  return (
    <div className="flex flex-col gap-4">
      {orders.map((order) => {
        const href = reportPath(order.id);
        return (
          <article
            key={order.id}
            className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4"
          >
            <div className="flex flex-col gap-0.5">
              <h2 className="text-body font-extrabold">{order.productName}</h2>
              <p className="text-caption text-muted">
                {paidLine(order.paidAt)}
              </p>
              <p className="text-caption font-bold text-brand-deep">
                {orderStatusLine(order, now)}
              </p>
            </div>
            {href ? (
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
