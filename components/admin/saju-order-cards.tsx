import type { ReactNode } from "react";
import Link from "next/link";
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
  sajuStatusBadgeTone,
} from "@/lib/admin/saju-order-rules";
import { formatWon } from "@/lib/products/rules";

const deskListClass =
  "hidden w-full min-w-0 desk:block desk:overflow-x-auto desk:rounded-card desk:border desk:border-border desk:bg-surface desk:contain-layout";
const deskTableClass =
  "w-full table-fixed border-collapse text-left text-caption desk:max-[1279px]:min-w-[1120px]";
const deskLinkClass =
  "inline-flex min-h-11 w-full cursor-pointer items-center justify-end text-right font-bold text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";
const cellClass = "border-t border-border px-4 py-3.5 align-middle break-words";

const deskHeaders = [
  "주문번호",
  "주문 시각",
  "상품명",
  "이름",
  "연락처",
  "금액",
  "결제 방식",
  "결제 상태",
  "입금 기한",
  "결과지",
  "",
] as const;

function orderHref(id: string, returnTo: string) {
  return `/admin/saju-orders/${id}?returnTo=${encodeURIComponent(returnTo)}`;
}

function depositDue(row: AdminSajuOrderSummary) {
  const due = sajuBankTransferFields(row).find(
    ([label]) => label === "입금 기한",
  );
  return due ? due[1] : "없음";
}

function orderAmountLabel(
  amount: number,
  paymentMethod: AdminSajuOrderSummary["payment_method"],
) {
  if (paymentMethod === "points")
    return `${amount.toLocaleString("ko-KR")}포인트`;
  return formatWon(amount);
}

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
    <>
      <ul className="grid gap-2 @3xl/app:gap-3 desk:hidden">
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
                <span className="font-extrabold whitespace-nowrap text-pink">
                  {orderAmountLabel(row.amount, row.payment_method)}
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
              href={orderHref(row.id, returnTo)}
            >
              주문 상세
            </Button>
          </li>
        ))}
      </ul>
      <div data-admin-desk-list className={deskListClass}>
        <table className={deskTableClass}>
          <caption className="sr-only">AI 사주 주문 목록</caption>
          <colgroup>
            <col className="w-[12.5%]" />
            <col className="w-[11.5%]" />
            <col className="w-[7.7%]" />
            <col className="w-[6.7%]" />
            <col className="w-[10.6%]" />
            <col className="w-[7.7%]" />
            <col className="w-[6.7%]" />
            <col className="w-[9.6%]" />
            <col className="w-[11.5%]" />
            <col className="w-[7.7%]" />
            <col className="w-[7.8%]" />
          </colgroup>
          <thead>
            <tr className="bg-background text-fine font-bold text-muted">
              {deskHeaders.map((label) => (
                <th key={label || "detail"} scope="col" className="px-4 py-3">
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
                <td className={cellClass}>{formatTime(row.created_at)}</td>
                <td className={cellClass}>{row.product_name}</td>
                <td className={cellClass}>{row.customer_name}</td>
                <td className={cellClass}>{row.customer_phone}</td>
                <td className={`${cellClass} font-bold whitespace-nowrap`}>
                  {orderAmountLabel(row.amount, row.payment_method)}
                </td>
                <td className={cellClass}>
                  {sajuLabel(sajuPaymentMethodLabels, row.payment_method)}
                </td>
                <td className={cellClass}>
                  <Badge
                    tone={sajuStatusBadgeTone(sajuPaymentStatusLabel(row, now))}
                  >
                    {sajuPaymentStatusLabel(row, now)}
                  </Badge>
                </td>
                <td className={cellClass}>{depositDue(row)}</td>
                <td className={cellClass}>
                  <Badge
                    tone={sajuStatusBadgeTone(
                      sajuLabel(sajuReportStatusLabels, row.report_status),
                    )}
                  >
                    {sajuLabel(sajuReportStatusLabels, row.report_status)}
                  </Badge>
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

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-muted">{label}</dt>
      <dd className="mt-1 wrap-anywhere">{children}</dd>
    </div>
  );
}
