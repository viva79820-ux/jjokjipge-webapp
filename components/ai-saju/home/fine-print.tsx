import Link from "next/link";
import { siteConfig } from "@/lib/site-config";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

const legalLink = `inline-flex min-h-11 cursor-pointer items-center font-semibold ${focus}`;

export function AiSajuFinePrint() {
  const business = siteConfig.business;
  return (
    <footer className="flex flex-col gap-1 border-t border-border pt-4 text-fine text-muted">
      <p>AI 풀이는 참고용이며 전화상담을 대체하지 않습니다.</p>
      <p className="wrap-anywhere">
        판매 {business.name} · 대표 {business.representative} · 사업자등록번호{" "}
        {business.registrationNumber}
      </p>
      <p className="wrap-anywhere">
        통신판매업 신고번호 {business.mailOrderNumber} · {business.address}
      </p>
      <nav aria-label="법적 고지" className="flex flex-wrap gap-x-3">
        <Link href="/terms" className={legalLink}>
          이용약관
        </Link>
        <Link href="/privacy" className={legalLink}>
          개인정보처리방침
        </Link>
        <Link href="/refund-policy" className={legalLink}>
          민원·환불 처리방침
        </Link>
      </nav>
    </footer>
  );
}
