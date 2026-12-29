import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { ReservationControls } from "@/components/admin/reservation-controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getReservationDetail } from "@/lib/admin/reservations";
import {
  formatTime,
  isKcpReservation,
  isPointReservation,
  kcpPartialClaim,
  safeReturn,
  statusLabels,
  type Search,
} from "@/lib/admin/reservation-rules";
import { cancellationStatusLabel } from "@/lib/reservations/deposit-expiry";
import { createClient } from "@/lib/supabase/server";

async function getKcpDetails(id: string, version: string) {
  const db = await createClient();
  const { data, error } = await db
    .from("reservations")
    .select("kcp_tno,kcp_refunded_amount")
    .eq("id", id)
    .eq("updated_at", version)
    .maybeSingle<{ kcp_tno: string | null; kcp_refunded_amount: number }>();
  if (error || !data) throw new Error("카드 결제 정보를 불러오지 못했습니다.");
  return data;
}

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Search> };
export default function Page(props: Props) {
  return (
    <Suspense
      fallback={<AdminPageSkeleton title="예약 상세" heading="xl" rows={5} />}
    >
      <Detail {...props} />
    </Suspense>
  );
}
async function Detail({ params, searchParams }: Props) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  const { id } = await params;
  const row = await getReservationDetail(id);
  if (!row) notFound();
  const back = safeReturn((await searchParams).returnTo);
  const kcp = isKcpReservation(row.payment_method)
    ? await getKcpDetails(row.id, row.updated_at)
    : null;
  const pointPayment = isPointReservation(row.payment_method);
  const cancelReason = row.status === "cancelled" ? row.cancel_reason : null;
  const groups = [
    {
      title: "예약 정보",
      fields: [
        ["상담사", row.counselors?.name ?? "정보 없음"],
        ["근무 매장", row.counselors?.stores?.name ?? "정보 없음"],
        ["예약 당시 상품명", row.product_name],
        ["예약 당시 상담 시간", `${row.minutes}분`],
        ["상담 시작", formatTime(row.starts_at)],
        ["상담 종료", formatTime(row.ends_at)],
      ],
    },
    {
      title: "고객 정보",
      fields: [
        ["고객명", row.customer_name],
        ["전화번호", row.customer_phone],
        ["이메일", row.customer_email],
      ],
    },
    {
      title: "결제 정보",
      fields: [
        [
          "예약 당시 금액",
          `${row.price.toLocaleString("ko-KR")}${pointPayment ? "포인트" : "원"}`,
        ],
        [
          "결제 방식",
          pointPayment
            ? "포인트"
            : row.payment_method === "kcp_test"
              ? "KCP 테스트"
              : row.payment_method === "kcp_live"
                ? "KCP 카드"
                : row.payment_method === "bank_transfer"
                  ? "무통장입금"
                  : "카드결제",
        ],
        ...(kcp
          ? [
              ["거래번호", kcp.kcp_tno ?? "기록 없음"],
              [
                "환불된 금액",
                `${kcp.kcp_refunded_amount.toLocaleString("ko-KR")}원`,
              ],
            ]
          : pointPayment
            ? []
            : [["입금자명", row.depositor_name ?? "기록 없음"]]),
      ],
    },
    {
      title: "처리 기록",
      fields: [
        ["접수 시각", formatTime(row.created_at)],
        ["확정 시각", formatTime(row.confirmed_at)],
        ["완료 시각", formatTime(row.completed_at)],
        ["취소 시각", formatTime(row.cancelled_at)],
        [
          "취소 사유",
          cancellationStatusLabel(
            row.status,
            cancelReason,
            cancelReason ?? "기록 없음",
          ),
        ],
      ],
    },
  ];
  return (
    <div className="space-y-4 desk:grid desk:min-w-0 desk:grid-cols-12 desk:items-start desk:gap-6 desk:space-y-0!">
      <div
        data-admin-desk-main
        className="space-y-4 desk:col-span-8 desk:col-start-1 desk:row-start-1 desk:flex desk:min-w-0 desk:flex-col desk:gap-4 desk:space-y-0!"
      >
        <Button href={back} variant="secondary" className="desk:self-start">
          예약 목록으로
        </Button>
        <h1 className="text-xl font-bold desk:text-[28px] desk:leading-9 desk:font-extrabold">
          예약 상세
        </h1>
        <div className="flex flex-wrap items-center gap-3">
          <p className="break-all text-lg font-bold">{row.reservation_no}</p>
          <Badge>
            {cancellationStatusLabel(
              row.status,
              cancelReason,
              kcp && row.status === "pending_payment"
                ? "카드 결제 대기"
                : statusLabels[row.status],
            )}
          </Badge>
        </div>
        <p className="text-sm text-muted">
          모든 날짜와 시각은 한국 시간(Asia/Seoul) 기준입니다.
        </p>
        <div className="grid gap-3 @3xl/app:grid-cols-2">
          {groups.map((group) => (
            <section
              key={group.title}
              aria-label={group.title}
              className="min-w-0 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
            >
              <h2 className="mb-3 text-lg font-bold">{group.title}</h2>
              <dl className="space-y-3">
                {group.fields.map(([label, value]) => (
                  <div key={label} className="min-w-0">
                    <dt className="text-sm text-muted">{label}</dt>
                    <dd className="mt-1 break-all whitespace-pre-wrap">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
      <div
        data-admin-desk-aside
        className="desk:sticky desk:top-6 desk:col-span-4 desk:col-start-9 desk:row-start-1 desk:min-w-0 desk:self-start"
      >
        <ReservationControls
          id={row.id}
          version={row.updated_at}
          status={row.status}
          reservationNo={row.reservation_no}
          bankTransfer={row.payment_method === "bank_transfer"}
          pointRefundAmount={pointPayment ? row.price : null}
          cardRefund={
            kcp && row.status === "confirmed" && kcp.kcp_tno
              ? {
                  remainingAmount: row.price - kcp.kcp_refunded_amount,
                  needsReview: row.cancel_reason === kcpPartialClaim,
                }
              : null
          }
        />
      </div>
    </div>
  );
}
