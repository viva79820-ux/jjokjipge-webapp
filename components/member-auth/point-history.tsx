import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  formatPointBalance,
  type PointHistoryPage,
  type PointSummary,
} from "@/lib/points/member";
import { linkClass, noteClass } from "./styles";

export function PointSummaryCard({
  summary,
  href,
}: {
  summary: PointSummary;
  href?: string;
}) {
  return (
    <div className="rounded-card border border-border bg-surface p-3 @3xl/app:p-4">
      <p className="text-caption text-muted">포인트</p>
      <p className="mt-1 text-price font-extrabold text-pink">
        {formatPointBalance(summary.totalBalance)}
      </p>
      <dl className="mt-3 space-y-2 text-body">
        <div className="flex min-w-0 items-baseline justify-between gap-3">
          <dt className="text-caption text-muted">충전 포인트</dt>
          <dd className="font-semibold wrap-anywhere">
            {formatPointBalance(summary.paidBalance)}
          </dd>
        </div>
        <div className="flex min-w-0 items-baseline justify-between gap-3">
          <dt className="text-caption text-muted">무료 포인트</dt>
          <dd className="font-semibold wrap-anywhere">
            {formatPointBalance(summary.freeBalance)}
          </dd>
        </div>
        {summary.expiringAmount > 0 ? (
          <div className="flex min-w-0 items-baseline justify-between gap-3">
            <dt className="text-caption text-muted">30일 안에 끝나는 포인트</dt>
            <dd className="font-semibold wrap-anywhere">
              {formatPointBalance(summary.expiringAmount)}
            </dd>
          </div>
        ) : null}
      </dl>
      {href ? (
        <div className="mt-3">
          <Link href={href} className={linkClass}>
            포인트 내역
          </Link>
        </div>
      ) : null}
    </div>
  );
}

export function PointHistoryList({ history }: { history: PointHistoryPage }) {
  return (
    <section className="mt-7" aria-labelledby="point-history-title">
      <h2 id="point-history-title" className="text-title font-bold">
        이용 내역
      </h2>
      {history.items.length === 0 ? (
        <p className="mt-3 rounded-card border border-border bg-surface p-3 text-body text-muted @3xl/app:p-4">
          이용 내역이 없어요.
        </p>
      ) : (
        <ol className="mt-3 space-y-3">
          {history.items.map((item) => (
            <li
              key={item.id}
              className="min-w-0 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
            >
              <div className="flex min-w-0 items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-subtitle font-bold wrap-anywhere">
                    {item.typeLabel}
                  </p>
                  {item.refLabel ? (
                    <p className={`mt-1 ${noteClass}`}>{item.refLabel}</p>
                  ) : null}
                  {item.reason ? (
                    <p className="mt-1 text-body wrap-anywhere">
                      {item.reason}
                    </p>
                  ) : null}
                  <p className={`mt-1 ${noteClass}`}>{item.createdAtLabel}</p>
                </div>
                <p className="shrink-0 text-label font-bold wrap-anywhere">
                  {item.amountLabel}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
      {history.page > 1 || history.hasNext ? (
        <div className="mt-4 flex flex-wrap gap-3">
          {history.page > 1 ? (
            <Button
              href={
                history.page === 2
                  ? "/mypage/points"
                  : `/mypage/points?page=${history.page - 1}`
              }
              variant="secondary"
            >
              이전 쪽
            </Button>
          ) : null}
          {history.hasNext ? (
            <Button
              href={`/mypage/points?page=${history.page + 1}`}
              variant="secondary"
            >
              다음 쪽 보기
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

export function PointLoadError() {
  return (
    <p role="alert" className="mt-5 text-body text-error">
      포인트를 불러오지 못했어요.
    </p>
  );
}
