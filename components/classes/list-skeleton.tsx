export function ClassPageIntro() {
  return (
    <div className="space-y-2 desk:col-start-1 desk:row-start-1 desk:self-end">
      <h1 className="text-display font-extrabold desk:text-[32px] desk:leading-10">
        클래스
      </h1>
      <p className="text-body text-muted desk:text-base desk:leading-6">
        사주·타로 수강 과정과 영상 강의입니다.
      </p>
    </div>
  );
}

export function ClassListSkeleton() {
  return (
    <div
      role="status"
      aria-label="목록을 불러오고 있습니다"
      className="space-y-3 desk:col-span-2 desk:row-start-3 desk:grid desk:grid-cols-2 desk:gap-6 desk:space-y-0!"
    >
      <p className="sr-only">목록을 불러오고 있습니다.</p>
      {[0, 1, 2].map((item) => (
        <div
          key={item}
          className="h-[210px] rounded-card border border-border bg-surface-muted desk:h-[320px]"
        />
      ))}
    </div>
  );
}
