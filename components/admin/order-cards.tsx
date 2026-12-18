import Link from "next/link";
import {
  OrderStatusBadge,
  orderStatusLabels,
} from "@/components/order-lookup/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { orderPaymentLabels } from "@/lib/admin/order-rules";
import { formatTime } from "@/lib/admin/reservation-rules";
import type { AdminOrderSummary } from "@/lib/admin/orders";
import { formatWon } from "@/lib/products/rules";

const deskListClass =
  "hidden w-full min-w-0 desk:block desk:overflow-x-auto desk:rounded-card desk:border desk:border-border desk:bg-surface desk:contain-layout";
const deskTableClass =
  "w-full table-fixed border-collapse text-left text-label desk:max-[1279px]:min-w-[1120px]";
const deskLinkClass =
  "inline-flex min-h-11 w-full cursor-pointer items-center justify-end text-right font-bold text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";
const cellClass = "border-t border-border px-5 py-3.5 align-middle";

const deskHeaders = [
  "주문번호",
  "상태",
  "주문 시각",
  "주문자",
  "금액",
  "송장번호",
  "",
] as const;

function orderHref(id: string, returnTo?: string) {
  return `/admin/orders/${id}${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ""}`;
}

export function OrderCards({
  rows,
  returnTo,
}: {
  rows: AdminOrderSummary[];
  returnTo?: string;
}) {
  if (!rows.length)
    return (
      <p className="rounded-card border border-border bg-surface p-4 text-muted">
        조건에 맞는 주문이 없습니다.
      </p>
    );
  return (
    <>
      <ul className="grid gap-2 @3xl/app:gap-3 desk:hidden">
        {rows.map((row) => (
          <li
            key={row.id}
            className="min-w-0 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="break-all font-bold">{row.order_no}</p>
              <div className="flex flex-wrap items-center gap-2">
                {row.requires_shipping === false ? (
                  <Badge>타로 상담</Badge>
                ) : null}
                <OrderStatusBadge status={row.status} />
              </div>
            </div>
            <p className="mt-2 text-sm">{formatTime(row.created_at)}</p>
            <p className="mt-1 break-words text-sm">
              {row.customer_name} · {formatWon(row.total)}
            </p>
            <p className="mt-1 text-sm text-muted">
              {orderPaymentLabels[row.payment_method]}
            </p>
            {row.tracking_number && (
              <p className="mt-1 text-sm break-all text-muted">
                송장번호 {row.tracking_number}
              </p>
            )}
            <Button
              className="mt-2"
              variant="secondary"
              href={orderHref(row.id, returnTo)}
            >
              주문 상세
            </Button>
          </li>
        ))}
      </ul>
      <div data-admin-desk-list className={deskListClass}>
        <table className={deskTableClass}>
          <caption className="sr-only">주문 목록</caption>
          <colgroup>
            <col className="w-[16%]" />
            <col className="w-[16%]" />
            <col className="w-[16%]" />
            <col className="w-[12%]" />
            <col className="w-[12%]" />
            <col className="w-[14%]" />
            <col className="w-[14%]" />
          </colgroup>
          <thead>
            <tr className="bg-background text-caption font-bold text-muted">
              {deskHeaders.map((label) => (
                <th key={label || "detail"} scope="col" className="px-5 py-3">
                  {label || <span className="sr-only">상세</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td className={`${cellClass} font-semibold break-all`}>
                  {row.order_no}
                </td>
                <td className={cellClass}>
                  <div className="flex flex-wrap items-center gap-2">
                    {row.requires_shipping === false ? (
                      <Badge>타로 상담</Badge>
                    ) : null}
                    {row.status === "cancelled" ? (
                      <Badge tone="quiet">{orderStatusLabels.cancelled}</Badge>
                    ) : (
                      <OrderStatusBadge status={row.status} />
                    )}
                  </div>
                  <p className="mt-1 text-caption text-muted">
                    {orderPaymentLabels[row.payment_method]}
                  </p>
                </td>
                <td className={`${cellClass} break-words`}>
                  {formatTime(row.created_at)}
                </td>
                <td className={`${cellClass} break-words`}>
                  {row.customer_name}
                </td>
                <td className={`${cellClass} font-bold whitespace-nowrap`}>
                  {formatWon(row.total)}
                </td>
                <td className={`${cellClass} break-all`}>
                  {row.tracking_number ?? "없음"}
                </td>
                <td className={cellClass}>
                  <Link
                    href={orderHref(row.id, returnTo)}
                    className={deskLinkClass}
                  >
                    주문 상세
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function OrderAdminLoading() {
  return (
    <p role="status" className="p-4 text-muted">
      주문 정보를 불러오고 있습니다.
    </p>
  );
}
