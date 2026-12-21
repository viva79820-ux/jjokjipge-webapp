import { connection } from "next/server";
import { redirect } from "next/navigation";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import { ReviewVisibility } from "@/components/admin/review-visibility";
import { ReviewCard, ReviewStars } from "@/components/reviews/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requireAdmin } from "@/lib/admin/auth";
import { adminReviewList } from "@/lib/reviews/data";
import {
  formatReviewDate,
  pageSize,
  parseReviewQuery,
  reviewConsentRequired,
  reviewListUrl,
  reviewTarget,
  type AdminReviewListItem,
  type ReviewQuery,
} from "@/lib/reviews/rules";

function AdminReviewVisibility({ review }: { review: AdminReviewListItem }) {
  if (!review.is_published && review.publish_consent !== true)
    return (
      <span className="text-caption text-muted">{reviewConsentRequired}</span>
    );

  return (
    <ReviewVisibility
      id={review.id}
      version={review.updated_at}
      isPublished={review.is_published}
    />
  );
}

export async function AdminReviewsPage({
  searchParams,
}: {
  searchParams: Promise<ReviewQuery>;
}) {
  await connection();
  if (!(await requireAdmin())) return <AdminAccessDenied />;
  const filters = parseReviewQuery(await searchParams, true);
  if (!filters)
    return (
      <div role="alert" className="space-y-3">
        <p className="text-error">후기 목록 조건이 올바르지 않습니다.</p>
        <Button href="/admin/reviews" variant="secondary">
          필터 초기화
        </Button>
      </div>
    );

  const result = await adminReviewList(filters.page, filters.status);
  if (!result) return <AdminAccessDenied />;
  const pages = Math.max(1, Math.ceil(result.count / pageSize));
  if (filters.page > pages)
    redirect(reviewListUrl(true, pages, filters.status));

  return (
    <div className="min-w-0 space-y-4">
      <div>
        <h1 className="text-title font-bold">후기 관리</h1>
        <p className="mt-1 text-caption text-muted">
          후기 내용은 바꾸지 않고 공개 여부만 관리합니다.
        </p>
      </div>
      <form
        action="/admin/reviews"
        data-admin-filter-bar
        className="flex min-w-0 flex-wrap items-end gap-2 desk:flex-nowrap desk:gap-3 desk:rounded-card desk:border desk:border-border desk:bg-surface desk:px-5 desk:py-4"
      >
        <label className="min-w-0 flex-1 space-y-1 text-label desk:text-caption desk:font-bold">
          공개 상태
          <select
            name="status"
            defaultValue={filters.status}
            className="min-h-11 w-full min-w-0 cursor-pointer rounded-input border border-border bg-surface px-3 desk:text-label desk:font-normal"
          >
            <option value="">전체</option>
            <option value="public">공개</option>
            <option value="private">숨김</option>
          </select>
        </label>
        <Button type="submit" className="desk:shrink-0">
          필터 적용
        </Button>
        <Button href="/admin/reviews" variant="secondary" className="desk:shrink-0">
          초기화
        </Button>
      </form>
      <p className="text-caption text-muted">총 {result.count}건</p>
      {result.data.length ? (
        <>
          <div
            data-admin-table
            className="hidden w-full min-w-0 max-[1279px]:overflow-x-auto rounded-card border border-border bg-surface desk:block"
          >
            <table className="w-full min-w-[880px] border-collapse text-left min-[1280px]:min-w-0 min-[1280px]:table-fixed">
              <thead>
                <tr className="bg-background text-caption font-bold text-muted">
                  <th scope="col" className="px-5 py-3 font-bold">
                    대상
                  </th>
                  <th scope="col" className="w-28 px-5 py-3 font-bold">
                    별점
                  </th>
                  <th scope="col" className="w-28 px-5 py-3 font-bold">
                    작성자
                  </th>
                  <th scope="col" className="px-5 py-3 font-bold">
                    내용
                  </th>
                  <th scope="col" className="w-32 px-5 py-3 font-bold">
                    작성일
                  </th>
                  <th scope="col" className="w-20 px-5 py-3 font-bold">
                    공개
                  </th>
                  <th scope="col" className="w-36 px-5 py-3 font-bold">
                    전환
                  </th>
                </tr>
              </thead>
              <tbody>
                {result.data.map((review) => {
                  const target = reviewTarget(review);
                  return (
                    <tr
                      key={review.id}
                      className="border-t border-border text-label"
                    >
                      <td className="px-5 py-3.5 align-middle">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <Badge>{target.kind}</Badge>
                          <span className="font-semibold wrap-anywhere">
                            {target.name}
                          </span>
                        </div>
                      </td>
                      <td className="px-5 py-3.5 align-middle">
                        <ReviewStars rating={review.rating} />
                      </td>
                      <td className="px-5 py-3.5 align-middle wrap-anywhere">
                        {review.author_name}
                      </td>
                      <td className="px-5 py-3.5 align-middle whitespace-pre-wrap wrap-anywhere">
                        {review.body}
                      </td>
                      <td className="px-5 py-3.5 align-middle">
                        <time dateTime={review.created_at}>
                          {formatReviewDate(review.created_at)}
                        </time>
                      </td>
                      <td className="px-5 py-3.5 align-middle">
                        <Badge tone={review.is_published ? "brand" : "soft"}>
                          {review.is_published ? "공개" : "숨김"}
                        </Badge>
                      </td>
                      <td className="relative z-10 px-5 py-3.5 align-middle">
                        <AdminReviewVisibility review={review} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="space-y-3 desk:hidden">
            {result.data.map((review) => (
              <ReviewCard
                key={review.id}
                review={review}
                admin
                controls={<AdminReviewVisibility review={review} />}
              />
            ))}
          </div>
        </>
      ) : (
        <p
          role="status"
          className="rounded-card border border-border bg-surface p-6 text-center text-body text-muted"
        >
          조건에 맞는 후기가 없습니다.
        </p>
      )}
      {pages > 1 ? (
        <nav
          aria-label="관리자 후기 목록 페이지"
          className="flex flex-wrap items-center justify-center gap-3"
        >
          {filters.page > 1 ? (
            <Button
              href={reviewListUrl(true, filters.page - 1, filters.status)}
              variant="secondary"
            >
              이전
            </Button>
          ) : null}
          <span className="text-label">
            {filters.page} / {pages}
          </span>
          {filters.page < pages ? (
            <Button
              href={reviewListUrl(true, filters.page + 1, filters.status)}
              variant="secondary"
            >
              다음
            </Button>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
