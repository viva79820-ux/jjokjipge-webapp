import Image from "next/image";
import Link from "next/link";
import { ftcBusinessInfoUrl, siteConfig } from "@/lib/site-config";

export function HomeFooter() {
  return (
    <footer
      data-home-footer
      className="flex flex-col gap-1.5 border-t border-border pt-5 text-fine text-muted desk:hidden"
    >
      <div className="flex items-center gap-1.5 text-label font-extrabold text-foreground">
        <Image
          src="/images/brand/logo-angel-mark.png"
          alt=""
          width={592}
          height={450}
          className="h-[26px] w-auto"
        />
        <span className="min-w-0 wrap-anywhere">{siteConfig.name}</span>
      </div>
      <p className="wrap-anywhere">
        대구 동성로 사주·타로·작명 전문 · 1호점 · 2호점 · 3호점 · 5호점
      </p>
      <nav
        aria-label="법적 고지"
        className="flex flex-wrap items-center gap-x-3"
      >
        <Link
          href="/terms"
          className="inline-flex min-h-11 min-w-11 cursor-pointer items-center font-bold text-foreground"
        >
          <span className="underline underline-offset-2">이용약관</span>
        </Link>
        <Link
          href="/privacy"
          className="inline-flex min-h-11 min-w-11 cursor-pointer items-center font-bold text-brand"
        >
          <span className="underline underline-offset-2">개인정보처리방침</span>
        </Link>
        <Link
          href="/refund-policy"
          className="inline-flex min-h-11 min-w-11 cursor-pointer items-center font-bold text-foreground"
        >
          <span className="underline underline-offset-2">
            민원·환불 처리방침
          </span>
        </Link>
      </nav>
      <p className="wrap-anywhere">
        상호 {siteConfig.business.name} · 대표{" "}
        {siteConfig.business.representative} · 사업자등록번호{" "}
        {siteConfig.business.registrationNumber} · 통신판매업 신고번호{" "}
        {siteConfig.business.mailOrderNumber}{" "}
        <a
          href={ftcBusinessInfoUrl(siteConfig.business.registrationNumber)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 min-w-11 cursor-pointer items-center whitespace-nowrap font-bold text-foreground"
        >
          <span className="whitespace-nowrap underline underline-offset-2">
            사업자정보 확인
          </span>
        </a>
      </p>
      <p className="wrap-anywhere">
        주소 {siteConfig.business.address} · 전화{" "}
        <a
          href={`tel:${siteConfig.phone.replace(/\D/g, "")}`}
          className="inline-flex min-h-11 min-w-11 cursor-pointer items-center font-bold text-foreground"
        >
          <span className="whitespace-nowrap underline underline-offset-2">
            {siteConfig.phone}
          </span>
        </a>
      </p>
    </footer>
  );
}
