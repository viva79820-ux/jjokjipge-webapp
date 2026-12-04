import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);

function read(path) {
  return readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");
}

function functionBody(source, name) {
  const start = source.search(
    new RegExp(`(?:export\\s+)?async function ${name}\\b`),
  );
  assert.ok(start >= 0, name);
  const rest = source.slice(start);
  const next = rest.slice(1).search(/\n(?:export\s+)?(?:async\s+)?function\s+/);
  return next === -1 ? rest : rest.slice(0, next + 1);
}

function syncPage(source) {
  const start = source.indexOf("export default function Page");
  const next = source.indexOf("\nasync function ");
  assert.ok(start >= 0 && next > start);
  return source.slice(start, next);
}

test("마이페이지는 제목을 바로 그리고 회원 정보는 빈 줄 뒤에서 채운다", () => {
  const page = read("app/(site)/mypage/page.tsx");
  const loading = read("app/(site)/mypage/loading.tsx");
  const skeleton = read("components/member-auth/mypage-skeleton.tsx");
  const shell = syncPage(page);
  const body = functionBody(page, "MemberPage");
  const gate = functionBody(skeleton, "gateMemberPage");
  const lines = skeleton.slice(
    skeleton.indexOf("export function MyPageSkeleton"),
    skeleton.indexOf("export function LectureManageFrame"),
  );

  assert.equal(page.includes("export const instant"), false);
  assert.equal(page.includes("use cache"), false);
  assert.equal(skeleton.includes("use cache"), false);
  assert.match(shell, /<MyPageFrame>/);
  assert.ok(shell.indexOf("<MyPageFrame>") < shell.indexOf("<Suspense"));
  assert.match(shell, /<MyPageSkeleton \/>/);
  assert.equal(shell.includes("gateMemberPage"), false);
  assert.equal(shell.includes("member."), false);
  assert.match(loading, /<MyPageFrame>/);
  assert.match(loading, /<MyPageSkeleton \/>/);
  assert.match(skeleton, /<h1[^>]*>\s*마이페이지\s*<\/h1>/);
  assert.match(gate, /await navigation\(\)/);
  assert.match(gate, /await connection\(\)/);
  assert.match(gate, /return getMember\(\)/);
  assert.ok(gate.indexOf("navigation()") < gate.indexOf("getMember()"));
  assert.ok(body.indexOf("gateMemberPage()") < body.indexOf("redirect("));
  assert.ok(body.indexOf("redirect(") < body.indexOf("getMemberOrders"));
  assert.ok(body.indexOf("redirect(") < body.indexOf("getMemberReservations"));
  assert.match(lines, /data-mypage-skeleton/);
  assert.equal((lines.match(/bg-surface-muted/g) || []).length >= 4, true);
  assert.doesNotMatch(lines, /이름|이메일|회원 계정|member\.|\d+건/);
});

test("강의 목록은 제목과 빈 줄을 로그인 확인 밖에 둔다", () => {
  const page = read("app/(site)/mypage/lectures/page.tsx");
  const loading = read("app/(site)/mypage/lectures/loading.tsx");
  const skeleton = read("components/member-auth/mypage-skeleton.tsx");
  const shell = syncPage(page);
  const body = functionBody(page, "LectureList");
  const rows = skeleton.slice(
    skeleton.indexOf("export function LectureListSkeleton"),
    skeleton.indexOf("export function LectureCreateFrame"),
  );

  assert.equal(page.includes("export const instant"), false);
  assert.equal(page.includes("use cache"), false);
  assert.match(shell, /<LectureManageFrame>/);
  assert.ok(shell.indexOf("<LectureManageFrame>") < shell.indexOf("<Suspense"));
  assert.match(shell, /<LectureListSkeleton \/>/);
  assert.equal(shell.includes("gateMemberPage"), false);
  assert.equal(shell.includes("listMyLectures"), false);
  assert.equal(shell.includes("row.title"), false);
  assert.match(loading, /LectureManageFrame/);
  assert.match(loading, /LectureListSkeleton/);
  assert.match(skeleton, /<h1[^>]*>강의 관리<\/h1>/);
  assert.ok(body.indexOf("gateMemberPage()") < body.indexOf("isTeacher"));
  assert.ok(body.indexOf("isTeacher") < body.indexOf("listMyLectures"));
  assert.ok(body.indexOf("listMyLectures") < body.indexOf("listLessonRecords"));
  assert.match(body, /if \(!member\) redirect\("\/login"\)/);
  assert.match(rows, /data-lecture-list-skeleton/);
  assert.match(skeleton, /listRowKeys = \["1", "2", "3"\]/);
  assert.match(rows, /bg-surface-muted/);
  assert.doesNotMatch(rows, /row\.title|공개|비공개|조회|강의 만들기/);
});

test("강의 작성과 수정은 권한을 확인한 뒤에 강의를 읽는다", () => {
  const created = read("app/(site)/mypage/lectures/new/page.tsx");
  const editor = read("app/(site)/mypage/lectures/[id]/page.tsx");
  const skeleton = read("components/member-auth/mypage-skeleton.tsx");
  const createShell = syncPage(created);
  const editShell = syncPage(editor);
  const createBody = functionBody(created, "NewLecture");
  const editBody = functionBody(editor, "EditLecture");
  const fallback = skeleton.slice(
    skeleton.indexOf("export function LectureEditSkeleton"),
  );

  assert.equal(created.includes("export const instant"), false);
  assert.equal(editor.includes("export const instant"), false);
  assert.equal(created.includes("use cache"), false);
  assert.equal(editor.includes("use cache"), false);
  assert.match(createShell, /<LectureCreateFrame>/);
  assert.ok(
    createShell.indexOf("<LectureCreateFrame>") <
      createShell.indexOf("<Suspense"),
  );
  assert.match(createShell, /<LectureFormSkeleton \/>/);
  assert.equal(createShell.includes("hasLectureConsent"), false);
  assert.match(editShell, /<LectureEditSkeleton \/>/);
  assert.equal(editShell.includes("readMyLecture"), false);
  assert.equal(editShell.includes("loaded.row"), false);
  assert.ok(
    createBody.indexOf("gateMemberPage()") < createBody.indexOf("isTeacher"),
  );
  assert.ok(
    createBody.indexOf("isTeacher") < createBody.indexOf("hasLectureConsent"),
  );
  assert.match(createBody, /if \(!member\) redirect\("\/login"\)/);
  assert.ok(
    editBody.indexOf("gateMemberPage()") < editBody.indexOf("isTeacher"),
  );
  assert.ok(editBody.indexOf("isTeacher") < editBody.indexOf("readMyLecture"));
  assert.ok(
    editBody.indexOf("readMyLecture") < editBody.indexOf("hasLectureConsent"),
  );
  assert.ok(
    editBody.indexOf("readMyLecture") < editBody.indexOf("<LessonSection"),
  );
  assert.equal(editBody.includes("listLessonRecords"), false);
  assert.match(editBody, /if \(!member\) redirect\("\/login"\)/);
  assert.match(fallback, /강의 수정/);
  assert.match(fallback, /data-lecture-edit-skeleton/);
  assert.doesNotMatch(fallback, /loaded\.row|row\.title|member\.email/);
});
