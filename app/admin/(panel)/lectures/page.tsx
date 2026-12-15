import Link from "next/link";
import { Suspense } from "react";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { LectureStorageCard } from "@/components/admin/lecture-storage-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { listLecturesForAdmin, unpublishLecture } from "@/lib/lectures/admin";
import { readLectureStorageForAdmin } from "@/lib/lectures/admin-read";
import { fieldLabel } from "@/lib/lectures/rules";
import { storageUsageView } from "@/lib/lectures/storage-view";

const results: Record<string, string> = {
  unpublished: "강의를 비공개로 바꿨어요.",
  missing: "강의를 찾지 못했어요.",
  unavailable: "비공개로 바꾸지 못했어요. 다시 시도해 주세요.",
  denied: "관리자 권한이 필요해요.",
};

export default function Page({
  searchParams,
}: {
  searchParams: Promise<{ result?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <AdminPageSkeleton
          title="강의 비공개"
          description="어떤 강의든 바로 비공개로 바꿀 수 있어요. 제목이나 소개는 바꾸지 않아요."
        />
      }
    >
      <LectureModeration searchParams={searchParams} />
    </Suspense>
  );
}

async function LectureModeration({
  searchParams,
}: {
  searchParams: Promise<{ result?: string }>;
}) {
  const admin = await gateAdminPage();
  if (!admin) return <AdminAccessDenied />;
  const result = (await searchParams).result || "";
  const storage = await readLectureStorageForAdmin();
  const lectures = await listLecturesForAdmin();
  const storageMode =
    storage.state === "ready"
      ? { kind: "ready" as const, view: storageUsageView(storage.row, null) }
      : storage.state === "empty"
        ? { kind: "empty" as const }
        : { kind: "unavailable" as const };
  return (
    <div className="min-w-0">
      <LectureStorageCard mode={storageMode} />
      <h1 className="mt-5 text-title font-bold">강의 비공개</h1>
      <p className="mt-2 text-caption text-muted">
        어떤 강의든 바로 비공개로 바꿀 수 있어요. 제목이나 소개는 바꾸지 않아요.
      </p>
      {results[result] ? (
        <p role="status" className="mt-3 text-body">
          {results[result]}
        </p>
      ) : null}
      {lectures === null ? (
        <p role="alert" className="mt-5 text-body text-error">
          강의 목록을 불러오지 못했어요.
        </p>
      ) : lectures.length === 0 ? (
        <p className="mt-5 text-body text-muted">등록된 강의가 없어요.</p>
      ) : (
        <>
          <div
            data-admin-table
            className="mt-5 hidden w-full min-w-0 max-[1279px]:overflow-x-auto rounded-card border border-border bg-surface desk:block"
          >
            <table className="w-full min-w-[880px] border-collapse text-left min-[1280px]:min-w-0 min-[1280px]:table-fixed">
              <thead>
                <tr className="bg-background text-caption font-bold text-muted">
                  <th scope="col" className="px-5 py-3 font-bold">
                    제목
                  </th>
                  <th scope="col" className="px-5 py-3 font-bold">
                    선생님
                  </th>
                  <th scope="col" className="w-24 px-5 py-3 font-bold">
                    분야
                  </th>
                  <th scope="col" className="w-24 px-5 py-3 font-bold">
                    공개
                  </th>
                  <th scope="col" className="w-40 px-5 py-3 font-bold">
                    비공개
                  </th>
                </tr>
              </thead>
              <tbody>
                {lectures.map((lecture) => (
                  <tr
                    key={lecture.id}
                    className="relative border-t border-border text-label"
                  >
                    <td className="px-5 py-3.5 align-middle font-semibold wrap-anywhere">
                      <Link
                        href={`/admin/lectures/${lecture.id}`}
                        aria-label={`${lecture.title} 차시 보기`}
                        className="absolute inset-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand"
                      />
                      {lecture.title}
                    </td>
                    <td className="px-5 py-3.5 align-middle wrap-anywhere">
                      {lecture.teacherName || "이름 없는 선생님"}
                    </td>
                    <td className="px-5 py-3.5 align-middle">
                      {fieldLabel(lecture.field)}
                    </td>
                    <td className="px-5 py-3.5 align-middle">
                      <Badge>{lecture.is_published ? "공개" : "비공개"}</Badge>
                    </td>
                    <td className="relative z-10 px-5 py-3.5 align-middle">
                      {lecture.is_published ? (
                        <form action={unpublishLecture}>
                          <input type="hidden" name="id" value={lecture.id} />
                          <Button type="submit" variant="secondary">
                            비공개로 바꾸기
                          </Button>
                        </form>
                      ) : (
                        <p className="text-caption text-muted">
                          이미 비공개예요.
                        </p>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="mt-5 space-y-3 desk:hidden">
          {lectures.map((lecture) => (
            <li
              key={lecture.id}
              className="min-w-0 rounded-card border border-border bg-surface p-3"
            >
              <p className="text-subtitle font-bold wrap-anywhere">
                {lecture.title}
              </p>
              <p className="mt-1 text-caption wrap-anywhere text-muted">
                {lecture.teacherName || "이름 없는 선생님"} ·{" "}
                {fieldLabel(lecture.field)}
              </p>
              <div className="mt-2">
                <Badge>{lecture.is_published ? "공개" : "비공개"}</Badge>
              </div>
              <div className="mt-3">
                <Button
                  href={`/admin/lectures/${lecture.id}`}
                  variant="secondary"
                >
                  차시 보기
                </Button>
              </div>
              {lecture.is_published ? (
                <form action={unpublishLecture} className="mt-3">
                  <input type="hidden" name="id" value={lecture.id} />
                  <Button type="submit" variant="secondary">
                    비공개로 바꾸기
                  </Button>
                </form>
              ) : (
                <p className="mt-3 text-caption text-muted">이미 비공개예요.</p>
              )}
            </li>
          ))}
          </ul>
        </>
      )}
    </div>
  );
}
