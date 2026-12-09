import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatTime } from "@/lib/admin/reservation-rules";
import {
  sajuBankTransferFields,
  type AdminSajuOrderSummary,
} from "@/lib/admin/saju-orders";
import {
  sajuLabel,
  sajuPaymentMethodLabels,
  sajuPaymentStatusLabel,
  sajuReportStatusLabels,
} from "@/lib/admin/saju-order-rules";
import { formatWon } from "@/lib/products/rules";

export function SajuOrderCards({
  rows,
  returnTo,
  now,
}: {
  rows: AdminSajuOrderSummary[];
  returnTo: string;
  now: number;
}) {
  if (!rows.length)
    return (
      <p className="rounded-card border border-border bg-surface p-4 text-muted">
        조건에 맞는 주문이 없습니다.
      </p>
    );
  return (
    <ul className="grid gap-2 @3xl/app:gap-3">
      {rows.map((row) => (
        <li
          key={row.id}
          className="min-w-0 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
        >
          <dl className="grid gap-2 text-sm">
            <Fact label="주문번호">
              <span className="font-bold">{row.order_no}</span>
            </Fact>
            <Fact label="주문 시각">{formatTime(row.created_at)}</Fact>
            <Fact label="상품명">{row.product_name}</Fact>
            <Fact label="이름">{row.customer_name}</Fact>
            <Fact label="연락처">{row.customer_phone}</Fact>
            <Fact label="금액">
              <span className="font-extrabold text-pink">
                {formatWon(row.amount)}
              </span>
            </Fact>
            <Fact label="결제 방식">
              {sajuLabel(sajuPaymentMethodLabels, row.payment_method)}
            </Fact>
            <div className="min-w-0">
              <dt className="text-muted">결제 상태</dt>
              <dd className="mt-1">
                <Badge>{sajuPaymentStatusLabel(row, now)}</Badge>
              </dd>
            </div>
            {sajuBankTransferFields(row).map(([label, value]) => (
              <Fact key={label} label={label}>
                {value}
              </Fact>
            ))}
            <div className="min-w-0">
              <dt className="text-muted">결과지 상태</dt>
              <dd className="mt-1">
                <Badge>
                  {sajuLabel(sajuReportStatusLabels, row.report_status)}
                </Badge>
              </dd>
            </div>
          </dl>
          <Button
            className="mt-3"
            variant="secondary"
            href={`/admin/saju-orders/${row.id}?returnTo=${encodeURIComponent(returnTo)}`}
          >
            주문 상세
          </Button>
        </li>
      ))}
    </ul>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-muted">{label}</dt>
      <dd className="mt-1 wrap-anywhere">{children}</dd>
    </div>
  );
}
