import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../", import.meta.url);

function read(path) {
  return readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");
}

test("class detail shell stays outside the class query", () => {
  const page = read("app/(site)/class/[id]/page.tsx");
  const loading = read("app/(site)/class/[id]/loading.tsx");
  const detail = read("components/classes/pages.tsx");
  const body = detail.slice(
    detail.indexOf("export async function ClassDetailPage"),
  );
  assert.equal(page.includes("export const instant"), false);
  assert.equal(page.includes("export const dynamic"), false);
  assert.equal(page.includes("export const revalidate"), false);
  assert.equal(page.includes("export const runtime"), false);
  assert.match(page, /title: `\$\{row\.title\}/);
  assert.match(page, /await connection\(\)/);
  assert.match(page, /publicClassDetail/);
  const shell = page.indexOf("<ClassDetailShell>");
  const suspense = page.indexOf("<Suspense fallback={<ClassDetailBodySkeleton");
  const content = page.indexOf("<ClassDetailPage");
  assert.ok(shell >= 0 && shell < suspense && suspense < content);
  assert.match(loading, /<ClassDetailShell>/);
  assert.match(loading, /<ClassDetailBodySkeleton/);
  assert.equal(loading.includes("publicClassDetail"), false);
  assert.match(body, /await connection\(\)/);
  assert.match(body, /publicClassDetail/);
  assert.equal(body.includes("<ClassDetailHeader"), false);
  assert.match(body, /<ClassDetailBody/);
  assert.match(body, /<ClassInquiryBar/);
});

test("lecture detail keeps resume progress inside suspense", () => {
  const page = read("app/(site)/class/lectures/[id]/page.tsx");
  const loading = read("app/(site)/class/lectures/[id]/loading.tsx");
  const player = read("components/lectures/player.tsx");
  assert.equal(page.includes("export const instant"), false);
  assert.equal(page.includes("export const dynamic"), false);
  assert.match(page, /title: `\$\{row\.title\}/);
  assert.match(page, /publicLectureDetail/);
  assert.match(page, /posterUrl=\{row\.thumbnailUrl\}/);
  const frame = page.indexOf("<LectureDetailFrame>");
  const outer = page.indexOf("<Suspense fallback={<LectureDetailSkeleton");
  const detail = page.indexOf("<LectureDetail {...props}");
  const playbackFn = page.slice(
    page.indexOf("async function LectureWithProgress"),
    page.indexOf("async function LectureDetail"),
  );
  const detailFn = page.slice(
    page.indexOf("async function LectureDetail"),
    page.indexOf("export default function Page"),
  );
  assert.ok(frame >= 0 && frame < outer && outer < detail);
  assert.match(playbackFn, /currentLessonProgress/);
  assert.equal(playbackFn.includes('"use cache"'), false);
  assert.match(detailFn, /<Suspense fallback=\{<LecturePlayerSkeleton/);
  assert.match(detailFn, /<LectureWithProgress row=\{row\}/);
  assert.equal(detailFn.includes("currentLessonProgress"), false);
  assert.match(loading, /<LectureDetailFrame>/);
  assert.match(loading, /<LectureDetailSkeleton/);
  assert.equal(loading.includes("currentLessonProgress"), false);
  assert.match(player, /bindFileLesson/);
  assert.equal(player.includes("LectureDetailSkeleton"), false);
});

test("detail skeletons do not invent prices or names", () => {
  const classSkeleton = read("components/classes/detail-skeleton.tsx");
  const lectureSkeleton = read("components/lectures/detail-skeleton.tsx");
  for (const source of [classSkeleton, lectureSkeleton]) {
    assert.equal(source.includes("원"), false);
    assert.equal(source.includes("??"), false);
    assert.equal(source.includes("타로"), false);
    assert.equal(source.includes("사주"), false);
  }
  assert.match(classSkeleton, /aspect-\[3\/4\]/);
  assert.match(classSkeleton, /aria-label="클래스를 불러오고 있습니다"/);
  assert.match(lectureSkeleton, /aspect-video/);
  assert.match(lectureSkeleton, /aria-label="강의를 불러오고 있습니다"/);
  assert.match(
    lectureSkeleton,
    /const lessonRows = \["first", "second", "third"\]/,
  );
  assert.match(lectureSkeleton, /lessonRows\.map/);
});

test("class list loading stays the list skeleton", () => {
  const page = read("app/(site)/class/page.tsx");
  const loading = read("app/(site)/class/loading.tsx");
  assert.equal(page.includes("export const instant"), false);
  assert.match(page, /<ClassListSkeleton/);
  assert.match(loading, /<ClassListSkeleton/);
  assert.equal(loading.includes("ClassDetailBodySkeleton"), false);
});
