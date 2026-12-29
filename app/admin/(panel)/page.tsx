import { Suspense } from "react";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { DashboardDesk } from "@/components/admin/dashboard-desk";
import { ReservationCards } from "@/components/admin/reservation-cards";
import { Button } from "@/components/ui/button";
import { SectionTitle } from "@/components/ui/section-title";
import { getDashboard } from "@/lib/admin/dashboard";

export default function AdminPage() {
  return (
    <Suspense
      fallback={
        <AdminPageSkeleton
          title="대시보드"
          heading="xl"
          description="모든 날짜와 시각은 한국 시간(Asia/Seoul) 기준입니다."
          rows={5}
        />
      }
    >
      <Dashboard />
    </Suspense>
  );
}

async function Dashboard() {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  const data = await getDashboard();
  if (!data) return <AdminAccessDenied />;
  return (
    <>
      <div className="space-y-7 @3xl/app:space-y-9 desk:hidden">
        <h1 className="text-xl font-bold">대시보드</h1>
        <section className="space-y-3 rounded-card border border-border bg-surface p-4">
          <h2 className="text-subtitle font-bold">입금·상담권 관리</h2>
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="secondary"
              href="/admin/orders?status=pending_payment"
              className="h-auto whitespace-normal px-3 text-center"
            >
              천사샵 입금 대기 주문
            </Button>
            <Button
              variant="secondary"
              href="/admin/saju-orders?status=pending"
              className="h-auto whitespace-normal px-3 text-center"
            >
              AI 사주 결과지 입금 대기
            </Button>
            <Button
              variant="secondary"
              href="/admin/saju-chat"
              className="h-auto whitespace-normal px-3 text-center"
            >
              AI 사주 상담권 관리
            </Button>
            <Button
              variant="secondary"
              href="/admin/point-charges"
              className="h-auto whitespace-normal px-3 text-center"
            >
              포인트 충전 입금 대기
            </Button>
          </div>
        </section>
        <p className="text-sm text-muted">
          모든 날짜와 시각은 한국 시간(Asia/Seoul) 기준입니다.
        </p>
        <div className="grid gap-3 @3xl/app:grid-cols-2">
          <section className="rounded-card border border-border bg-surface p-4">
            <h2 className="font-bold">오늘 예약</h2>
            <p className="my-2 text-2xl font-bold">{data.daily}건</p>
            <Button
              variant="secondary"
              href={`/admin/reservations?from=${data.today}&to=${data.today}&exclude_cancelled=1`}
            >
              오늘 예약 보기
            </Button>
          </section>
          <section className="rounded-card border border-border bg-surface p-4">
            <h2 className="font-bold">입금 대기 예약</h2>
            <p className="my-2 text-2xl font-bold">{data.pending}건</p>
            <Button
              variant="secondary"
              href="/admin/reservations?status=pending_payment"
            >
              입금 대기 예약 보기
            </Button>
          </section>
        </div>
        <section>
          <SectionTitle title="다가오는 상담 일정" />
          <ReservationCards rows={data.upcoming} compact />
        </section>
        <section>
          <SectionTitle title="최근 예약" />
          <ReservationCards rows={data.recent} compact />
        </section>
        <section className="rounded-card border border-border bg-surface p-4">
          <h2 className="font-bold">미답변 문의</h2>
          {data.unanswered === null ? (
            <p role="alert" className="my-2 text-error">
              미답변 문의 수를 불러오지 못했습니다. 다시 불러와 주세요.
            </p>
          ) : (
            <p className="my-2 text-2xl font-bold">
              미답변 문의 {data.unanswered}건
            </p>
          )}
          <Button
            variant="secondary"
            href="/admin/support/inquiries?status=pending"
          >
            미답변 문의 보기
          </Button>
        </section>
      </div>
      <DashboardDesk data={data} />
    </>
  );
}
