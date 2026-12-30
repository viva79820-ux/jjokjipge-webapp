import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { InquiryHistory } from "@/components/member-auth/inquiry-history";
import {
  LogoutForm,
  MyPageDeskSlot,
} from "@/components/member-auth/logout-form";
import { deskMenuLinkClass } from "@/components/member-auth/styles";
import {
  gateMemberPage,
  MyPageFrame,
  MyPageSkeleton,
} from "@/components/member-auth/mypage-skeleton";
import { ReloadRestoredPage } from "@/components/member-auth/navigation-reset";
import { OrderHistory } from "@/components/member-auth/order-history";
import {
  PointLoadError,
  PointSummaryCard,
} from "@/components/member-auth/point-history";
import { ProfileForm } from "@/components/member-auth/profile-form";
import { ReservationHistory } from "@/components/member-auth/reservation-history";
import { MyReviews } from "@/components/member-auth/my-reviews";
import { Button } from "@/components/ui/button";
import { getAdmin } from "@/lib/admin/auth";
import { isTeacher } from "@/lib/lectures/data";
import { getMemberInquiries } from "@/lib/member-auth/inquiries";
import { getMemberOrders } from "@/lib/member-auth/orders";
import { getMemberReservations } from "@/lib/member-auth/reservations";
import { isPointsEnabled } from "@/lib/points/feature";
import { getMemberPointOverview } from "@/lib/points/member";
import { listMyReviewsWithAuthors } from "@/lib/reviews/member-data";
import { canWriteReview } from "@/lib/reviews/member-rules";
import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: `마이페이지 | ${siteConfig.name}`,
  robots: { index: false, follow: false },
};

export default function Page({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string | string[] }>;
}) {
  return (
    <MyPageFrame>
      <Suspense fallback={<MyPageSkeleton />}>
        <MemberPage searchParams={searchParams} />
      </Suspense>
    </MyPageFrame>
  );
}

async function MemberPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string | string[] }>;
}) {
  const member = await gateMemberPage();
  if (!member) redirect("/login");
  const pointsEnabled = isPointsEnabled();
  const [admin, orders, reservations, reviews, inquiries, teacher, points] =
    await Promise.all([
      getAdmin(),
      getMemberOrders(member.id),
      getMemberReservations(member.id),
      listMyReviewsWithAuthors().then(
        (rows) => ({ rows, unavailable: false }),
        () => ({ rows: [], unavailable: true }),
      ),
      getMemberInquiries(member.id),
      isTeacher(member.id),
      pointsEnabled ? getMemberPointOverview(member.id) : Promise.resolve(null),
    ]);
  const notice = (await searchParams).notice;
  const reviewedReservationIds = new Set(
    reviews.rows
      .map((review) => review.reservation_id)
      .filter((id): id is string => Boolean(id)),
  );
  const writableCount = reviews.unavailable
    ? 0
    : reservations.filter((reservation) =>
        canWriteReview(reservation, reviewedReservationIds),
      ).length;
  return (
    <div key={member.id} className="desk:min-w-0">
      <ReloadRestoredPage />
      <MyPageDeskSlot slot="account">
        <div className="rounded-card border border-border bg-surface p-5">
          <p className="text-subtitle font-bold wrap-anywhere">
            {member.name ?? "등록된 이름이 없어요."}
          </p>
          <p className="mt-1 text-label break-all text-muted">{member.email}</p>
        </div>
      </MyPageDeskSlot>
      <MyPageDeskSlot slot="lecture">
        {teacher ? (
          <Link href="/mypage/lectures" className={deskMenuLinkClass}>
            강의 관리
          </Link>
        ) : null}
      </MyPageDeskSlot>
      {notice === "password" && (
        <p role="status" className="mt-5 text-label font-semibold text-brand">
          비밀번호를 변경했어요.
        </p>
      )}
      {notice === "review-saved" && (
        <p role="status" className="mt-5 text-label font-semibold text-brand">
          후기를 저장했어요.
        </p>
      )}
      {notice === "review-deleted" && (
        <p role="status" className="mt-5 text-label font-semibold text-brand">
          후기를 삭제했어요.
        </p>
      )}
      <dl className="mt-5 space-y-4 rounded-card border border-border bg-surface p-3 @3xl/app:p-4 desk:hidden">
        <div>
          <dt className="text-caption text-muted">이름</dt>
          <dd className="mt-1 text-subtitle font-bold wrap-anywhere">
            {member.name ?? "등록된 이름이 없어요."}
          </dd>
        </div>
        <div>
          <dt className="text-caption text-muted">이메일</dt>
          <dd className="mt-1 text-subtitle font-bold break-all">
            {member.email}
          </dd>
        </div>
      </dl>
      {teacher ? (
        <div className="mt-5 desk:hidden">
          <Button href="/mypage/lectures" className="w-full">
            강의 관리
          </Button>
        </div>
      ) : null}
      {pointsEnabled ? (
        <div className="mt-5">
          {points?.ok ? (
            <PointSummaryCard summary={points.summary} href="/mypage/points" />
          ) : (
            <PointLoadError />
          )}
        </div>
      ) : null}
      <div className="desk:grid desk:grid-cols-2 desk:gap-6">
        <ReservationHistory
          reservations={reservations}
          reviewedReservationIds={reviewedReservationIds}
          reviewsReady={!reviews.unavailable}
        />
        <MyReviews
          reviews={reviews.rows}
          unavailable={reviews.unavailable}
          writableCount={writableCount}
        />
        <OrderHistory orders={orders} />
        <InquiryHistory inquiries={inquiries} />
        <ProfileForm name={member.name ?? ""} phone={member.phone ?? ""} />
        {admin ? (
          <div className="mt-5 desk:order-6 desk:col-span-2 desk:mt-0">
            <Button href="/admin" variant="secondary" className="w-full">
              관리자 페이지
            </Button>
          </div>
        ) : null}
        <div
          className={
            admin
              ? "mt-3 desk:order-7 desk:col-span-2 desk:mt-0 desk:hidden"
              : "mt-5 desk:order-7 desk:col-span-2 desk:mt-0 desk:hidden"
          }
        >
          <LogoutForm />
        </div>
      </div>
    </div>
  );
}
