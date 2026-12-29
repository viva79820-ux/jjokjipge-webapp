import Link from "next/link";
import { ftcBusinessInfoUrl, siteConfig } from "@/lib/site-config";

const linkFocus =
  "cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

export function SiteFooter() {
  const [brandName, inkName = ""] = siteConfig.name.split(" ");
  return (
    <footer
      data-site-footer
      className="hidden border-t border-border bg-surface desk:block"
    >
      <div className="mx-auto flex w-full max-w-[1200px] flex-wrap items-start justify-between gap-12 px-10 pt-10 pb-12">
        <div className="flex min-w-0 flex-1 basis-[520px] flex-col gap-2">
          <p className="text-price font-extrabold">
            <span className="text-brand">{brandName}</span>
            {inkName ? (
              <span className="text-foreground"> {inkName}</span>
            ) : null}
          </p>
          <p className="text-label text-muted">
            대구 동성로 사주·타로·작명 전문 · 1호점 · 2호점 · 3호점 · 5호점
          </p>
          <p className="mt-2 text-caption text-muted">
            상호 {siteConfig.business.name} · 대표{" "}
            {siteConfig.business.representative} · 사업자등록번호{" "}
            {siteConfig.business.registrationNumber} · 통신판매업 신고번호{" "}
            {siteConfig.business.mailOrderNumber}{" "}
            <a
              href={ftcBusinessInfoUrl(siteConfig.business.registrationNumber)}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-block whitespace-nowrap text-caption font-bold text-foreground underline underline-offset-2 ${linkFocus}`}
            >
              사업자정보 확인
            </a>
            <br />
            주소 {siteConfig.business.address} · 전화{" "}
            <a
              href={`tel:${siteConfig.phone.replace(/\D/g, "")}`}
              className={`inline-block whitespace-nowrap text-caption font-bold text-foreground underline underline-offset-2 ${linkFocus}`}
            >
              {siteConfig.phone}
            </a>
          </p>
        </div>
        <nav
          aria-label="약관과 안내"
          className="flex flex-wrap gap-6 text-label font-semibold"
        >
          <Link href="/terms" className={`text-foreground ${linkFocus}`}>
            이용약관
          </Link>
          <Link href="/privacy" className={`text-foreground ${linkFocus}`}>
            개인정보처리방침
          </Link>
          <Link
            href="/refund-policy"
            className={`text-foreground ${linkFocus}`}
          >
            민원·환불 처리방침
          </Link>
          <Link href="/notices" className={`text-muted ${linkFocus}`}>
            공지사항
          </Link>
          <Link href="/support" className={`text-muted ${linkFocus}`}>
            고객센터
          </Link>
        </nav>
      </div>
    </footer>
  );
}
