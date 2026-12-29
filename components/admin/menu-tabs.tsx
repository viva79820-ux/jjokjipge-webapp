"use client";

import { MoveHorizontal } from "lucide-react";
import Link from "next/link";
import { useLinkStatus } from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { DragRow } from "@/components/ui/drag-row";

const menus = [
  ["대시보드", "/admin"],
  ["예약 관리", "/admin/reservations"],
  ["주문 관리", "/admin/orders"],
  ["후기", "/admin/reviews"],
  ["고객센터", "/admin/support/inquiries"],
  ["공지사항", "/admin/notices"],
  ["클래스", "/admin/classes"],
  ["선생님", "/admin/teachers"],
  ["강의 비공개", "/admin/lectures"],
  ["콘텐츠", "/admin/contents"],
  ["천사샵 상품", "/admin/shop-products"],
  ["상담사상품", "/admin/counselors"],
  ["매장", "/admin/stores"],
  ["AI 사주 상품", "/admin/saju-products"],
  ["AI 사주 주문", "/admin/saju-orders"],
  ["AI 사용량", "/admin/ai-usage"],
  ["AI 대화", "/admin/saju-chat"],
] as const;

type MenuLink = readonly [label: string, href: string, prefetch?: false];

// Editing names is occasional, so open this screen only when requested.
export const visibleMenus: readonly MenuLink[] = [
  ...menus,
  ["AI 상담사 이름", "/admin/saju-characters", false],
  ["포인트", "/admin/points", false],
  ["포인트 설정", "/admin/point-settings", false],
  ["포인트 충전", "/admin/point-charges", false],
];

// Same distance Embla uses before it treats a touch as a drag and cancels the click.
const dragSlop = 10;

// The menu opens the inquiry list directly. Selection still covers the
// whole /admin/support tree, including the old redirect and FAQ screens.
function menuPrefix(href: string) {
  return href === "/admin/support/inquiries" ? "/admin/support" : href;
}

export function selectedMenuIndex(pathname: string) {
  return visibleMenus.findIndex(([, href]) => {
    const prefix = menuPrefix(href);
    return (
      pathname === prefix ||
      (prefix !== "/admin" && pathname.startsWith(`${prefix}/`))
    );
  });
}

function adminLogoutVisible() {
  return [...document.querySelectorAll("button")].some(
    (button) => button.textContent?.replace(/\s+/g, " ").trim() === "로그아웃",
  );
}

// The menu shell is in the static HTML before the account check finishes.
// Prefetch only after the admin logout control is on screen, so a logged-out
// visit does not request the other admin routes.
function usePrefetchAdminMenus() {
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;
    let started = false;
    const observer = new MutationObserver(() => prefetch());
    const prefetch = () => {
      if (cancelled || started || !adminLogoutVisible()) return;
      started = true;
      observer.disconnect();
      for (const [, href] of menus) router.prefetch(href);
    };
    prefetch();
    if (!started) {
      observer.observe(document.body, { childList: true, subtree: true });
    }
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [router]);
}

function MenuFace({ label, selected }: { label: string; selected: boolean }) {
  const { pending } = useLinkStatus();
  const active = selected || pending;
  return (
    <span
      className={`flex min-h-12 w-full items-center justify-center border-b-2 px-4 text-body font-semibold whitespace-nowrap ${active ? "border-brand text-brand" : "border-transparent text-muted"}`}
    >
      {label}
    </span>
  );
}

function KcpMenu({ pathname }: { pathname?: string }) {
  const href = "/admin/kcp-check";
  const selected = pathname === href;
  return (
    <nav
      aria-label="결제 관리 메뉴"
      className="border-b border-border bg-surface px-4 @3xl/app:px-6 desk:px-10"
    >
      <div className="mx-auto flex max-w-[1200px] justify-end">
        <Link
          href={href}
          prefetch={false}
          aria-current={selected ? "page" : undefined}
          className="cursor-pointer rounded-input focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          <MenuFace label="카드 결제 확인" selected={selected} />
        </Link>
      </div>
    </nav>
  );
}

function MenuLinks({
  pathname,
  pendingHref,
  onSelect,
}: {
  pathname?: string;
  pendingHref?: string | null;
  onSelect?: (href: string | null) => void;
}) {
  const pathIndex = pathname === undefined ? -1 : selectedMenuIndex(pathname);
  const menuRef = useRef<HTMLElement>(null);
  const [overflows, setOverflows] = useState(false);
  const press = useRef<{ href: string; x: number; y: number } | null>(null);
  const visualHref =
    pendingHref ?? (pathIndex >= 0 ? visibleMenus[pathIndex][1] : null);

  useEffect(() => {
    const row = menuRef.current?.querySelector(".admin-menu-links");
    if (!row) return;
    const observer = new ResizeObserver(() => {
      setOverflows(row.scrollWidth > row.clientWidth);
    });
    observer.observe(row);
    for (const link of row.children) observer.observe(link);
    return () => observer.disconnect();
  }, []);

  function select(href: string) {
    press.current = null;
    onSelect?.(href);
  }

  function pressTab(href: string, event: PointerEvent<HTMLAnchorElement>) {
    if (event.button !== 0) return;
    press.current = { href, x: event.clientX, y: event.clientY };
    onSelect?.(href);
  }

  function moveTab(event: PointerEvent<HTMLElement>) {
    const current = press.current;
    if (!current) return;
    const distance = Math.hypot(
      event.clientX - current.x,
      event.clientY - current.y,
    );
    if (distance <= dragSlop) return;
    press.current = null;
    onSelect?.(null);
  }

  return (
    <nav
      ref={menuRef}
      aria-label="관리자 메뉴"
      className="border-b border-border px-4 @3xl/app:px-6 desk:hidden"
      onPointerMove={moveTab}
      onPointerCancel={() => {
        press.current = null;
        onSelect?.(null);
      }}
    >
      <DragRow selectedIndex={pathIndex} containerClassName="admin-menu-links">
        {visibleMenus.map(([label, href, prefetch]) => {
          const selected = href === visualHref;
          return (
            <Link
              key={href}
              href={href}
              prefetch={prefetch}
              aria-current={selected ? "page" : undefined}
              onPointerDown={(event) => pressTab(href, event)}
              onClick={() => select(href)}
              className="flex shrink-0 cursor-pointer @3xl/app:flex-1"
            >
              <MenuFace label={label} selected={selected} />
            </Link>
          );
        })}
      </DragRow>
      {overflows && (
        <p className="flex items-center justify-end gap-1 py-1 text-caption text-muted">
          <MoveHorizontal aria-hidden="true" className="size-4 shrink-0" />
          옆으로 밀어 메뉴 보기
        </p>
      )}
    </nav>
  );
}

export function AdminMenuTabs() {
  const pathname = usePathname();
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setPendingHref(null);
  }
  usePrefetchAdminMenus();

  return (
    <>
      <MenuLinks
        pathname={pathname}
        pendingHref={pendingHref}
        onSelect={setPendingHref}
      />
      <KcpMenu pathname={pathname} />
    </>
  );
}

export function AdminMenuFallback() {
  return (
    <>
      <MenuLinks />
      <KcpMenu />
    </>
  );
}
