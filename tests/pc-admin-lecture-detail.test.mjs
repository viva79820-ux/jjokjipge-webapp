import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(
    /\r\n/g,
    "\n",
  );

const page = read("app/admin/(panel)/lectures/[id]/page.tsx");
const button = read("components/admin/hide-lesson-button.tsx");

test("강의 상세 desk는 본문 8열과 설정 4열이다", () => {
  assert.match(
    page,
    /desk:grid desk:min-w-0 desk:grid-cols-12 desk:items-start desk:gap-6/,
  );
  assert.match(page, /data-editor-body/);
  assert.match(
    page,
    /contents desk:col-span-8 desk:flex! desk:min-w-0 desk:flex-col desk:gap-4/,
  );
  assert.match(page, /data-editor-settings/);
  assert.match(
    page,
    /hidden space-y-4 desk:sticky desk:top-6 desk:col-span-4 desk:flex desk:h-fit desk:min-w-0 desk:flex-col desk:gap-3\.5 desk:space-y-0! desk:self-start desk:rounded-card desk:border desk:border-border desk:bg-surface desk:p-5/,
  );
  const bodyAt = page.indexOf("data-editor-body");
  const settingsAt = page.indexOf("data-editor-settings");
  const noticeAt = page.indexOf('role={result === "hidden"');
  const gridAt = page.indexOf("desk:grid");
  assert.ok(noticeAt > 0 && noticeAt < gridAt && gridAt < bodyAt);
  assert.ok(bodyAt < settingsAt);
  const body = page.slice(bodyAt, settingsAt);
  const settings = page.slice(settingsAt);
  for (const text of [
    "lecture.title",
    "lecture.description",
    "차시",
    "HideLessonButton",
    "용량",
  ]) {
    assert.ok(body.includes(text), text);
  }
  for (const text of [
    "공개 상태",
    "비공개로 바꾸기",
    "이미 비공개예요.",
    "저장 용량",
  ]) {
    assert.ok(settings.includes(text), text);
  }
  assert.match(body, /className="mt-2 desk:hidden"/);
  assert.match(body, /className="mt-3 desk:hidden"/);
  assert.match(body, /mt-3 text-caption text-muted desk:hidden/);
  assert.match(page, /action=\{unpublishLecture\}/);
  assert.match(page, /readLectureDetailForAdmin/);
  assert.match(page, /AdminPageSkeleton title="강의 상세"/);
  assert.equal(/export const (dynamic|revalidate|runtime)/.test(page), false);
});

test("차시 숨기기 버튼의 동작은 그대로다", () => {
  assert.match(button, /hideLectureLesson/);
  assert.match(button, /차시 숨기기/);
  assert.equal(button.includes("desk:"), false);
});
