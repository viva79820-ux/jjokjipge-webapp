import { Suspense } from "react";
import Link from "next/link";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { ReservationCards } from "@/components/admin/reservation-cards";
import { Button } from "@/components/ui/button";
import {
  ReservationDateRange,
  ResetReservationFilters,
} from "@/components/admin/reservation-date-range";
import { getReservationList } from "@/lib/admin/reservations";
import {
  hidesCancelled,
  listUrl,
  parseFilters,
  statusLabels,
  sortLabels,
  PAGE_SIZE,
  type Search,
} from "@/lib/admin/reservation-rules";

export default function AdminReservationsPage({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  return (
    <Suspense
      fallback={
        <AdminPageSkeleton
          title="예약 관리"
          heading="xl"
          description="상담 시작일 기준 · 한국 시간(Asia/Seoul)"
          filter
        />
      }
    >
      <Reservations searchParams={searchParams} />
    </Suspense>
  );
}

async function Reservations({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  const filters = parseFilters(await searchParams);
  if (!filters) return <InvalidFilters />;
  const result = await getReservationList(filters);
  if (!result) return <AdminAccessDenied />;
  if (result.invalid) return <InvalidFilters />;
  const pages = Math.max(1, Math.ceil(result.count / PAGE_SIZE));
  if (filters.page > pages) return <InvalidFilters />;
  const fieldClass =
    "min-h-11 w-full min-w-0 rounded-input border border-border bg-surface px-3 desk:w-0! desk:min-w-full desk:text-label desk:font-normal";
  const filterLabelClass =
    "min-w-0 space-y-1 text-sm desk:text-caption desk:font-bold";
  const toggleClass =
    "inline-flex min-h-11 cursor-pointer items-center font-bold text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";
  return (
    <div className="space-y-4">
      <div className="space-y-4 desk:space-y-1">
        <h1 className="text-xl font-bold desk:text-[28px] desk:leading-9 desk:font-extrabold">
          예약 관리
        </h1>
        <p className="text-sm text-muted desk:text-caption">
          상담 시작일 기준 · 한국 시간(Asia/Seoul) · {sortLabels[filters.sort]}
        </p>
      </div>
      <form
        key={listUrl(filters)}
        action="/admin/reservations"
        className="grid gap-3 @3xl/app:grid-cols-2 desk:items-end desk:rounded-card desk:border desk:border-border desk:bg-surface desk:px-5 desk:py-4 desk:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_minmax(0,1fr)_auto_auto]!"
      >
        <label className={filterLabelClass}>
          상태
          <select
            name="status"
            defaultValue={filters.status}
            className={`${fieldClass} cursor-pointer`}
          >
            <option value="">전체</option>
            {Object.entries(statusLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className={filterLabelClass}>
          상담사
          <select
            name="counselor"
            defaultValue={filters.counselor}
            className={`${fieldClass} cursor-pointer`}
          >
            <option value="">전체 상담사</option>
            {result.counselors.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <ReservationDateRange from={filters.from} to={filters.to} />
        <label className={filterLabelClass}>
          정렬
          <select
            name="sort"
            defaultValue={filters.sort}
            className={`${fieldClass} cursor-pointer`}
          >
            {Object.entries(sortLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {filters.includeCancelled ? (
          <input type="hidden" name="include_cancelled" value="1" />
        ) : null}
        <div className="flex flex-wrap gap-2 desk:contents">
          <Button type="submit">필터 적용</Button>
          <ResetReservationFilters />
        </div>
      </form>
      <div className="space-y-4 desk:flex desk:items-center desk:justify-between desk:space-y-0">
        <p className="text-sm text-muted">
          총 {result.count}건 · 페이지당 20건
        </p>
        {hidesCancelled(filters) ? (
          <p className="text-sm">
            <Link
              href={listUrl(
                { ...filters, includeCancelled: true, excludeCancelled: false },
                1,
              )}
              className={toggleClass}
            >
              취소 {result.hiddenCancelled}건 숨김 · 보기
            </Link>
          </p>
        ) : null}
        {filters.includeCancelled && filters.status === "" ? (
          <p className="text-sm">
            <Link
              href={listUrl(
                {
                  ...filters,
                  includeCancelled: false,
                  excludeCancelled: false,
                },
                1,
              )}
              className={toggleClass}
            >
              취소 건을 함께 보는 중 · 숨기기
            </Link>
          </p>
        ) : null}
      </div>
      <ReservationCards
        rows={result.data}
        returnTo={listUrl(filters)}
        deskTable
      />
      <nav
        aria-label="예약 목록 페이지"
        className="flex flex-wrap items-center justify-center gap-3"
      >
        {filters.page > 1 && (
          <Button variant="secondary" href={listUrl(filters, filters.page - 1)}>
            이전
          </Button>
        )}
        <span>
          {filters.page} / {pages}
        </span>
        {filters.page < pages && (
          <Button variant="secondary" href={listUrl(filters, filters.page + 1)}>
            다음
          </Button>
        )}
      </nav>
    </div>
  );
}
function InvalidFilters() {
  return (
    <div role="alert" className="space-y-3">
      <p className="text-error">
        필터 또는 페이지 값이 올바르지 않습니다. 날짜와 선택 항목을 확인해
        주세요.
      </p>
      <Button href="/admin/reservations" variant="secondary">
        필터 초기화
      </Button>
    </div>
  );
}
