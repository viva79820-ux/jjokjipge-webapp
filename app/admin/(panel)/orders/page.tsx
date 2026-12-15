import { Suspense } from "react";
import Link from "next/link";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { OrderCards } from "@/components/admin/order-cards";
import { Button } from "@/components/ui/button";
import {
  hidesCancelled,
  ORDER_PAGE_SIZE,
  orderListUrl,
  orderStatusLabels,
  parseOrderFilters,
  type OrderSearch,
} from "@/lib/admin/order-rules";
import { getOrderList } from "@/lib/admin/orders";

export default function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<OrderSearch>;
}) {
  return (
    <Suspense
      fallback={
        <AdminPageSkeleton
          title="주문 관리"
          description="주문 접수 최신순 · 모든 날짜와 시각은 한국 시간 기준입니다."
          filter
        />
      }
    >
      <Orders searchParams={searchParams} />
    </Suspense>
  );
}

async function Orders({
  searchParams,
}: {
  searchParams: Promise<OrderSearch>;
}) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  const filters = parseOrderFilters(await searchParams);
  if (!filters) return <InvalidFilters />;
  const result = await getOrderList(filters);
  if (!result) return <AdminAccessDenied />;
  const pages = Math.max(1, Math.ceil(result.count / ORDER_PAGE_SIZE));
  if (filters.page > pages) return <InvalidFilters />;
  const toggleClass =
    "inline-flex min-h-11 cursor-pointer items-center font-bold text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";
  return (
    <div className="space-y-4">
      <div className="space-y-4 desk:space-y-1">
        <h1 className="text-title font-bold desk:text-[28px] desk:leading-9 desk:font-extrabold">
          주문 관리
        </h1>
        <p className="text-sm text-muted desk:text-caption">
          주문 접수 최신순 · 모든 날짜와 시각은 한국 시간 기준입니다.
        </p>
      </div>
      <form
        key={orderListUrl(filters)}
        action="/admin/orders"
        className="flex flex-col gap-3 @3xl/app:flex-row @3xl/app:items-end desk:grid! desk:items-end desk:rounded-card desk:border desk:border-border desk:bg-surface desk:px-5 desk:py-4 desk:grid-cols-[minmax(0,16rem)_max-content_max-content]!"
      >
        <label className="min-w-0 flex-1 space-y-1 text-sm desk:text-caption desk:font-bold">
          상태
          <select
            name="status"
            defaultValue={filters.status}
            className="min-h-11 w-full min-w-0 cursor-pointer rounded-input border border-border bg-surface px-3 desk:w-0! desk:min-w-full desk:text-label desk:font-normal"
          >
            <option value="">전체</option>
            {Object.entries(orderStatusLabels).map(([value, label]) => (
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
          <Button href="/admin/orders" variant="secondary">
            필터 초기화
          </Button>
        </div>
      </form>
      <div className="space-y-4 desk:flex desk:items-center desk:justify-between desk:space-y-0">
        <p className="text-sm text-muted">
          총 {result.count}건 · 페이지당 {ORDER_PAGE_SIZE}건
        </p>
        {hidesCancelled(filters) ? (
          <p className="text-sm">
            <Link
              href={orderListUrl({ ...filters, includeCancelled: true }, 1)}
              className={toggleClass}
            >
              취소 {result.hiddenCancelled}건 숨김 · 보기
            </Link>
          </p>
        ) : null}
        {filters.includeCancelled && filters.status === "" ? (
          <p className="text-sm">
            <Link
              href={orderListUrl({ ...filters, includeCancelled: false }, 1)}
              className={toggleClass}
            >
              취소 건을 함께 보는 중 · 숨기기
            </Link>
          </p>
        ) : null}
      </div>
      <OrderCards rows={result.data} returnTo={orderListUrl(filters)} />
      <nav
        aria-label="주문 목록 페이지"
        className="flex flex-wrap items-center justify-center gap-3"
      >
        {filters.page > 1 && (
          <Button
            variant="secondary"
            href={orderListUrl(filters, filters.page - 1)}
          >
            이전
          </Button>
        )}
        <span>
          {filters.page} / {pages}
        </span>
        {filters.page < pages && (
          <Button
            variant="secondary"
            href={orderListUrl(filters, filters.page + 1)}
          >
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
        필터 또는 페이지 값이 올바르지 않습니다. 선택 항목을 확인해 주세요.
      </p>
      <Button href="/admin/orders" variant="secondary">
        필터 초기화
      </Button>
    </div>
  );
}
