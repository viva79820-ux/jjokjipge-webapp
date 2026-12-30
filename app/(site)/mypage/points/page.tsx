import { Suspense } from "react";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import {
  PointHistoryList,
  PointLoadError,
  PointSummaryCard,
} from "@/components/member-auth/point-history";
import { gateMemberPage } from "@/components/member-auth/mypage-skeleton";
import { Button } from "@/components/ui/button";
import { isPointChargeEnabled } from "@/lib/points/charge";
import { isPointsEnabled } from "@/lib/points/feature";
import {
  getMemberPointHistory,
  getMemberPointSummary,
} from "@/lib/points/member";
import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: `포인트 | ${siteConfig.name}`,
  robots: { index: false, follow: false },
};

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  await connection();
  if (!isPointsEnabled()) notFound();
  return (
    <div className="min-w-0 px-4 py-6 @3xl/app:px-6">
      <section className="mx-auto w-full max-w-md min-w-0">
        <h1 className="text-display font-extrabold">포인트</h1>
        <Suspense fallback={<PointPageSkeleton />}>
          <PointPage searchParams={searchParams} />
        </Suspense>
      </section>
    </div>
  );
}

function PointPageSkeleton() {
  return (
    <div role="status" className="mt-5 space-y-3" data-point-page-skeleton="">
      <p className="sr-only">포인트를 확인하고 있어요.</p>
      <div
        aria-hidden="true"
        className="h-36 rounded-card border border-border bg-surface-muted"
      />
      <div
        aria-hidden="true"
        className="h-20 rounded-card border border-border bg-surface-muted"
      />
    </div>
  );
}

async function PointPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  const member = await gateMemberPage();
  if (!member) redirect("/login");
  const page = (await searchParams).page;
  const [summary, history] = await Promise.all([
    getMemberPointSummary(member.id),
    getMemberPointHistory(member.id, page),
  ]);
  return (
    <>
      {isPointChargeEnabled() && (
        <Button href="/mypage/points/charge" className="mt-5 w-full">
          충전하기
        </Button>
      )}
      {summary.ok && history.ok ? (
        <>
          <div className="mt-5">
            <PointSummaryCard summary={summary.data} />
          </div>
          <PointHistoryList history={history.data} />
        </>
      ) : (
        <PointLoadError />
      )}
      <div className="mt-5">
        <Button href="/mypage" variant="secondary" className="w-full">
          마이페이지
        </Button>
      </div>
    </>
  );
}
