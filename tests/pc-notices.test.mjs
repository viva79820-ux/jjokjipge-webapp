import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) =>
  readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const layout = read("../app/(site)/notices/layout.tsx");
const pages = read("../components/notices/pages.tsx");
const list = pages.slice(
  pages.indexOf("export async function NoticeListPage"),
  pages.indexOf("export async function NoticeBackLink"),
);
const detail = pages.slice(
  pages.indexOf("export async function NoticeDetailPage"),
);

test("공개 공지 레이아웃은 desk 본문을 720px content-box로 가운데 둔다", () => {
  assert.match(layout, /data-pc-wide/);
  for (const name of [
    "px-4 py-6 @3xl/app:px-6",
    "desk:mx-auto",
    "desk:box-content",
    "desk:max-w-[720px]",
    "desk:px-10!",
    "desk:pt-10",
    "desk:pb-16",
  ]) {
    assert.ok(layout.includes(name), name);
  }
  assert.equal(layout.includes("desk:w-full"), false);
  assert.equal(layout.includes("desk:max-w-[1200px]"), false);
  assert.equal(layout.includes("고객센터"), false);
});

test("공개 공지 제목만 desk 32px이고 관리자 목록 표는 그대로다", () => {
  assert.match(
    list,
    /admin\s*\?\s*"text-xl font-bold"\s*:\s*"text-xl font-bold desk:text-\[32px\] desk:leading-10 desk:font-extrabold"/,
  );
  assert.match(
    detail,
    /text-2xl leading-tight font-extrabold desk:text-\[32px\] desk:leading-10/,
  );
  assert.match(list, /data-admin-table/);
  assert.match(
    list,
    /hidden w-full min-w-0 max-\[1279px\]:overflow-x-auto rounded-card border border-border bg-surface desk:block/,
  );
  assert.match(list, /min-w-\[880px\]/);
  assert.equal(list.includes("desk:max-w-[720px]"), false);
  assert.equal(list.includes("data-pc-wide"), false);
  assert.equal(detail.includes("data-pc-wide"), false);
  assert.match(
    list,
    /: "space-y-2 rounded-card border border-border bg-surface p-4"/,
  );
});
