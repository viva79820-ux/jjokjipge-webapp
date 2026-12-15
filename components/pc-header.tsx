"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Phone, UserRound } from "lucide-react";
import { RepresentativePhoneDialog } from "@/components/bottom-tabs";
import { siteTopTabs } from "@/components/top-tabs";
import { siteConfig } from "@/lib/site-config";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";
const pcPhoneButtonId = "pc-phone-call";

export function PcHeader({ signedIn }: { signedIn: boolean }) {
  const pathname = usePathname();
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [brandName, inkName = ""] = siteConfig.name.split(" ");
  const accountHref = signedIn ? "/mypage" : "/login";
  const accountLabel = signedIn ? "MY" : "로그인";
  return (
    <header
      data-pc-header
      className="sticky top-0 z-30 hidden h-18 border-b border-border bg-surface desk:block"
    >
      <div className="mx-auto flex h-full w-full max-w-[1200px] items-center gap-10 px-10">
        <Link
          href="/"
          aria-label={`${siteConfig.name} 홈`}
          className={`flex shrink-0 cursor-pointer items-center gap-2 ${focus}`}
        >
          <Image
            src="/images/brand/logo-angel-mark.png"
            alt=""
            width={592}
            height={450}
            priority
            className="h-9 w-auto shrink-0"
          />
          <span className="text-logo font-extrabold tracking-tight whitespace-nowrap">
            <span className="text-brand">{brandName}</span>
            {inkName ? (
              <>
                {" "}
                <span className="text-foreground">{inkName}</span>
              </>
            ) : null}
          </span>
        </Link>
        <nav
          aria-label="주요 메뉴"
          className="flex h-full min-w-0 flex-1 items-stretch gap-1"
        >
          {siteTopTabs.map(([label, href]) => {
            const active = pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex h-full shrink-0 cursor-pointer items-center border-b-3 px-2.5 text-base whitespace-nowrap min-[1280px]:px-3.5 ${focus} ${active ? "border-brand font-bold text-brand" : "border-transparent font-semibold text-foreground"}`}
              >
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="flex shrink-0 items-center gap-6 min-[1280px]:gap-4">
          <Link
            href="/booking/lookup"
            className={`hidden cursor-pointer items-center text-label font-medium whitespace-nowrap text-muted min-[1280px]:inline-flex ${focus}`}
          >
            예약조회
          </Link>
          <Link
            href="/support"
            className={`hidden cursor-pointer items-center text-label font-medium whitespace-nowrap text-muted min-[1280px]:inline-flex ${focus}`}
          >
            고객센터
          </Link>
          <Link
            href={accountHref}
            className={`inline-flex cursor-pointer items-center gap-1 text-label font-medium whitespace-nowrap text-muted ${focus}`}
          >
            <UserRound size={18} aria-hidden="true" />
            {accountLabel}
          </Link>
          <button
            type="button"
            id={pcPhoneButtonId}
            className={`inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-brand-soft px-4 text-label font-bold text-brand-deep ${focus}`}
            aria-haspopup="dialog"
            aria-expanded={phoneOpen}
            onClick={() => setPhoneOpen(true)}
          >
            <Phone size={16} aria-hidden="true" />
            전화하기
          </button>
        </div>
      </div>
      <RepresentativePhoneDialog
        open={phoneOpen}
        onClose={() => setPhoneOpen(false)}
        restoreFocusId={pcPhoneButtonId}
      />
    </header>
  );
}
