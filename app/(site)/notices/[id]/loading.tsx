import {
  NoticeBackFallback,
  NoticeDetailSkeleton,
} from "@/components/notices/detail-skeleton";

export default function Loading() {
  return (
    <article className="space-y-6 wrap-anywhere @3xl/app:space-y-8">
      <NoticeBackFallback />
      <NoticeDetailSkeleton />
    </article>
  );
}
