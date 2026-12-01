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

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const row = await noticeDetail((await params).id);
  if (!row) notFound();
  return { title: `${row.title} | ${siteConfig.name}` };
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
