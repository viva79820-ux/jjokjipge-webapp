import Link from "next/link";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin/auth";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatTime } from "@/lib/admin/reservation-rules";
import { noticeList, noticeDetail } from "@/lib/notices/data";
import {
  filters,
  listUrl,
  returnUrl,
  publicImageUrl,
  type Query,
} from "@/lib/notices/rules";
import { NoticeImage } from "./image";
import { NoticeRefresh } from "./refresh";
export async function NoticeListPage({
  searchParams,
  admin = false,
}: {
  searchParams: Promise<Query>;
  admin?: boolean;
}) {
  await connection();
  if (admin && !(await requireAdmin())) return <AdminAccessDenied />;
  const f = filters(await searchParams, admin);
  if (!f)
    return (
      <div role="alert">
        목록 조건이 올바르지 않습니다.{" "}
        <Button href={listUrl(admin)}>조건 초기화</Button>
      </div>
    );
  const result = await noticeList(f.page, f.status, admin);
  if (!result) return <AdminAccessDenied />;
  const pages = Math.max(1, Math.ceil(result.count / 20));
  if (f.page > pages) redirect(listUrl(admin, pages, f.status, f.saved));
  const back = listUrl(admin, f.page, f.status);
  return (
    <div className="space-y-4 wrap-anywhere">
      <h1
        className={
          admin
            ? "text-xl font-bold"
            : "text-xl font-bold desk:text-[32px] desk:leading-10 desk:font-extrabold"
        }
      >
        공지사항
      </h1>
      {admin && <NoticeRefresh />}
      {f.saved && (
        <p role="status" className="text-brand">
          공지를 저장했습니다.
        </p>
      )}
      {admin && (
        <>
          <Button
            href={`/admin/notices/new?returnTo=${encodeURIComponent(back)}`}
          >
            공지 등록
          </Button>
          <form
            action="/admin/notices"
            data-admin-filter-bar
            className="flex flex-wrap gap-2 desk:flex-nowrap desk:items-end desk:gap-3 desk:rounded-card desk:border desk:border-border desk:bg-surface desk:px-5 desk:py-4"
          >
            <label className="desk:flex desk:min-w-0 desk:flex-1 desk:flex-col desk:gap-1 desk:text-caption desk:font-bold">
              공개 상태
              <select
                name="status"
                defaultValue={f.status}
                className="ml-2 min-h-11 rounded-input border border-border bg-surface p-2 desk:mt-0 desk:ml-0 desk:block desk:w-full desk:cursor-pointer desk:text-label desk:font-normal"
              >
                <option value="">전체</option>
                <option value="public">공개</option>
                <option value="private">비공개</option>
              </select>
            </label>
            <Button type="submit" className="desk:shrink-0">
              필터 적용
            </Button>
            <Button href="/admin/notices" variant="secondary" className="desk:shrink-0">
              초기화
            </Button>
          </form>
        </>
      )}
      <p className="text-sm text-muted">총 {result.count}건</p>
      {!result.data.length && <p role="status">등록된 공지사항이 없습니다.</p>}
      {admin && result.data.length > 0 && (
        <div
          data-admin-table
          className="hidden w-full min-w-0 max-[1279px]:overflow-x-auto rounded-card border border-border bg-surface desk:block"
        >
          <table className="w-full min-w-[880px] border-collapse text-left min-[1280px]:min-w-0 min-[1280px]:table-fixed">
            <thead>
              <tr className="bg-background text-caption font-bold text-muted">
                <th scope="col" className="px-5 py-3 font-bold">
                  제목
                </th>
                <th scope="col" className="w-20 px-5 py-3 font-bold">
                  고정
                </th>
                <th scope="col" className="w-24 px-5 py-3 font-bold">
                  팝업
                </th>
                <th scope="col" className="w-24 px-5 py-3 font-bold">
                  공개
                </th>
                <th scope="col" className="w-40 px-5 py-3 font-bold">
                  공개 시각
                </th>
              </tr>
            </thead>
            <tbody>
              {result.data.map((n) => {
                const href = `/admin/notices/${n.id}?returnTo=${encodeURIComponent(back)}`;
                return (
                  <tr
                    key={n.id}
                    className="relative border-t border-border text-label"
                  >
                    <td className="px-5 py-3.5 align-middle font-semibold wrap-anywhere">
                      <Link
                        href={href}
                        aria-label={`${n.title} 편집`}
                        className="absolute inset-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand"
                      />
                      {n.title}
                    </td>
                    <td className="px-5 py-3.5 align-middle">
                      {n.is_pinned ? "고정" : ""}
                    </td>
                    <td className="px-5 py-3.5 align-middle">
                      {n.is_popup ? "팝업 대상" : ""}
                    </td>
                    <td className="px-5 py-3.5 align-middle">
                      {n.is_published ? "공개" : "비공개"}
                    </td>
                    <td className="px-5 py-3.5 align-middle">
                      {n.published_at ? formatTime(n.published_at) : "공개 전"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {result.data.map((n) => (
        <article
          key={n.id}
          className={
            admin
              ? "space-y-2 rounded-card border border-border bg-surface p-4 desk:hidden"
              : "space-y-2 rounded-card border border-border bg-surface p-4"
          }
        >
          <Link
            className="flex min-h-11 items-center font-bold text-brand"
            href={`${admin ? "/admin" : ""}/notices/${n.id}?returnTo=${encodeURIComponent(back)}`}
          >
            {n.title}
          </Link>
          {n.is_pinned && <Badge>고정</Badge>}
          {admin && n.is_popup && <Badge>팝업 대상</Badge>}
          {admin && <Badge>{n.is_published ? "공개" : "비공개"}</Badge>}
          <p className="text-sm text-muted">
            {n.published_at ? formatTime(n.published_at) : "공개 전"}
          </p>
        </article>
      ))}
      <nav
        aria-label="공지 페이지"
        className="flex flex-wrap items-center justify-center gap-3"
      >
        {f.page > 1 && (
          <Button href={listUrl(admin, f.page - 1, f.status)}>이전</Button>
        )}
        <span>
          {f.page} / {pages}
        </span>
        {f.page < pages && (
          <Button href={listUrl(admin, f.page + 1, f.status)}>다음</Button>
        )}
      </nav>
    </div>
  );
}
export async function NoticeBackLink({
  searchParams,
}: {
  searchParams: Promise<Query>;
}) {
  const back = returnUrl((await searchParams).returnTo, false);
  return (
    <Button href={back} variant="secondary">
      목록으로 돌아가기
    </Button>
  );
}

export async function NoticeDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Query>;
}) {
  const row = await noticeDetail((await params).id, false);
  if (!row) notFound();
  const src = publicImageUrl(row.image_path);
  return (
    <>
      <header className="space-y-3 border-b border-border pb-4 @3xl/app:pb-6">
        <h1 className="text-2xl leading-tight font-extrabold desk:text-[32px] desk:leading-10">
          {row.title}
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          {row.is_pinned && <Badge>고정</Badge>}
          <p className="text-sm text-muted">
            {row.published_at && formatTime(row.published_at)}
          </p>
        </div>
      </header>
      <p className="whitespace-pre-wrap text-body leading-7">{row.body}</p>
      {src && (
        <div className="border-t border-border pt-6 @3xl/app:pt-8">
          <NoticeImage
            key={src}
            src={src}
            alt={row.image_alt || "공지 이미지"}
          />
        </div>
      )}
    </>
  );
}
