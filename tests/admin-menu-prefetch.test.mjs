import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const ts = createRequire(import.meta.url)("typescript");
const read = (path) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

function loadMenuTabs() {
  const code = ts.transpileModule(read("components/admin/menu-tabs.tsx"), {
    compilerOptions: {
      esModuleInterop: true,
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const exports = {};
  const stubs = {
    "@/components/ui/drag-row": {},
    "lucide-react": {},
    "next/link": {},
    "next/navigation": {},
    react: {},
    "react/jsx-runtime": {},
  };
  new Function("require", "exports", code)((name) => {
    assert.ok(Object.hasOwn(stubs, name), `Unexpected dependency ${name}`);
    return stubs[name];
  }, exports);
  return exports;
}

function menuEntries(source) {
  return [...source.matchAll(/\["([^"]+)", "([^"]+)"\]/g)].map((match) => [
    match[1],
    match[2],
  ]);
}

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
  "/admin/support/inquiries",
  "/admin/notices",
  "/admin/classes",
  "/admin/teachers",
  "/admin/lectures",
  "/admin/contents",
  "/admin/shop-products",
  "/admin/counselors",
  "/admin/stores",
  "/admin/saju-products",
  "/admin/saju-orders",
  "/admin/ai-usage",
  "/admin/saju-chat",
];

test("관리자 메뉴는 로그아웃이 보인 뒤에만 주소 껍질을 미리 받는다", () => {
  const source = read("components/admin/menu-tabs.tsx");
  assert.deepEqual(
    menuEntries(source).map(([, href]) => href),
    hrefs,
  );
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

test("고객센터 메뉴는 문의 목록으로 가고 고객센터 화면 전체에서 선택된다", () => {
  const source = read("components/admin/menu-tabs.tsx");
  const menus = menuEntries(source);
  const support = menus.find(([label]) => label === "고객센터");
  assert.deepEqual(support, ["고객센터", "/admin/support/inquiries"]);
  assert.equal(menus.length, hrefs.length);
  const { selectedMenuIndex } = loadMenuTabs();
  const labelAt = (pathname) => {
    const index = selectedMenuIndex(pathname);
    return index < 0 ? null : menus[index][0];
  };
  const inquiryId = "11111111-1111-4111-8111-111111111111";
  for (const pathname of [
    "/admin/support",
    "/admin/support/inquiries",
    `/admin/support/inquiries/${inquiryId}`,
    "/admin/support/faqs",
    "/admin/support/faqs/new",
    `/admin/support/faqs/${inquiryId}`,
  ]) {
    assert.equal(labelAt(pathname), "고객센터", pathname);
  }
  for (const [label, href] of menus) {
    if (label === "고객센터") continue;
    assert.equal(labelAt(href), label, href);
    if (href === "/admin") continue;
    assert.equal(labelAt(`${href}/detail`), label, `${href}/detail`);
  }
  assert.equal(labelAt("/admin"), "대시보드");
  assert.equal(labelAt("/admin/login"), null);
  assert.equal(labelAt("/admin/reservations-extra"), null);
});
