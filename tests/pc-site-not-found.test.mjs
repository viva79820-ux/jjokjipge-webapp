import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) =>
  readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const missing = read("../app/(site)/[...slug]/page.tsx");
const notFound = read("../app/(site)/not-found.tsx");
const admin = read("../app/admin/(panel)/lectures/[id]/not-found.tsx");

test("없는 주소는 사이트 틀에서 바로 404를 내고 안내가 한국어다", () => {
  assert.match(missing, /notFound\(\)/);
  assert.equal(missing.includes("await"), false);
  assert.equal(missing.includes("export const dynamic"), false);
  assert.equal(missing.includes("export const runtime"), false);
  assert.equal(missing.includes("export const revalidate"), false);
  assert.match(notFound, /페이지를 찾을 수 없습니다/);
  assert.match(notFound, /찾으시는 페이지가 없습니다/);
  assert.match(notFound, /href="\/"/);
  assert.match(notFound, /홈으로 가기/);
  assert.equal(notFound.includes("This page could not be found"), false);
});

test("관리자 강의 없음 화면은 사이트 404 문구를 쓰지 않는다", () => {
  assert.equal(admin.includes("페이지를 찾을 수 없습니다"), false);
  assert.equal(admin.includes("홈으로 가기"), false);
});
