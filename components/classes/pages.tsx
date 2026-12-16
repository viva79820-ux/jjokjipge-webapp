import Link from "next/link";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin/auth";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ClassAdminFilter } from "@/components/classes/admin-filter";
import { ClassDetailBody } from "@/components/classes/detail-body";
import { ClassInquiryBar } from "@/components/classes/inquiry-bar";
import { ClassPoster } from "@/components/classes/poster";
import { PublicClassCard } from "@/components/classes/public-card";
import {
  adminClassList,
  publicClassDetail,
  publicClassList,
} from "@/lib/classes/data";
import {
  classEditUrl,
  classFilters,
  classListUrl,
  classNewUrl,
  fieldLabel,
  lectureWindow,
  pageSize,
  posterPath,
  summarize,
  type ClassQuery,
} from "@/lib/classes/rules";
import { deliveryLabel } from "@/lib/classes/content";
import {
  listPublicLectures,
  type PublicLectureSummary,
} from "@/lib/lectures/public";
import { fieldLabel as lectureFieldLabel } from "@/lib/lectures/rules";

export async function PublicClassCatalog({
  searchParams,
}: {
  searchParams: Promise<ClassQuery>;
}) {
  const filters = classFilters(await searchParams, false);
  if (!filters)
    return (
      <div role="alert" className="space-y-3 desk:col-span-2 desk:row-start-3">
        <p>목록 조건이 올바르지 않습니다.</p>
        <Button href={classListUrl(false)} variant="secondary">
          조건 초기화
        </Button>
      </div>
    );
  if (filters.type === "video") {
    return <VideoLectureList field={filters.field} page={filters.page} />;
  }
  return <CourseList field={filters.field} page={filters.page} />;
}

async function CourseList({ field, page }: { field: string; page: number }) {
  const result = await publicClassList(page, field);
  const pages = Math.max(1, Math.ceil(result.count / pageSize));
  if (page > pages) redirect(classListUrl(false, pages, "", "", field, ""));
  const firstPoster = result.data.findIndex((row) =>
    posterPath(row.poster_path),
  );
  return (
    <div className="space-y-7 desk:contents desk:space-y-0!">
      <p className="text-caption text-muted desk:col-start-2 desk:row-start-2 desk:self-center desk:justify-self-end desk:text-sm">
        과정 {result.count}개
      </p>
      {!result.data.length && (
        <div className="space-y-3 desk:col-span-2">
          <p role="status">등록된 클래스가 없습니다.</p>
          <Button href="/class?type=video">영상 강의 보기</Button>
        </div>
      )}
      <div className="space-y-3 desk:col-span-2 desk:grid desk:min-w-0 desk:grid-cols-2 desk:gap-6 desk:space-y-0!">
        {result.data.map((row, index) => (
          <PublicClassCard
            key={row.id}
            row={row}
            eager={index === firstPoster}
          />
        ))}
      </div>
      <ClassPager page={page} pages={pages} field={field} type="" />
    </div>
  );
}

async function VideoLectureList({
  field,
  page,
}: {
  field: string;
  page: number;
}) {
  const rows = await listPublicLectures(field);
  const window = lectureWindow(rows, page);
  if (page > window.pages) {
    redirect(classListUrl(false, window.pages, "", "", field, "video"));
  }
  const firstPoster = window.rows.findIndex((row) => row.thumbnailUrl);
  return (
    <div className="space-y-7 desk:contents desk:space-y-0!">
      <p className="text-caption text-muted desk:col-start-2 desk:row-start-2 desk:self-center desk:justify-self-end desk:text-sm">
        영상 강의 {rows.length}개
      </p>
      {!rows.length && (
        <p role="status" className="desk:col-span-2">
          공개된 영상 강의가 없습니다.
        </p>
      )}
      <div className="space-y-3 desk:col-span-2 desk:grid desk:min-w-0 desk:grid-cols-2 desk:gap-6 desk:space-y-0!">
        {window.rows.map((row, index) => (
          <LectureCard key={row.id} row={row} eager={index === firstPoster} />
        ))}
      </div>
      <ClassPager page={page} pages={window.pages} field={field} type="video" />
    </div>
  );
}

function ClassPager({
  page,
  pages,
  field,
  type,
}: {
  page: number;
  pages: number;
  field: string;
  type: "" | "video";
}) {
  return (
    <nav
      aria-label="클래스 페이지"
      className="flex flex-wrap items-center justify-center gap-3 desk:col-span-2"
    >
      {page > 1 && (
        <Button
          href={classListUrl(false, page - 1, "", "", field, type)}
          variant="secondary"
        >
          이전
        </Button>
      )}
      <span className="text-body">
        {page} / {pages}
      </span>
      {page < pages && (
        <Button
          href={classListUrl(false, page + 1, "", "", field, type)}
          variant="secondary"
        >
          다음
        </Button>
      )}
    </nav>
  );
}

export async function ClassListPage({
  searchParams,
  admin = false,
}: {
  searchParams: Promise<ClassQuery>;
  admin?: boolean;
}) {
  if (!admin) return <PublicClassCatalog searchParams={searchParams} />;
  await connection();
  if (!(await requireAdmin())) return <AdminAccessDenied />;
  const filters = classFilters(await searchParams, true);
  if (!filters)
    return (
      <div role="alert" className="space-y-3">
        <p>목록 조건이 올바르지 않습니다.</p>
        <Button href={classListUrl(admin)} variant="secondary">
          조건 초기화
        </Button>
      </div>
    );
  const result = await adminClassList(filters.page, filters.status);
  if (!result) return <AdminAccessDenied />;
  const pages = Math.max(1, Math.ceil(result.count / pageSize));
  if (filters.page > pages)
    redirect(classListUrl(true, pages, filters.status, "", ""));
  return (
    <div className="space-y-7 wrap-anywhere">
      <div className="space-y-2">
        <h1 className="text-display font-extrabold">클래스</h1>
        <p className="text-body text-muted">
          강의를 등록하고 공개 여부를 관리합니다.
        </p>
      </div>
      {filters.result === "deleted" && (
        <p role="status" className="text-body text-brand">
          클래스를 삭제했습니다.
        </p>
      )}
      <Button href={classNewUrl(filters.page, filters.status)}>
        클래스 등록
      </Button>
      <ClassAdminFilter
        status={filters.status}
        page={filters.page}
        result={filters.result}
      />
      <p className="text-caption text-muted">총 {result.count}건</p>
      {!result.data.length && <p role="status">등록된 클래스가 없습니다.</p>}
      {result.data.length > 0 && (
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
                  분야
                </th>
                <th scope="col" className="w-24 px-5 py-3 font-bold">
                  진행
                </th>
                <th scope="col" className="w-24 px-5 py-3 font-bold">
                  공개
                </th>
                <th scope="col" className="w-24 px-5 py-3 font-bold">
                  순서
                </th>
                <th scope="col" className="px-5 py-3 font-bold">
                  소개
                </th>
              </tr>
            </thead>
            <tbody>
              {result.data.map((row) => {
                const href = classEditUrl(row.id, filters.page, filters.status);
                return (
                  <tr
                    key={row.id}
                    className="relative border-t border-border text-label"
                  >
                    <td className="px-5 py-3.5 align-middle font-semibold wrap-anywhere">
                      <Link
                        href={href}
                        aria-label={`${row.title} 편집`}
                        className="absolute inset-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand"
                      />
                      {row.title}
                    </td>
                    <td className="px-5 py-3.5 align-middle">
                      {fieldLabel(row.field)}
                    </td>
                    <td className="px-5 py-3.5 align-middle">
                      {"is_online" in row ? deliveryLabel(row.is_online) : ""}
                    </td>
                    <td className="px-5 py-3.5 align-middle">
                      {"is_published" in row
                        ? row.is_published
                          ? "공개"
                          : "비공개"
                        : ""}
                    </td>
                    <td className="px-5 py-3.5 align-middle">
                      {"sort_order" in row ? `표시 순서 ${row.sort_order}` : ""}
                    </td>
                    <td className="px-5 py-3.5 align-middle wrap-anywhere">
                      {summarize(row.description)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="space-y-3 desk:hidden">
        {result.data.map((row) => {
          const href = classEditUrl(row.id, filters.page, filters.status);
          return (
            <article
              key={row.id}
              className="space-y-2 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
            >
              <Link
                href={href}
                className="inline-flex min-h-11 items-center text-subtitle font-bold wrap-anywhere text-brand"
              >
                {row.title}
              </Link>
              <div className="flex flex-wrap gap-2">
                <Badge>{fieldLabel(row.field)}</Badge>
                {"is_online" in row && (
                  <Badge>{deliveryLabel(row.is_online)}</Badge>
                )}
                {"is_published" in row && (
                  <Badge>{row.is_published ? "공개" : "비공개"}</Badge>
                )}
                {"sort_order" in row && (
                  <Badge>표시 순서 {row.sort_order}</Badge>
                )}
              </div>
              <p className="text-body wrap-anywhere text-foreground">
                {summarize(row.description)}
              </p>
            </article>
          );
        })}
      </div>
      <nav
        aria-label="클래스 페이지"
        className="flex flex-wrap items-center justify-center gap-3"
      >
        {filters.page > 1 && (
          <Button
            href={classListUrl(
              admin,
              filters.page - 1,
              filters.status,
              "",
              filters.field,
            )}
            variant="secondary"
          >
            이전
          </Button>
        )}
        <span className="text-body">
          {filters.page} / {pages}
        </span>
        {filters.page < pages && (
          <Button
            href={classListUrl(
              admin,
              filters.page + 1,
              filters.status,
              "",
              filters.field,
            )}
            variant="secondary"
          >
            다음
          </Button>
        )}
      </nav>
    </div>
  );
}

function LectureCard({
  row,
  eager,
}: {
  row: PublicLectureSummary;
  eager: boolean;
}) {
  return (
    <article className="overflow-hidden rounded-card border border-border bg-surface">
      <Link
        href={`/class/lectures/${row.id}`}
        className="block min-w-0 cursor-pointer text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        <ClassPoster
          src={row.thumbnailUrl}
          alt={`${row.title} 썸네일`}
          fit="cover"
          eager={eager}
        />
        <div className="space-y-2 p-3 @3xl/app:p-4 desk:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex min-h-6 items-center rounded-full bg-brand px-2 text-fine font-bold text-on-brand">
              {lectureFieldLabel(row.field)}
            </span>
            <span className="text-caption text-muted">{row.teacherName}</span>
          </div>
          <h2 className="text-subtitle font-extrabold wrap-anywhere desk:text-[22px] desk:leading-[30px]">
            {row.title}
          </h2>
          <p className="text-caption text-muted">
            차시 {row.lessonCount}개 · 조회 {row.viewCount}
          </p>
        </div>
      </Link>
    </article>
  );
}

export async function ClassDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await connection();
  const row = await publicClassDetail((await params).id);
  if (!row) notFound();
  return (
    <>
      <ClassDetailBody row={row} />
      <ClassInquiryBar videoUrl={row.video_url} />
    </>
  );
}
