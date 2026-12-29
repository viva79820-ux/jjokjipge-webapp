import { Suspense } from "react";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { Button } from "@/components/ui/button";
import {
  adminPointMemberUrl,
  adminPointsPath,
  getAdminPointDetails,
  pointHistoryPageSize,
} from "@/lib/admin/points";
import { formatTime } from "@/lib/admin/reservation-rules";
import { PointAdjustmentForm } from "./adjustment-form";
import { PointMemberSearch } from "./member-search";

type Search = { member?: string | string[]; page?: string | string[] };
type PointDetails = Extract<
  Awaited<ReturnType<typeof getAdminPointDetails>>,
  { status: "found" }
>;

const transactionLabels = {
  grant: "지급",
  spend: "사용",
  restore: "돌려줌",
  revoke: "회수",
  expire: "기간 만료",
  refund: "충전 환불",
  refund_cancel: "환불 취소",
} as const;

const readMessages = {
  invalid: "회원 주소나 페이지 번호가 올바르지 않습니다.",
  not_found: "일치하는 회원을 찾지 못했습니다.",
  error: "포인트 정보를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.",
} as const;

export default function AdminPointsPage({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  return (
    <Suspense fallback={<AdminPageSkeleton title="포인트" />}>
      <PointsPage searchParams={searchParams} />
    </Suspense>
  );
}

async function PointsPage({ searchParams }: { searchParams: Promise<Search> }) {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  const { member, page } = await searchParams;
  const details =
    member === undefined ? undefined : await getAdminPointDetails(member, page);
  if (details === null) return <AdminAccessDenied />;

  return (
    <div className="min-w-0 space-y-4">
      <h1 className="text-title font-bold desk:text-[28px] desk:leading-9 desk:font-extrabold">
        포인트
      </h1>
      {details === undefined ? (
        <PointMemberSearch />
      ) : (
        <>
          <Button href={adminPointsPath} variant="secondary">
            다른 회원 찾기
          </Button>
          {details.status === "found" ? (
            <MemberPoints details={details} />
          ) : (
            <p role="alert" className="text-label text-error">
              {readMessages[details.status]}
            </p>
          )}
        </>
      )}
    </div>
  );
}

function MemberPoints({ details }: { details: PointDetails }) {
  const { member, summary } = details;
  return (
    <div className="grid min-w-0 items-start gap-4 desk:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <section className="min-w-0 space-y-3 rounded-card border border-border bg-surface p-4">
        <h2 className="text-subtitle font-bold wrap-anywhere">
          {member.name || "회원 포인트"}
        </h2>
        <p className="text-body wrap-anywhere text-muted">{member.email}</p>
        <dl className="grid gap-3 @3xl/app:grid-cols-3 desk:grid-cols-3">
          <Balance label="충전 포인트" amount={summary.paid_balance} />
          <Balance label="무료 포인트" amount={summary.free_balance} />
          <Balance label="30일 안에 만료" amount={summary.expiring_amount} />
        </dl>
        {summary.next_expires_at && (
          <p className="text-caption text-muted">
            가장 가까운 만료: {formatTime(summary.next_expires_at)} (한국 시간)
          </p>
        )}
      </section>
      <PointAdjustmentForm key={member.id} member={member} />
      <PointHistory details={details} />
    </div>
  );
}

function Balance({ label, amount }: { label: string; amount: number }) {
  return (
    <div className="min-w-0 rounded-input bg-background p-3">
      <dt className="text-caption text-muted">{label}</dt>
      <dd className="mt-1 text-subtitle font-bold wrap-anywhere">
        {amount.toLocaleString("ko-KR")} 포인트
      </dd>
    </div>
  );
}

function PointHistory({ details }: { details: PointDetails }) {
  const { history, member, page, hasNext } = details;
  return (
    <section className="min-w-0 space-y-3 desk:col-span-2">
      <h2 className="text-subtitle font-bold">최근 내역</h2>
      <p className="text-caption text-muted">
        한 페이지에 {pointHistoryPageSize}건 · 한국 시간
      </p>
      {history.length ? (
        <ul className="divide-y divide-border rounded-card border border-border bg-surface">
          {history.map((row) => {
            const sign =
              row.type === "grant" ||
              row.type === "restore" ||
              row.type === "refund_cancel"
                ? "+"
                : "−";
            return (
              <li
                key={row.id}
                className="grid min-w-0 gap-1 p-3 text-body desk:grid-cols-[8rem_12rem_minmax(0,1fr)]"
              >
                <div>
                  <p className="font-bold">{transactionLabels[row.type]}</p>
                  <time
                    dateTime={row.created_at}
                    className="text-caption text-muted"
                  >
                    {formatTime(row.created_at)}
                  </time>
                </div>
                <div className="text-label">
                  {row.paid_amount > 0 && (
                    <p>
                      충전 {sign}
                      {row.paid_amount.toLocaleString("ko-KR")} 포인트
                    </p>
                  )}
                  {row.free_amount > 0 && (
                    <p>
                      무료 {sign}
                      {row.free_amount.toLocaleString("ko-KR")} 포인트
                    </p>
                  )}
                </div>
                {row.reason && (
                  <p className="wrap-anywhere whitespace-pre-wrap text-muted">
                    {row.reason}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-card border border-border bg-surface p-4 text-muted">
          {page === 1
            ? "포인트 내역이 없습니다."
            : "이 페이지에 내역이 없습니다."}
        </p>
      )}
      {(page > 1 || hasNext) && (
        <nav
          aria-label="포인트 내역 페이지"
          className="flex flex-wrap items-center gap-3"
        >
          {page > 1 && (
            <Button
              href={adminPointMemberUrl(member.id, page - 1)}
              variant="secondary"
            >
              이전
            </Button>
          )}
          <span className="text-label">{page}쪽</span>
          {hasNext && (
            <Button
              href={adminPointMemberUrl(member.id, page + 1)}
              variant="secondary"
            >
              다음
            </Button>
          )}
        </nav>
      )}
    </section>
  );
}
