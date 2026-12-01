const lessonRows = ["first", "second", "third"];

export function LecturePlayerSkeleton() {
  return (
    <div aria-hidden="true" className="space-y-3">
      <div className="aspect-video w-full rounded-card border border-border bg-surface-muted" />
      <div className="space-y-2">
        {lessonRows.map((row) => (
          <div
            key={row}
            className="h-11 rounded-card border border-border bg-surface-muted"
          />
        ))}
      </div>
    </div>
  );
}

export function LectureDetailSkeleton() {
  return (
    <div
      role="status"
      aria-label="강의를 불러오고 있습니다"
      data-lecture-detail-skeleton=""
      className="space-y-7"
    >
      <p className="sr-only">강의를 불러오고 있습니다.</p>
      <div
        aria-hidden="true"
        className="h-8 w-4/5 rounded-full bg-surface-muted"
      />
      <LecturePlayerSkeleton />
    </div>
  );
}
