import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { HideLessonButton } from "@/components/admin/hide-lesson-button";
import {
  durationLabel,
  lessonStatusLabel,
} from "@/components/lectures/lesson-view";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { unpublishLecture } from "@/lib/lectures/admin";
import {
  readLectureDetailForAdmin,
  type AdminLessonView,
} from "@/lib/lectures/admin-read";
import { fieldLabel, uuid } from "@/lib/lectures/rules";
import { formatByteSize } from "@/lib/lectures/storage-view";

const results: Record<string, string> = {
  hidden: "차시를 숨겼어요. 다시 공개할 수 없어요.",
  missing: "차시를 숨기지 못했어요.",
  unavailable: "차시를 숨기지 못했어요. 다시 시도해 주세요.",
};

export default function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ result?: string }>;
}) {
  return (
    <Suspense fallback={<AdminPageSkeleton title="강의 상세" rows={5} />}>
      <LectureDetail params={params} searchParams={searchParams} />
    </Suspense>
  );
}

function lectureStorageBytes(lessons: AdminLessonView[] | null) {
  if (!lessons) return null;
  let total = 0;
  for (const lesson of lessons) {
    if (lesson.storageBytes == null) return null;
    total += lesson.storageBytes;
  }
  return total;
}

async function LectureDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ result?: string }>;
}) {
  const admin = await gateAdminPage();
  if (!admin) return <AdminAccessDenied />;
  const result = (await searchParams).result ?? "";
  const notice = results[result];
  const { id } = await params;
  if (!uuid(id)) notFound();
  const detail = await readLectureDetailForAdmin(id);
  if (detail.state === "missing") notFound();
  if (detail.state === "unavailable") {
    return (
      <p role="alert" className="text-body text-error">
        강의를 불러오지 못했어요.
      </p>
    );
  }
  const { lecture, lessons } = detail;
  const published = lecture.is_published ? "공개" : "비공개";
  return (
    <div className="min-w-0">
      {notice ? (
        <p
          role={result === "hidden" ? "status" : "alert"}
          className={
            result === "hidden" ? "mb-3 text-body" : "mb-3 text-body text-error"
          }
        >
          {notice}
        </p>
      ) : null}
      <div className="min-w-0 desk:grid desk:min-w-0 desk:grid-cols-12 desk:items-start desk:gap-6">
        <div
          data-editor-body
          className="contents desk:col-span-8 desk:flex! desk:min-w-0 desk:flex-col desk:gap-4"
        >
          <Button href="/admin/lectures" variant="secondary">
            강의 목록
          </Button>
          <h1 className="mt-4 text-title font-bold wrap-anywhere desk:mt-0 desk:text-[28px] desk:leading-9 desk:font-extrabold">
            {lecture.title}
          </h1>
          <p className="mt-2 text-caption wrap-anywhere text-muted desk:mt-0">
            {lecture.teacherName || "이름 없는 선생님"} ·{" "}
            {fieldLabel(lecture.field)}
          </p>
          <div className="mt-2 desk:hidden">
            <Badge>{published}</Badge>
          </div>
          <p className="mt-3 text-body wrap-anywhere whitespace-pre-wrap desk:mt-0">
            {lecture.description}
          </p>
          {lecture.is_published ? (
            <form action={unpublishLecture} className="mt-3 desk:hidden">
              <input type="hidden" name="id" value={lecture.id} />
              <Button type="submit" variant="secondary">
                비공개로 바꾸기
              </Button>
            </form>
          ) : (
            <p className="mt-3 text-caption text-muted desk:hidden">
              이미 비공개예요.
            </p>
          )}
          <h2 className="mt-7 text-title font-bold desk:mt-0">차시</h2>
          {lessons === null ? (
            <p role="alert" className="mt-3 text-body text-error desk:mt-0">
              차시 목록을 불러오지 못했어요.
            </p>
          ) : lessons.length === 0 ? (
            <p className="mt-3 text-body text-muted desk:mt-0">
              등록된 차시가 없어요.
            </p>
          ) : (
            <ul className="mt-3 space-y-3 desk:mt-0">
              {lessons.map((lesson, index) => (
                <li
                  key={lesson.id}
                  className="min-w-0 rounded-card border border-border bg-surface p-3"
                >
                  <p className="text-subtitle font-bold wrap-anywhere">
                    {lesson.title}
                  </p>
                  <p className="mt-2 text-caption text-muted">
                    순서 {index + 1}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Badge>{lessonStatusLabel(lesson.status, null)}</Badge>
                    {lesson.adminHidden ? <Badge>관리자 숨김</Badge> : null}
                  </div>
                  {lesson.adminHidden ? null : (
                    <div className="mt-3">
                      <HideLessonButton
                        lectureId={lecture.id}
                        lessonId={lesson.id}
                      />
                    </div>
                  )}
                  <p className="mt-2 text-caption text-muted">
                    길이 {durationLabel(lesson.durationSeconds)}
                  </p>
                  <p className="mt-1 text-caption wrap-anywhere text-muted">
                    용량 {formatByteSize(lesson.storageBytes)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
        <aside
          data-editor-settings
          className="hidden space-y-4 desk:sticky desk:top-6 desk:col-span-4 desk:flex desk:h-fit desk:min-w-0 desk:flex-col desk:gap-3.5 desk:space-y-0! desk:self-start desk:rounded-card desk:border desk:border-border desk:bg-surface desk:p-5"
        >
          <div>
            <p className="text-caption text-muted">공개 상태</p>
            <div className="mt-2">
              <Badge>{published}</Badge>
            </div>
          </div>
          {lecture.is_published ? (
            <form action={unpublishLecture}>
              <input type="hidden" name="id" value={lecture.id} />
              <Button type="submit" variant="secondary">
                비공개로 바꾸기
              </Button>
            </form>
          ) : (
            <p className="text-caption text-muted">이미 비공개예요.</p>
          )}
          <div>
            <p className="text-caption text-muted">저장 용량</p>
            <p className="mt-1 text-body wrap-anywhere">
              {formatByteSize(lectureStorageBytes(lessons))}
            </p>
          </div>
          <p className="text-caption text-muted">
            차시 {lessons ? `${lessons.length}개` : "없음"}
          </p>
        </aside>
      </div>
    </div>
  );
}
