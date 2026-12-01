import { Button } from "@/components/ui/button";

export function NoticeBackFallback() {
  return (
    <Button href="/notices" variant="secondary">
      목록으로 돌아가기
    </Button>
  );
}

export function NoticeDetailSkeleton() {
  return (
    <div role="status" data-notice-detail-skeleton="" className="space-y-6">
      <p className="sr-only">공지를 불러오고 있습니다.</p>
      <div aria-hidden="true" className="space-y-3 border-b border-border pb-4">
        <div className="h-8 w-4/5 rounded-full bg-surface-muted" />
        <div className="h-4 w-2/5 rounded-full bg-surface-muted" />
      </div>
      <div aria-hidden="true" className="space-y-2">
        <div className="h-4 w-full rounded-full bg-surface-muted" />
        <div className="h-4 w-full rounded-full bg-surface-muted" />
        <div className="h-4 w-3/5 rounded-full bg-surface-muted" />
      </div>
    </div>
  );
}
