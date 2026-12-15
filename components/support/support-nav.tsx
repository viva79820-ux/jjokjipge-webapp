"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { href: "/support", label: "자주 묻는 질문" },
  { href: "/support/inquiry", label: "1:1 문의" },
  { href: "/support/lookup", label: "문의 조회" },
];

const itemClass =
  "flex min-h-11 min-w-0 items-center justify-center rounded-full px-1 py-2 text-center text-sm font-semibold desk:justify-start! desk:rounded-lg desk:px-3.5 desk:py-3 desk:text-left desk:text-base";

export function SupportNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="고객센터 메뉴"
      className="mb-7 grid grid-cols-3 gap-1 @3xl/app:mb-9 @3xl/app:gap-2 desk:mb-0! desk:flex! desk:w-60 desk:shrink-0 desk:flex-col desk:gap-0.5!"
    >
      <style>{`
        @media (hover: hover) and (pointer: fine) and (min-width: 1024px) {
          div:has(> nav[aria-label="고객센터 메뉴"]) {
            display: flex;
            align-items: flex-start;
            gap: 40px;
            box-sizing: content-box;
            width: auto;
            max-width: 1200px;
            margin-inline: auto;
            padding: 40px 40px 64px;
          }
          div:has(> nav[aria-label="고객센터 메뉴"]) > p:first-child {
            display: none;
          }
        }
      `}</style>
      <p className="hidden desk:mb-4 desk:block desk:text-[32px] desk:leading-10 desk:font-extrabold desk:text-foreground">
        고객센터
      </p>
      {links.map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          aria-current={pathname === href ? "page" : undefined}
          className={`${itemClass} ${
            pathname === href
              ? "bg-brand text-on-brand desk:bg-brand-soft! desk:font-bold desk:text-brand-deep!"
              : "bg-surface-muted text-muted desk:bg-transparent! desk:font-semibold desk:text-foreground!"
          }`}
        >
          {label}
        </Link>
      ))}
      <Link
        href="/notices"
        className={`${itemClass} hidden bg-surface-muted text-muted desk:flex desk:bg-transparent! desk:font-semibold desk:text-foreground!`}
      >
        공지사항
      </Link>
    </nav>
  );
}
