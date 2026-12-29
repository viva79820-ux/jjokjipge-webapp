import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(
    /\r\n/g,
    "\n",
  );

function tabLabels(source) {
  return [
    ...source.matchAll(/\["([^"]+)", "\/admin[^"\n]*"(?:, false)?\]/g),
  ].map((match) => match[1]);
}

test("desk 왼쪽 메뉴 항목과 상단 메뉴의 순서를 확인한다", () => {
  const tabs = read("components/admin/menu-tabs.tsx");
  const nav = read("components/admin/admin-nav.tsx");
  const labels = [...nav.matchAll(/labels: \[([\s\S]*?)\]/g)].flatMap((match) =>
    [...match[1].matchAll(/"([^"]+)"/g)].map((item) => item[1]),
  );
  const titles = [...nav.matchAll(/title: "([^"]+)"/g)].map(
    (match) => match[1],
  );
  assert.deepEqual(titles, [
    "운영",
    "클래스·콘텐츠",
    "상품·매장",
    "AI 사주",
    "포인트",
  ]);
  assert.deepEqual(tabLabels(tabs), labels);
  assert.match(
    tabs,
    /\["포인트", "\/admin\/points", false\],\n +\["포인트 설정", "\/admin\/point-settings", false\]/,
  );
  assert.match(nav, /visibleMenus/);
  assert.match(nav, /selectedMenuIndex/);
  assert.equal(nav.includes('"/admin'), false);
  assert.match(nav, /hidden h-dvh w-\[248px\]/);
  assert.match(nav, /desk:flex/);
  assert.match(nav, /사이트 보기/);
  assert.match(nav, /로그아웃/);
  assert.match(nav, /action=\{logout\}/);
  assert.match(tabs, /desk:hidden/);
  assert.match(tabs, /admin-menu-links/);
  assert.match(tabs, /옆으로 밀어 메뉴 보기/);
  assert.match(tabs, /min-h-12/);
});

test("desk 관리자 틀은 왼쪽 메뉴와 본문 1200이고 좁은 화면 여백은 남긴다", () => {
  const shell = read("app/admin/layout.tsx");
  const layout = read("app/admin/(panel)/layout.tsx");
  const login = read("app/admin/login/page.tsx");
  assert.match(shell, /appShellClass/);
  assert.equal(shell.includes("siteShellClass"), false);
  assert.match(shell, /desk:has-\[\[data-admin-desk\]\]:max-w-none/);
  assert.match(layout, /data-admin-desk/);
  assert.match(layout, /desk:flex/);
  assert.match(layout, /AdminNav/);
  assert.match(layout, /desk:hidden/);
  assert.match(
    layout,
    /desk:mx-auto desk:box-content desk:max-w-\[1200px\] desk:px-10 desk:pt-10 desk:pb-16/,
  );
  assert.match(
    layout,
    /<main className="p-4 @3xl\/app:p-6 desk:p-0!">\{children\}<\/main>/,
  );
  assert.match(layout, /<AdminMenuTabs \/>/);
  assert.match(layout, /p-4 @3xl\/app:flex-row/);
  assert.equal(login.includes("desk:"), false);
  assert.match(login, /max-w-md/);
});

test("대시보드는 desk에서 숫자 3열과 표 2열이고 모바일 카드는 남긴다", () => {
  const page = read("app/admin/(panel)/page.tsx");
  const desk = read("components/admin/dashboard-desk.tsx");
  assert.match(page, /space-y-7 @3xl\/app:space-y-9 desk:hidden/);
  assert.match(page, /ReservationCards/);
  assert.match(page, /오늘 예약 보기/);
  assert.match(page, /다가오는 상담 일정/);
  assert.match(page, /최근 예약/);
  assert.match(page, /미답변 문의/);
  assert.match(desk, /hidden min-w-0 flex-col gap-6 desk:flex/);
  assert.match(desk, /grid grid-cols-3 gap-4/);
  assert.match(desk, /min-\[1280px\]:grid-cols-2/);
  assert.match(desk, /오늘 예약/);
  assert.match(desk, /입금 대기 예약/);
  assert.match(desk, /미답변 문의/);
  assert.match(desk, /다가오는 상담 일정/);
  assert.match(desk, /최근 예약/);
  assert.equal(desk.includes("3건"), false);
  assert.equal(desk.includes("가연"), false);
});
