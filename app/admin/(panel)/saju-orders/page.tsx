import { Suspense } from "react";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { SajuOrderCards } from "@/components/admin/saju-order-cards";
import { Button } from "@/components/ui/button";
import { getSajuOrderList } from "@/lib/admin/saju-orders";
import {
  SAJU_ORDER_PAGE_SIZE,
  parseSajuOrderFilters,
  sajuOrderListUrl,
  sajuPaymentStatusLabels,
  type SajuOrderSearch,
} from "@/lib/admin/saju-order-rules";

export default function AdminSajuOrdersPage({
  searchParams,
}: {
  searchParams: Promise<SajuOrderSearch>;
}) {
  return (
    <Suspense
      fallback={
        <AdminPageSkeleton
          title="AI 사주 주문"
          description="주문 최신순 50건 · 모든 날짜와 시각은 한국 시간 기준입니다."
          filter
        />
      }
    >
      <SajuOrders searchParams={searchParams} />
    </Suspense>
  );
}

async function SajuOrders({
  searchParams,
}: {
  searchParams: Promise<SajuOrderSearch>;
}) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  const filters = parseSajuOrderFilters(await searchParams);
  if (!filters) return <InvalidFilters />;
  const result = await getSajuOrderList(filters);
  if (!result) return <AdminAccessDenied />;
  const pages = Math.max(1, Math.ceil(result.count / SAJU_ORDER_PAGE_SIZE));
  if (filters.page > pages) return <InvalidFilters />;
  const listUrl = sajuOrderListUrl(filters);
  return (
    <div className="space-y-4">
      <div className="space-y-4 desk:space-y-1">
        <h1 className="text-title font-bold desk:text-[28px] desk:leading-9 desk:font-extrabold">
          AI 사주 주문
        </h1>
        <p className="text-sm text-muted desk:text-caption">
          주문 최신순 50건 · 모든 날짜와 시각은 한국 시간 기준입니다.
        </p>
      </div>
      <form
        key={listUrl}
        action="/admin/saju-orders"
        className="flex flex-col gap-3 @3xl/app:flex-row @3xl/app:items-end desk:grid! desk:items-end desk:rounded-card desk:border desk:border-border desk:bg-surface desk:px-5 desk:py-4 desk:grid-cols-[minmax(0,200px)_minmax(0,1fr)_auto_auto]!"
      >
        <label className="min-w-0 flex-1 space-y-1 text-sm desk:text-caption desk:font-bold">
          결제 상태
          <select
            name="status"
            defaultValue={filters.status}
            className="min-h-11 w-full min-w-0 cursor-pointer rounded-input border border-border bg-surface px-3 desk:w-0! desk:min-w-full desk:text-label desk:font-normal"
          >
            <option value="">전체</option>
            {Object.entries(sajuPaymentStatusLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0 flex-1 space-y-1 text-sm desk:text-caption desk:font-bold">
          주문번호·연락처
          <input
            name="q"
            defaultValue={filters.q}
            maxLength={30}
            autoComplete="off"
            placeholder="A-20261203-0001 또는 010-0000-0000"
            className="min-h-11 w-full min-w-0 rounded-input border border-border bg-surface px-3 desk:w-0! desk:min-w-full desk:text-label desk:font-normal"
          />
        </label>
        <div className="flex flex-wrap gap-2 desk:contents">
          <Button type="submit">필터 적용</Button>
          <Button href="/admin/saju-orders" variant="secondary">
            필터 초기화
          </Button>
        </div>
      </form>
      <p className="text-sm text-muted">
        총 {result.count}건 · 페이지당 {SAJU_ORDER_PAGE_SIZE}건
      </p>
      <SajuOrderCards rows={result.data} returnTo={listUrl} now={result.now} />
      <nav
        aria-label="AI 사주 주문 목록 페이지"
        className="flex flex-wrap items-center justify-center gap-3"
      >
        {filters.page > 1 && (
          <Button
            variant="secondary"
            href={sajuOrderListUrl(filters, filters.page - 1)}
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
            href={sajuOrderListUrl(filters, filters.page + 1)}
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
        필터 또는 페이지 값이 올바르지 않습니다. 결제 상태, 주문번호, 연락처,
        페이지를 확인해 주세요.
      </p>
      <Button href="/admin/saju-orders" variant="secondary">
        필터 초기화
      </Button>
    </div>
  );
}
