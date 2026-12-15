import { siteConfig } from "@/lib/site-config";
import Image from "next/image";
import Link from "next/link";
import { UserRound } from "lucide-react";
import { TopTabs } from "@/components/top-tabs";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

export function SiteHeader() {
  const [brandName, inkName = ""] = siteConfig.name.split(" ");
  return (
    <header
      data-site-header
      className="sticky top-0 z-30 bg-surface desk:hidden"
    >
      <div className="flex h-15 items-center justify-between gap-2 px-4">
        <Link
          href="/"
          aria-label={`${siteConfig.name} 홈`}
          className={`flex min-h-11 min-w-0 flex-1 items-center gap-2 self-stretch ${focus}`}
        >
          <Image
            src="/images/brand/logo-angel-mark.png"
            alt=""
            width={592}
            height={450}
            priority
            className="h-8.5 w-auto shrink-0"
          />
          <span className="@container min-w-0 flex-1">
            {/* 이름 8글자와 공백이 로고와 로그인 사이에 들어가도록 제한한다. */}
            <span className="block text-[length:min(var(--text-logo),12cqi)] leading-(--text-logo--line-height) font-extrabold tracking-tight whitespace-nowrap">
              <span className="text-brand">{brandName}</span>
              {inkName ? (
                <>
                  {" "}
                  <span className="text-foreground">{inkName}</span>
                </>
              ) : null}
            </span>
          </span>
        </Link>
        <Link
          href="/login"
          aria-label="로그인"
          className={`flex size-11 shrink-0 items-center justify-center text-foreground ${focus}`}
        >
          <UserRound size={24} aria-hidden="true" />
        </Link>
      </div>
      <TopTabs />
    </header>
  );
}
