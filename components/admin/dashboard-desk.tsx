import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  reservationStatusTone,
  statusText,
} from "@/components/admin/reservation-cards";
import { formatTime } from "@/lib/admin/reservation-rules";
import type { ReservationSummary } from "@/lib/admin/reservations";

const statActionClass =
  "mt-auto h-9! min-h-9! w-fit max-w-full border-border! px-3.5! text-center text-caption! font-semibold! whitespace-normal text-foreground!";

export type DashboardDeskData = {
  today: string;
  daily: number;
  pending: number;
  upcoming: ReservationSummary[];
  recent: ReservationSummary[];
  unanswered: number | null;
};

export function DashboardDesk({ data }: { data: DashboardDeskData }) {
  return (
    <div className="hidden min-w-0 flex-col gap-6 desk:flex">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h1 className="text-[28px] leading-9 font-extrabold">대시보드</h1>
        <p className="text-caption text-muted">
          모든 날짜와 시각은 한국 시간(Asia/Seoul) 기준입니다.
        </p>
      </div>
      <section className="rounded-card border border-border bg-surface px-6 py-5">
        <div className="flex flex-col gap-3 min-[1280px]:flex-row min-[1280px]:items-center min-[1280px]:gap-4">
          <h2 className="shrink-0 text-[16px] leading-6 font-bold">
            입금·상담권 관리
          </h2>
          <div className="grid min-w-0 flex-1 grid-cols-2 gap-3 min-[1280px]:grid-cols-4">
            <Button
              variant="secondary"
              href="/admin/orders?status=pending_payment"
              className="h-auto min-h-11 w-full whitespace-normal px-3 text-center"
            >
              천사샵 입금 대기 주문
            </Button>
            <Button
              variant="secondary"
              href="/admin/saju-orders?status=pending"
              className="h-auto min-h-11 w-full whitespace-normal px-3 text-center"
            >
              AI 사주 결과지 입금 대기
            </Button>
            <Button
              variant="secondary"
              href="/admin/saju-chat"
              className="h-auto min-h-11 w-full whitespace-normal px-3 text-center"
            >
              AI 사주 상담권 관리
            </Button>
            <Button
              variant="secondary"
              href="/admin/point-charges"
              className="h-auto min-h-11 w-full whitespace-normal px-3 text-center"
            >
              포인트 충전 입금 대기
            </Button>
          </div>
        </div>
      </section>
      <div className="grid grid-cols-3 gap-4">
        <StatCard
          title="오늘 예약"
          value={`${data.daily}건`}
          href={`/admin/reservations?from=${data.today}&to=${data.today}&exclude_cancelled=1`}
          action="오늘 예약 보기"
        />
        <StatCard
          title="입금 대기 예약"
          value={`${data.pending}건`}
          href="/admin/reservations?status=pending_payment"
          action="입금 대기 예약 보기"
        />
        <section className="flex min-w-0 flex-col gap-2 rounded-card border border-border bg-surface px-6 py-5">
          <h2 className="text-body font-bold text-muted">미답변 문의</h2>
          {data.unanswered === null ? (
            <p role="alert" className="text-error">
              미답변 문의 수를 불러오지 못했습니다. 다시 불러와 주세요.
            </p>
          ) : (
            <p className="text-[32px] leading-10 font-extrabold">
              {data.unanswered}건
            </p>
          )}
          <Button
            variant="secondary"
            href="/admin/support/inquiries?status=pending"
            className={statActionClass}
          >
            미답변 문의 보기
          </Button>
        </section>
      </div>
      <div className="grid gap-4 min-[1280px]:grid-cols-2">
        <ReservationTable title="다가오는 상담 일정" rows={data.upcoming} />
        <ReservationTable title="최근 예약" rows={data.recent} />
      </div>
    </div>
  );
}

function StatCard({
  title,
  value,
  href,
  action,
}: {
  title: string;
  value: string;
  href: string;
  action: string;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-2 rounded-card border border-border bg-surface px-6 py-5">
      <h2 className="text-body font-bold text-muted">{title}</h2>
      <p className="text-[32px] leading-10 font-extrabold">{value}</p>
      <Button variant="secondary" href={href} className={statActionClass}>
        {action}
      </Button>
    </section>
  );
}

function ReservationTable({
  title,
  rows,
}: {
  title: string;
  rows: ReservationSummary[];
}) {
  return (
    <section className="min-w-0 rounded-card border border-border bg-surface px-6 py-5">
      <h2 className="mb-3 text-[18px] leading-7 font-bold">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-muted">조건에 맞는 예약이 없습니다.</p>
      ) : (
        <table className="w-full table-fixed text-left text-label">
          <thead>
            <tr className="border-b border-border text-caption text-muted">
              <th className="w-[30%] pb-2 font-medium">예약번호</th>
              <th className="w-[34%] pb-2 font-medium">상담 일시</th>
              <th className="w-[18%] pb-2 font-medium">상담사</th>
              <th className="w-[18%] pb-2 font-medium">상태</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const status = statusText(row);
              return (
                <tr key={row.id} className="border-b border-background">
                  <td className="py-2 pr-2 align-middle break-all">
                    <Link
                      href={`/admin/reservations/${row.id}`}
                      className="font-semibold text-brand"
                    >
                      {row.reservation_no}
                    </Link>
                  </td>
                  <td className="py-2 pr-2 align-middle break-words">
                    {formatTime(row.starts_at)}
                  </td>
                  <td className="py-2 pr-2 align-middle break-words">
                    {row.counselors?.name ?? "상담사 정보 없음"}
                  </td>
                  <td className="py-2 align-middle">
                    <Badge
                      tone={reservationStatusTone(status)}
                      className="max-w-full"
                    >
                      {status}
                    </Badge>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
