import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { requireAdmin } from "@/lib/admin/auth";
import { AdminAccessDenied } from "./access-denied";
import { getFaqList, getInquiryList } from "@/lib/admin/support-data";
import {
  categoryLabels,
  faqCategories,
  inquiryAnswerMailFailedMessage,
  inquiryAnswerSavedMessage,
  inquiryStatuses,
  visibilityLabels,
  parseSupportFilters,
  supportUrl,
  supportListQuery,
  type Kind,
  type Search,
} from "@/lib/admin/support-rules";
import { formatTime } from "@/lib/admin/reservation-rules";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { SupportFiltersReset } from "./support-reset";

export async function SupportList({
  kind,
  searchParams,
}: {
  kind: Kind;
  searchParams: Promise<Search>;
}) {
  await connection();
  if (!(await requireAdmin())) return <AdminAccessDenied />;
  const query = supportListQuery(await searchParams);
  const filters = query.valid ? parseSupportFilters(kind, query.filters) : null;
  const base = `/admin/support/${kind}`;
  if (!filters)
    return (
      <div role="alert">
        <p>필터 또는 페이지 값이 올바르지 않습니다.</p>
        <Button href={base}>필터 초기화</Button>
      </div>
    );
  const result =
    kind === "faqs" ? await getFaqList(filters) : await getInquiryList(filters);
  if (!result) return <AdminAccessDenied />;
  const pages = Math.max(1, Math.ceil(result.count / 20));
  if (filters.page > pages) {
    const validPage = supportUrl(kind, filters, pages);
    const notice = query.mailFailed
      ? "mail_failed"
      : query.saved
        ? "saved"
        : "";
    redirect(
      notice
        ? `${validPage}${validPage.includes("?") ? "&" : "?"}notice=${notice}`
        : validPage,
    );
  }
  const returnTo = supportUrl(kind, filters);
  const categories = kind === "faqs" ? faqCategories : categoryLabels;
  const statuses = kind === "faqs" ? visibilityLabels : inquiryStatuses;
  return (
    <div className="min-w-0 space-y-4">
      <h1
        className={
          kind === "faqs"
            ? "text-xl font-bold"
            : "text-xl font-bold desk:text-[28px] desk:leading-9 desk:font-extrabold"
        }
      >
        {kind === "faqs" ? "FAQ 관리" : "문의 관리"}
      </h1>
      {(query.saved || query.mailFailed) && (
        <p role="status" tabIndex={-1} className="text-brand wrap-anywhere">
          {kind === "faqs"
            ? "FAQ를 저장했습니다."
            : query.mailFailed
              ? inquiryAnswerMailFailedMessage
              : inquiryAnswerSavedMessage}
        </p>
      )}
      {kind === "faqs" && (
        <Button href={`${base}/new?returnTo=${encodeURIComponent(returnTo)}`}>
          FAQ 등록
        </Button>
      )}
      <form
        key={returnTo}
        action={base}
        className="grid min-w-0 gap-3 @3xl/app:grid-cols-2 desk:items-end desk:rounded-card desk:border desk:border-border desk:bg-surface desk:px-5 desk:py-4 desk:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_max-content]!"
      >
        <label className="min-w-0 desk:text-caption desk:font-bold">
          분류
          <select
            name="category"
            defaultValue={filters.category}
            className="mt-1 min-h-11 w-full min-w-0 cursor-pointer rounded-input border border-border bg-surface px-3 desk:text-label desk:font-normal"
          >
            <option value="">전체</option>
            {Object.entries(categories).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0 desk:text-caption desk:font-bold">
          {kind === "faqs" ? "공개 상태" : "상태"}
          <select
            name="status"
            defaultValue={filters.status}
            className="mt-1 min-h-11 w-full min-w-0 cursor-pointer rounded-input border border-border bg-surface px-3 desk:text-label desk:font-normal"
          >
            <option value="">전체</option>
            {Object.entries(statuses).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <div className="flex gap-2">
          <Button type="submit">필터 적용</Button>
          <SupportFiltersReset href={base} />
        </div>
      </form>
      <p className="text-sm text-muted">총 {result.count}건 · 페이지당 20건</p>
      {!result.data.length && <p role="status">등록된 항목이 없습니다.</p>}
      <div className="space-y-3 desk:hidden">
        {result.data.map((row) => (
          <article
            key={row.id}
            className="space-y-2 rounded-card border border-border bg-surface p-3 wrap-anywhere @3xl/app:p-4"
          >
            {"question" in row ? (
              <>
                <p className="font-bold">{row.question}</p>
                <Badge>{row.is_active ? "공개" : "비공개"}</Badge>
                <p>표시 순서: {row.sort_order}</p>
              </>
            ) : (
              <>
                <p className="font-bold">
                  {row.inquiry_no} · {row.customer_name}
                </p>
                <Badge>{inquiryStatuses[row.status]}</Badge>
                <p>{formatTime(row.created_at)}</p>
              </>
            )}
            <p>{categories[row.category as keyof typeof categories]}</p>
            <Button
              variant="secondary"
              href={`${base}/${row.id}?returnTo=${encodeURIComponent(returnTo)}`}
            >
              {kind === "faqs" ? "편집" : "상세 보기"}
            </Button>
          </article>
        ))}
      </div>
      {result.data.length > 0 && (
        <div
          data-admin-desk-list
          className="hidden w-full min-w-0 desk:block desk:overflow-x-auto desk:rounded-card desk:border desk:border-border desk:bg-surface desk:contain-layout"
        >
          <table className="w-full table-fixed border-collapse text-left text-caption desk:max-[1279px]:min-w-[1120px]">
            <caption className="sr-only">
              {kind === "faqs" ? "FAQ 목록" : "문의 목록"}
            </caption>
            <thead>
              <tr className="bg-background font-bold text-muted">
                {(kind === "faqs"
                  ? ["질문", "공개 상태", "표시 순서", "분류", ""]
                  : ["문의번호", "이름", "상태", "접수 시각", "분류", ""]
                ).map((label) => (
                  <th key={label || "detail"} scope="col" className="px-4 py-3">
                    {label || (
                      <span className="sr-only">
                        {kind === "faqs" ? "편집" : "상세"}
                      </span>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.data.map((row) => {
                const href = `${base}/${row.id}?returnTo=${encodeURIComponent(returnTo)}`;
                return (
                  <tr key={row.id}>
                    {"question" in row ? (
                      <>
                        <td className="border-t border-border px-4 py-3.5 align-middle font-semibold break-words">
                          {row.question}
                        </td>
                        <td className="border-t border-border px-4 py-3.5 align-middle">
                          <Badge>{row.is_active ? "공개" : "비공개"}</Badge>
                        </td>
                        <td className="border-t border-border px-4 py-3.5 align-middle">
                          {row.sort_order}
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="border-t border-border px-4 py-3.5 align-middle font-semibold break-all">
                          {row.inquiry_no}
                        </td>
                        <td className="border-t border-border px-4 py-3.5 align-middle break-words">
                          {row.customer_name}
                        </td>
                        <td className="border-t border-border px-4 py-3.5 align-middle">
                          <Badge>{inquiryStatuses[row.status]}</Badge>
                        </td>
                        <td className="border-t border-border px-4 py-3.5 align-middle">
                          {formatTime(row.created_at)}
                        </td>
                      </>
                    )}
                    <td className="border-t border-border px-4 py-3.5 align-middle break-words">
                      {categories[row.category as keyof typeof categories]}
                    </td>
                    <td className="border-t border-border px-4 py-3.5 align-middle">
                      <Link
                        href={href}
                        className="inline-flex min-h-11 w-full cursor-pointer items-center justify-end text-right font-bold text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                      >
                        {kind === "faqs" ? "편집" : "상세 보기"}
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <nav
        aria-label="목록 페이지"
        className="flex items-center justify-center gap-3"
      >
        {filters.page > 1 && (
          <Button href={supportUrl(kind, filters, filters.page - 1)}>
            이전
          </Button>
        )}
        <span>
          {filters.page} / {pages}
        </span>
        {filters.page < pages && (
          <Button href={supportUrl(kind, filters, filters.page + 1)}>
            다음
          </Button>
        )}
      </nav>
    </div>
  );
}
