import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(
    /\r\n/g,
    "\n",
  );

function between(source, start, end) {
  const from = source.indexOf(start);
  const to = end ? source.indexOf(end, from + start.length) : source.length;
  assert.ok(from >= 0, start);
  assert.ok(to > from, end || start);
  return source.slice(from, to);
}

test("home paints the frame before the cached lists", () => {
  const page = read("app/(site)/page.tsx");
  assert.equal(page.includes("connection("), false);
  assert.equal(page.includes("export const instant"), false);
  assert.match(page, /<HomeCategories \/>/);
  assert.match(page, /<HomeStoreBand \/>/);
  assert.match(page, /<HomeStoreMenu \/>/);
  assert.match(page, /<HomeFooter \/>/);
  assert.match(page, /fallback=\{<HomeBannerSkeleton/);
  assert.match(page, /fallback=\{<HomeRecommendSkeleton/);
  assert.match(page, /fallback=\{<HomeNoticeSkeleton/);
  const directory = read("components/home/directory.tsx");
  const list = between(
    directory,
    "function HomeDirectoryList",
    "function DirectoryCard",
  );
  assert.match(directory, /선생님 목록/);
  assert.match(directory, /data-home-directory-tabs/);
  assert.match(directory, /fallback=\{<HomeDirectorySkeleton/);
  assert.match(list, /use\(counselors\)/);
  assert.equal(list.includes("₩"), false);
});

test("store page keeps the title outside the list skeleton", () => {
  const page = read("app/(site)/stores/page.tsx");
  const frame = read("components/store/list-skeleton.tsx");
  assert.equal(page.includes("connection("), false);
  assert.equal(page.includes("fallback={null}"), false);
  assert.match(page, /<StorePageFrame>/);
  assert.match(page, /fallback=\{<StoreListSkeleton/);
  assert.match(
    frame,
    /<h1 className="text-display font-extrabold[^"]*">\s*매장상담\s*<\/h1>/,
  );
  assert.match(frame, /bg-surface-muted/);
  assert.equal(frame.includes("원"), false);
  const loading = read("app/(site)/stores/loading.tsx");
  assert.match(loading, /<StorePageFrame>/);
  assert.match(loading, /<StoreListSkeleton/);
});

test("content shell stays outside the list query", () => {
  const page = read("app/(site)/contents/page.tsx");
  const pages = read("components/contents/pages.tsx");
  const list = between(
    pages,
    "export async function ContentListPage",
    "export async function AdminContentListPage",
  );
  const admin = between(
    pages,
    "export async function AdminContentListPage",
    "",
  );
  assert.equal(page.includes("connection("), false);
  assert.match(page, /<ContentPageIntro \/>/);
  assert.match(page, /<ContentOfficialChannels \/>/);
  assert.match(page, /fallback=\{<ContentChannelNav/);
  assert.match(page, /fallback=\{<ContentListSkeleton/);
  assert.equal(list.includes("connection("), false);
  assert.equal(list.includes("<h1"), false);
  assert.match(list, /publicContentList\(/);
  assert.match(admin, /await connection\(\)/);
  assert.match(admin, /requireAdmin\(\)/);
  const loading = read("app/(site)/contents/loading.tsx");
  assert.match(loading, /<ContentPageIntro \/>/);
  assert.match(loading, /<ContentListSkeleton \/>/);
});

test("notice detail drops instant false and keeps the admin gate first", () => {
  const page = read("app/(site)/notices/[id]/page.tsx");
  const pages = read("components/notices/pages.tsx");
  const detail = between(pages, "export async function NoticeDetailPage", "");
  const editor = read("components/notices/editor-page.tsx");
  assert.equal(page.includes("export const instant"), false);
  assert.equal(page.includes("connection("), false);
  assert.match(page, /noticeDetail\(/);
  assert.match(page, /row\.title/);
  assert.match(page, /fallback=\{<NoticeBackFallback/);
  assert.match(page, /fallback=\{<NoticeDetailSkeleton/);
  const guard = editor.search(/requireAdmin\s*\(/);
  const readNotice = editor.search(/noticeDetail\s*\(/);
  assert.ok(guard >= 0 && guard < readNotice);
  assert.match(editor, /await connection\(\)/);
  assert.equal(detail.includes("connection("), false);
  assert.equal(detail.includes("requireAdmin("), false);
  const skeleton = read("components/notices/detail-skeleton.tsx");
  assert.match(skeleton, /목록으로 돌아가기/);
  assert.match(skeleton, /bg-surface-muted/);
  assert.equal(skeleton.includes("원"), false);
});

test("public content and notice modules do not import admin editors", () => {
  for (const area of ["contents", "notices"]) {
    const pages = read(`components/${area}/pages.tsx`);
    const editor = read(`components/${area}/editor-page.tsx`);
    assert.doesNotMatch(pages, /from ["']\.\/editor(?:-page)?["']/);
    assert.match(editor, /from ["']\.\/editor["']/);
  }
});
