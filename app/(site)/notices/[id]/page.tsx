import { Suspense } from "react";
import { notFound } from "next/navigation";
import { NoticeBackLink, NoticeDetailPage } from "@/components/notices/pages";
import {
  NoticeBackFallback,
  NoticeDetailSkeleton,
} from "@/components/notices/detail-skeleton";
import { noticeDetail } from "@/lib/notices/data";
import { siteConfig } from "@/lib/site-config";
import type { Query } from "@/lib/notices/rules";
import type { Metadata } from "next";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const row = await noticeDetail((await params).id);
  if (!row) notFound();
  const shortTitle =
    row.title.length > 36 ? `${row.title.slice(0, 35)}…` : row.title;
  return {
    title: `${row.title} | ${siteConfig.name}`,
    description: `‘${shortTitle}’ 공지입니다. 쪽집게천사 운세통에서 게시한 안내의 게시일과 자세한 본문을 확인하고, 다른 소식은 공지사항 목록에서 이어서 살펴볼 수 있습니다.`,
    alternates: { canonical: `/notices/${row.id}` },
  };
}

export default function Page(props: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Query>;
}) {
  return (
    <article className="space-y-6 wrap-anywhere @3xl/app:space-y-8">
      <Suspense fallback={<NoticeBackFallback />}>
        <NoticeBackLink searchParams={props.searchParams} />
      </Suspense>
      <Suspense fallback={<NoticeDetailSkeleton />}>
        <NoticeDetailPage
          params={props.params}
          searchParams={props.searchParams}
        />
      </Suspense>
    </article>
  );
}
