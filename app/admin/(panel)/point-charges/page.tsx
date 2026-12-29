import { Suspense } from "react";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { PointChargeList } from "@/components/admin/point-charge-list";
import {
  listPointCharges,
  pointChargeStatuses,
  pointChargesUrl,
} from "@/lib/admin/point-charges";
import Link from "next/link";

type Search = { status?: string | string[]; page?: string | string[] };
const title = "포인트 충전";
const filters = [
  ["pending", pointChargeStatuses.pending],
  ["paid", pointChargeStatuses.paid],
  ["cancelled", pointChargeStatuses.cancelled],
  ["all", "전체"],
] as const;

export default function PointChargesPage({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  return (
    <Suspense fallback={<AdminPageSkeleton title={title} filter />}>
      <PointChargesBody searchParams={searchParams} />
    </Suspense>
  );
}

async function PointChargesBody({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  const view = await listPointCharges(await searchParams);
  if (view.kind === "denied") return <AdminAccessDenied />;

  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-2">
        <h1 className="text-title font-bold desk:text-[28px] desk:leading-9 desk:font-extrabold">
          {title}
        </h1>
        <p className="text-body text-muted">
          무통장 충전 주문입니다. 은행 거래 내역에서 입금자명과 금액을 확인한 뒤
          포인트를 지급해 주세요. 시각은 한국 시간입니다.
        </p>
      </header>
      <nav aria-label="충전 주문 상태" className="flex flex-wrap gap-2">
        {filters.map(([status, label]) => {
          const selected = status === view.status;
          return (
            <Link
              key={status}
              href={pointChargesUrl(status)}
              prefetch={false}
              aria-current={selected ? "page" : undefined}
              className={`inline-flex min-h-11 cursor-pointer items-center rounded-full border px-4 text-label font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                selected
                  ? "border-brand bg-brand text-on-brand"
                  : "border-border bg-surface text-foreground"
              }`}
            >
              {label}
            </Link>
          );
        })}
      </nav>
      {view.kind === "ready" ? (
        <PointChargeList {...view} />
      ) : (
        <p
          role="alert"
          className="rounded-card border border-border bg-surface p-4 text-body text-error"
        >
          충전 주문을 불러오지 못했습니다. 새로고침해 주세요.
        </p>
      )}
    </div>
  );
}
