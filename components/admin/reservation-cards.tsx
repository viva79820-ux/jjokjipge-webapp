import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatTime, statusLabels } from "@/lib/admin/reservation-rules";
import type { ReservationSummary } from "@/lib/admin/reservations";
import {
  cancellationStatusLabel,
  depositExpiredStatusLabel,
} from "@/lib/reservations/deposit-expiry";

const deskListClass =
  "hidden w-full min-w-0 desk:block desk:overflow-x-auto desk:rounded-card desk:border desk:border-border desk:bg-surface desk:contain-layout";
const deskTableClass =
  "w-full table-fixed border-collapse text-left text-label desk:max-[1279px]:min-w-[1120px]";
const deskLinkClass =
  "inline-flex min-h-11 w-full cursor-pointer items-center justify-end text-right font-bold text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

const deskHeaders = [
  "예약번호",
  "상태",
  "상담 일시",
  "상담사",
  "예약자",
  "상품",
  "금액",
  "",
] as const;

function reservationHref(id: string, returnTo?: string) {
  return `/admin/reservations/${id}${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ""}`;
}

export function statusText(row: ReservationSummary) {
  const pendingLabel =
    row.status === "pending_payment" &&
    (row.payment_method === "kcp_test" || row.payment_method === "kcp_live")
      ? "카드 결제 대기"
      : statusLabels[row.status];
  return cancellationStatusLabel(row.status, row.cancel_reason, pendingLabel);
}

function reservationAmount(row: ReservationSummary) {
  const amount = row.price.toLocaleString("ko-KR");
  return row.payment_method === "points" ? `${amount}포인트` : `${amount}원`;
}

export function reservationStatusTone(label: string) {
  if (label === "입금 대기" || label === "카드 결제 대기")
    return "wait" as const;
  if (label === "확정") return "confirmed" as const;
  if (label === "완료") return "done" as const;
  if (label === "취소" || label === depositExpiredStatusLabel)
    return "quiet" as const;
  return "soft" as const;
}

export function ReservationCards({
  rows,
  returnTo,
  compact = false,
  deskTable = false,
}: {
  rows: ReservationSummary[];
  returnTo?: string;
  compact?: boolean;
  deskTable?: boolean;
}) {
  if (!rows.length)
    return (
      <p className="rounded-card border border-border bg-surface p-4 text-muted">
        조건에 맞는 예약이 없습니다.
      </p>
    );
  return (
    <>
      <ul
        className={`grid gap-2 @3xl/app:gap-3${deskTable ? " desk:hidden" : ""}`}
      >
        {rows.map((row) => (
          <li
            key={row.id}
            className="min-w-0 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="break-all font-bold">{row.reservation_no}</p>
              <Badge>{statusText(row)}</Badge>
            </div>
            <p className="mt-2 text-sm">{formatTime(row.starts_at)}</p>
            <p className="mt-1 break-words text-sm">
              {row.counselors?.name ?? "상담사 정보 없음"} · {row.customer_name}
            </p>
            {!compact && (
              <p className="mt-1 break-words text-sm text-muted">
                {row.product_name} · {reservationAmount(row)}
              </p>
            )}
            <Button
              className="mt-2"
              variant="secondary"
              href={reservationHref(row.id, returnTo)}
            >
              예약 상세
            </Button>
          </li>
        ))}
      </ul>
      {deskTable ? (
        <ReservationDeskTable rows={rows} returnTo={returnTo} />
      ) : null}
    </>
  );
}

function ReservationDeskTable({
  rows,
  returnTo,
}: {
  rows: ReservationSummary[];
  returnTo?: string;
}) {
  return (
    <div data-admin-desk-list className={deskListClass}>
      <table className={deskTableClass}>
        <caption className="sr-only">예약 목록</caption>
        <colgroup>
          <col className="w-[16.5%]" />
          <col className="w-[12.5%]" />
          <col className="w-[15.2%]" />
          <col className="w-[8.9%]" />
          <col className="w-[10.1%]" />
          <col className="w-[16.6%]" />
          <col className="w-[10.1%]" />
          <col className="w-[10.1%]" />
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
              <td className="border-t border-border px-5 py-3.5 align-middle font-semibold break-all">
                {row.reservation_no}
              </td>
              <td className="border-t border-border px-5 py-3.5 align-middle">
                <Badge
                  tone={reservationStatusTone(statusText(row))}
                  className="whitespace-nowrap"
                >
                  {statusText(row)}
                </Badge>
              </td>
              <td className="border-t border-border px-5 py-3.5 align-middle break-words">
                {formatTime(row.starts_at)}
              </td>
              <td className="border-t border-border px-5 py-3.5 align-middle break-words">
                {row.counselors?.name ?? "상담사 정보 없음"}
              </td>
              <td className="border-t border-border px-5 py-3.5 align-middle break-words">
                {row.customer_name}
              </td>
              <td className="border-t border-border px-5 py-3.5 align-middle break-words">
                {row.product_name}
              </td>
              <td className="border-t border-border px-5 py-3.5 align-middle font-bold whitespace-nowrap">
                {reservationAmount(row)}
              </td>
              <td className="border-t border-border px-5 py-3.5 align-middle">
                <Link
                  href={reservationHref(row.id, returnTo)}
                  className={deskLinkClass}
                >
                  예약 상세
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AdminLoading() {
  return (
    <p role="status" className="p-4 text-muted">
      예약 정보를 불러오고 있습니다.
    </p>
  );
}
