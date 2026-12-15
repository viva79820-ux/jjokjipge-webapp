export function HomeBannerSkeleton() {
  return (
    <div role="status" data-home-banner-skeleton="">
      <p className="sr-only">홈 배너를 불러오는 중이에요.</p>
      <div
        aria-hidden="true"
        className="min-h-[228px] rounded-card bg-surface-muted desk:h-[360px] desk:min-h-[360px]"
      />
    </div>
  );
}

export function HomeRecommendSkeleton() {
  return (
    <div
      role="status"
      data-home-recommend-skeleton=""
      className="desk:col-span-2 desk:row-start-2"
    >
      <p className="sr-only">추천 선생님을 불러오는 중이에요.</p>
      <div
        aria-hidden="true"
        className="flex gap-2.5 overflow-hidden desk:grid desk:grid-cols-4 desk:gap-6 desk:overflow-visible desk:min-[1280px]:grid-cols-5"
      >
        {["1", "2", "3", "4", "5"].map((key) => (
          <div
            key={key}
            className={`w-[148px] shrink-0 overflow-hidden rounded-card border border-border bg-surface desk:w-auto ${Number(key) > 2 ? "hidden desk:block" : ""} ${key === "5" ? "desk:max-[1279px]:hidden" : ""}`}
          >
            <div className="h-[168px] bg-surface-muted desk:aspect-[3/4] desk:h-auto" />
            <div className="space-y-2 p-2.5">
              <div className="h-5 w-4/5 rounded-full bg-surface-muted" />
              <div className="h-4 w-3/5 rounded-full bg-surface-muted" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function HomeDirectorySkeleton() {
  return (
    <div
      role="status"
      data-home-directory-skeleton=""
      className="space-y-2.5 desk:grid desk:grid-cols-2 desk:gap-4 desk:space-y-0"
    >
      <p className="sr-only">선생님 목록을 불러오는 중이에요.</p>
      {["1", "2", "3"].map((key) => (
        <div
          key={key}
          aria-hidden="true"
          className="flex items-center gap-3 rounded-card border border-border bg-surface p-3.5"
        >
          <div className="size-[72px] shrink-0 rounded-xl bg-surface-muted" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="h-5 w-2/5 rounded-full bg-surface-muted" />
            <div className="h-4 w-3/5 rounded-full bg-surface-muted" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function HomeNoticeSkeleton() {
  return (
    <div
      role="status"
      data-home-notice-skeleton=""
      className="flex min-h-14 items-center rounded-card border border-border bg-surface p-3.5 desk:w-full desk:px-6 desk:py-4"
    >
      <p className="sr-only">공지를 불러오는 중이에요.</p>
      <div
        aria-hidden="true"
        className="h-5 w-2/3 rounded-full bg-surface-muted"
      />
    </div>
  );
}
