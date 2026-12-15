export function ContentListSkeleton() {
  return (
    <div
      role="status"
      data-content-list-skeleton=""
      className="space-y-3 desk:col-span-2"
    >
      <p className="sr-only">콘텐츠를 불러오고 있습니다.</p>
      <div
        aria-hidden="true"
        className="h-[18px] w-12 rounded-full bg-surface-muted"
      />
      <div
        aria-hidden="true"
        className="grid min-w-0 grid-cols-1 gap-2.5 @3xl/app:grid-cols-2"
      >
        {["1", "2", "3"].map((key) => (
          <div
            key={key}
            className="flex min-w-0 flex-col gap-3 rounded-card border border-border bg-surface p-3 min-[282px]:flex-row min-[282px]:items-start @3xl/app:p-4"
          >
            <div className="h-21 w-28 shrink-0 rounded-input bg-surface-muted" />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className="h-4 w-16 rounded-full bg-surface-muted" />
              <div className="h-5 w-4/5 rounded-full bg-surface-muted" />
              <div className="h-3 w-2/5 rounded-full bg-surface-muted" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
