"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { DragRow } from "@/components/ui/drag-row";

const menus = [
  ["대시보드", "/admin"],
  ["예약 관리", "/admin/reservations"],
  ["주문 관리", "/admin/orders"],
  ["후기", "/admin/reviews"],
  ["고객센터", "/admin/support"],
  ["공지사항", "/admin/notices"],
  ["클래스", "/admin/classes"],
  ["선생님", "/admin/teachers"],
  ["강의 비공개", "/admin/lectures"],
  ["콘텐츠", "/admin/contents"],
  ["천사샵 상품", "/admin/shop-products"],
  ["상담사상품", "/admin/counselors"],
  ["매장", "/admin/stores"],
] as const;

function selectedMenuIndex(pathname: string) {
  return menus.findIndex(
    ([, href]) =>
      pathname === href ||
      (href !== "/admin" && pathname.startsWith(`${href}/`)),
  );
}

function MenuLinks({ pathname }: { pathname?: string }) {
  const selectedIndex =
    pathname === undefined ? -1 : selectedMenuIndex(pathname);

  return (
    <nav
      aria-label="관리자 메뉴"
      className="border-b border-border px-4 @3xl/app:px-6"
    >
      <DragRow selectedIndex={selectedIndex}>
        {menus.map(([label, href], index) => (
          <Link
            key={href}
            href={href}
            aria-current={index === selectedIndex ? "page" : undefined}
            className={`flex min-h-12 shrink-0 cursor-pointer items-center justify-center border-b-2 px-4 text-body font-semibold whitespace-nowrap @3xl/app:flex-1 ${index === selectedIndex ? "border-brand text-brand" : "border-transparent text-muted"}`}
          >
            {label}
          </Link>
        ))}
      </DragRow>
    </nav>
  );
}

export function AdminMenuTabs() {
  return <MenuLinks pathname={usePathname()} />;
}

export function AdminMenuFallback() {
  return <MenuLinks />;
}
