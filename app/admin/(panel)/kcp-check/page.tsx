import { Suspense } from "react";
import Link from "next/link";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { getKcpChecks, type KcpCheck } from "@/lib/admin/kcp-check";
import { formatTime } from "@/lib/admin/reservation-rules";
import { sajuPaymentMethodLabels } from "@/lib/admin/saju-order-rules";
import { formatWon } from "@/lib/products/rules";

const title = "카드 결제 확인";
const pendingTitle = "확인 필요";
const cancelledTitle = "취소됐지만 승인 시작 기록이 있음";
const guidance =
  "KCP 상점관리자에서 상점 주문번호로 조회해, 승인된 거래가 있으면 취소하세요. 취소 뒤에도 이 목록에 남으면 개발 담당에게 알려 주세요.";
const cancelledGuidance =
  "카드 승인이 거절됐거나 손님이 결제를 멈춘 정상 건이 대부분이에요. KCP 상점관리자에서 상점 주문번호로 조회해 승인된 거래가 남아 있으면 취소하세요.";

const kindLabels = {
  report: "결과지",
  pass: "상담권",
  shop: "천사샵",
  booking: "예약",
} as const;

const detailUrls = {
  report: "/admin/saju-orders/",
  pass: "/admin/saju-chat?order=",
  shop: "/admin/orders/",
  booking: "/admin/reservations/",
} as const;

const columns = [
  { label: "종류", width: "9%" },
  { label: "번호", width: "18%" },
  { label: "상점 주문번호", width: "23%" },
  { label: "금액", width: "12%" },
  { label: "결제수단", width: "11%" },
  { label: "승인 시작 시각", width: "16%" },
  { label: "상세", width: "11%" },
] as const;

export default function AdminKcpCheckPage() {
  return (
    <Suspense fallback={<AdminPageSkeleton title={title} />}>
      <KcpChecks />
    </Suspense>
  );
}

async function KcpChecks() {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  const rows = await getKcpChecks();
  if (!rows) return <AdminAccessDenied />;
  const pending = rows.filter((row) => row.group === "pending");
  const cancelled = rows.filter((row) => row.group === "cancelled");

  return (
    <div className="min-w-0 space-y-4">
      <div className="space-y-4 desk:space-y-1">
        <h1 className="text-title font-bold desk:text-[28px] desk:leading-9 desk:font-extrabold">
          {title}
        </h1>
        <p className="text-sm text-muted desk:text-caption">
          오래된 승인 시작 시각 순 · 한국 시간 기준
        </p>
      </div>
      <p className="text-sm text-muted">총 {rows.length}건</p>
      <section aria-labelledby="kcp-check-pending" className="space-y-3">
        <h2 id="kcp-check-pending" className="text-subtitle font-bold">
          {pendingTitle}
        </h2>
        <p className="rounded-card border border-border bg-surface p-4 text-body">
          {guidance}
        </p>
        {pending.length > 0 && (
          <CheckList rows={pending} title={pendingTitle} />
        )}
      </section>
      {cancelled.length > 0 && (
        <section aria-labelledby="kcp-check-cancelled" className="space-y-3">
          <h2 id="kcp-check-cancelled" className="text-subtitle font-bold">
            {cancelledTitle}
          </h2>
          <p className="rounded-card border border-border bg-surface p-4 text-body">
            {cancelledGuidance}
          </p>
          <CheckList rows={cancelled} title={cancelledTitle} />
        </section>
      )}
      {rows.length === 0 && (
        <p className="rounded-card border border-border bg-surface p-4 text-muted">
          확인할 카드 결제가 없어요
        </p>
      )}
    </div>
  );
}

function rowValues(row: KcpCheck) {
  return [
    kindLabels[row.kind],
    row.displayNo,
    row.orderNo,
    formatWon(row.amount),
    sajuPaymentMethodLabels[row.paymentMethod],
    <time key="time" dateTime={row.approvalStartedAt}>
      {formatTime(row.approvalStartedAt)}
    </time>,
    <DetailLink key="detail" row={row} />,
  ];
}

function CheckList({ rows, title }: { rows: KcpCheck[]; title: string }) {
  return (
    <>
      <ul className="grid gap-2 @3xl/app:gap-3 desk:hidden">
        {rows.map((row) => (
          <li
            key={`${row.kind}:${row.id}`}
            className="min-w-0 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
          >
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-2 text-label">
              {rowValues(row).map((value, index) => (
                <div key={columns[index].label} className="contents">
                  <dt className="text-muted">{columns[index].label}</dt>
                  <dd className="wrap-anywhere">{value}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
      <div className="hidden w-full min-w-0 desk:block desk:overflow-x-auto desk:rounded-card desk:border desk:border-border desk:bg-surface desk:contain-layout">
        <table className="w-full table-fixed border-collapse text-left text-label">
          <caption className="sr-only">{title} 목록</caption>
          <colgroup>
            {columns.map(({ label, width }) => (
              <col key={label} style={{ width }} />
            ))}
          </colgroup>
          <thead>
            <tr className="bg-background text-caption font-bold text-muted">
              {columns.map(({ label }) => (
                <th
                  key={label}
                  scope="col"
                  className="px-2 py-3 desk:min-[1280px]:px-5"
                >
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${row.kind}:${row.id}`}>
                {rowValues(row).map((value, index) => (
                  <td
                    key={columns[index].label}
                    className="border-t border-border px-2 py-3.5 align-middle wrap-anywhere desk:min-[1280px]:px-5"
                  >
                    {value}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function DetailLink({ row }: { row: KcpCheck }) {
  return (
    <Link
      href={`${detailUrls[row.kind]}${encodeURIComponent(row.id)}`}
      prefetch={false}
      aria-label={`상세 보기: ${kindLabels[row.kind]} ${row.displayNo}`}
      className="inline-flex min-h-11 cursor-pointer items-center rounded-full border border-brand px-4 font-bold text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand desk:rounded-none desk:border-0 desk:px-0"
    >
      상세 보기
    </Link>
  );
}
