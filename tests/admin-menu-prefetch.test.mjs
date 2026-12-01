import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

function functionBody(source, name) {
  const start = source.search(new RegExp(`(?:export )?function ${name}\\b`));
  assert.ok(start >= 0, name);
  const rest = source.slice(start);
  const next = rest.slice(1).search(/\nexport function /);
  return next === -1 ? rest : rest.slice(0, next + 1);
}

const hrefs = [
  "/admin",
  "/admin/reservations",
  "/admin/orders",
  "/admin/reviews",
  "/admin/support",
  "/admin/notices",
  "/admin/classes",
  "/admin/teachers",
  "/admin/lectures",
  "/admin/contents",
  "/admin/shop-products",
  "/admin/counselors",
  "/admin/stores",
];

test("관리자 메뉴는 로그아웃이 보인 뒤에만 주소 껍질을 미리 받는다", () => {
  const source = read("components/admin/menu-tabs.tsx");
  for (const href of hrefs) assert.match(source, new RegExp(href));
  const prefetch = functionBody(source, "usePrefetchAdminMenus");
  assert.match(source, /로그아웃/);
  assert.match(prefetch, /adminLogoutVisible\(\)/);
  assert.ok(
    prefetch.indexOf("adminLogoutVisible()") <
      prefetch.indexOf("router.prefetch(href)"),
  );
  assert.match(prefetch, /router\.prefetch\(href\)/);
  assert.match(prefetch, /for \(const \[, href\] of menus\)/);
  assert.doesNotMatch(source, /prefetch=\{true\}/);
  assert.doesNotMatch(source, /PrefetchKind\.FULL|kind:\s*["']full["']/);
  assert.match(
    functionBody(source, "AdminMenuTabs"),
    /usePrefetchAdminMenus\(/,
  );
  assert.doesNotMatch(
    functionBody(source, "AdminMenuFallback"),
    /usePrefetchAdminMenus|router\.prefetch/,
  );
});

test("누른 관리자 탭은 경로가 바뀌기 전에 선택 표시가 된다", () => {
  const source = read("components/admin/menu-tabs.tsx");
  assert.match(source, /useLinkStatus\(/);
  assert.match(source, /pendingHref/);
  assert.match(source, /onPointerDown/);
  assert.match(source, /dragSlop = 10/);
});

test("DragRow는 클릭을 늦추는 타이머를 두지 않는다", () => {
  const source = read("components/ui/drag-row.tsx");
  assert.doesNotMatch(source, /setTimeout|setInterval/);
  assert.match(source, /useEmblaCarousel/);
});
