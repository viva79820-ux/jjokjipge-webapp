"use client";

import Image from "next/image";
import Link from "next/link";
import { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState, type PointerEvent } from "react";
import { Button } from "@/components/ui/button";
import { logout } from "@/lib/admin/actions";
import { siteConfig } from "@/lib/site-config";
import { selectedMenuIndex, visibleMenus } from "@/components/admin/menu-tabs";

const dragSlop = 10;

const menuGroups = [
  {
    title: "운영",
    labels: [
      "대시보드",
      "예약 관리",
      "주문 관리",
      "후기",
      "고객센터",
      "공지사항",
    ],
  },
  {
    title: "클래스·콘텐츠",
    labels: ["클래스", "선생님", "강의 비공개", "콘텐츠"],
  },
  {
    title: "상품·매장",
    labels: ["천사샵 상품", "상담사상품", "매장"],
  },
  {
    title: "AI 사주",
    labels: [
      "AI 사주 상품",
      "AI 사주 주문",
      "AI 사용량",
      "AI 대화",
      "AI 상담사 이름",
    ],
  },
  { title: "포인트", labels: ["포인트", "포인트 설정", "포인트 충전"] },
] as const;

function menuByLabel(label: string) {
  const found = visibleMenus.find(([name]) => name === label);
  if (!found) throw new Error(`관리자 메뉴 없음: ${label}`);
  return found;
}

function NavFace({ label, selected }: { label: string; selected: boolean }) {
  const { pending } = useLinkStatus();
  const active = selected || pending;
  return (
    <span
      className={`flex min-h-11 w-full items-center rounded-input px-2.5 text-label ${active ? "bg-brand-soft font-bold text-brand-deep" : "font-medium text-foreground"}`}
    >
      {label}
    </span>
  );
}

function AdminNavFrame({
  email,
  visualHref,
  onSelect,
}: {
  email: string | null;
  visualHref: string | null;
  onSelect?: (href: string | null) => void;
}) {
  const press = useRef<{ href: string; x: number; y: number } | null>(null);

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
      data-admin-nav
      aria-label="관리자 메뉴"
      className="sticky top-0 hidden h-dvh w-[248px] shrink-0 flex-col gap-4 overflow-hidden border-r border-border bg-surface px-4 py-5 desk:flex"
      onPointerMove={moveTab}
      onPointerCancel={() => {
        press.current = null;
        onSelect?.(null);
      }}
    >
      <div className="flex items-center gap-2 px-2">
        <Image
          src="/images/brand/logo-angel-mark.png"
          alt=""
          width={592}
          height={450}
          className="h-7 w-auto shrink-0"
        />
        <p className="text-body leading-5 font-extrabold text-brand">
          {siteConfig.name}
          <br />
          <span className="text-foreground">관리자</span>
        </p>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
        {menuGroups.map((group) => (
          <div key={group.title} className="flex flex-col gap-0.5">
            <p className="px-2.5 pb-1 text-caption font-bold text-muted">
              {group.title}
            </p>
            {group.labels.map((label) => {
              const [name, href, prefetch] = menuByLabel(label);
              const selected = href === visualHref;
              return (
                <Link
                  key={href}
                  href={href}
                  prefetch={prefetch}
                  aria-current={selected ? "page" : undefined}
                  onPointerDown={(event) => pressTab(href, event)}
                  onClick={() => select(href)}
                  className="block cursor-pointer rounded-input focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                >
                  <NavFace label={name} selected={selected} />
                </Link>
              );
            })}
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-2 border-t border-border pt-3">
        {email ? (
          <p className="px-2.5 text-caption break-all text-muted">{email}</p>
        ) : null}
        <div className="flex gap-2">
          <Button
            href="/"
            variant="secondary"
            className="min-w-0 flex-1 px-2! text-caption"
          >
            사이트 보기
          </Button>
          {email !== null ? (
            <form action={logout} className="min-w-0 flex-1">
              <Button
                type="submit"
                variant="secondary"
                className="w-full px-2! text-caption"
              >
                로그아웃
              </Button>
            </form>
          ) : null}
        </div>
      </div>
    </nav>
  );
}

export function AdminNav({ email }: { email: string | null }) {
  const pathname = usePathname();
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setPendingHref(null);
  }
  const pathIndex = selectedMenuIndex(pathname);
  const visualHref =
    pendingHref ?? (pathIndex >= 0 ? visibleMenus[pathIndex][1] : null);

  return (
    <AdminNavFrame
      email={email}
      visualHref={visualHref}
      onSelect={setPendingHref}
    />
  );
}

export function AdminNavFallback() {
  return <AdminNavFrame email={null} visualHref={null} />;
}
