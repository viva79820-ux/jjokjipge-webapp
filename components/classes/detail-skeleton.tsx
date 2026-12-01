const infoRows = ["instructor", "period", "schedule", "tuition"];

export function ClassDetailBodySkeleton() {
  return (
    <div
      role="status"
      aria-label="클래스를 불러오고 있습니다"
      data-class-detail-skeleton=""
      className="space-y-7"
    >
      <p className="sr-only">클래스를 불러오고 있습니다.</p>
      <div
        aria-hidden="true"
        className="aspect-[3/4] w-full bg-surface-muted"
      />
      <div aria-hidden="true" className="space-y-7 px-4 @3xl/app:px-6">
        <div className="space-y-3">
          <div className="flex gap-2">
            <div className="h-6 w-14 rounded-full bg-surface-muted" />
            <div className="h-6 w-16 rounded-full bg-surface-muted" />
          </div>
          <div className="h-8 w-4/5 rounded-full bg-surface-muted" />
        </div>
        <div>
          {infoRows.map((row) => (
            <div key={row} className="flex gap-3 border-b border-border py-2.5">
              <div className="h-5 w-16 shrink-0 rounded-full bg-surface-muted" />
              <div className="h-5 w-2/5 rounded-full bg-surface-muted" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
