import { LegalDocument } from "@/components/legal/legal-document";
import { readLegalDocument } from "@/lib/legal/documents";
import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: `민원·환불 처리방침 | ${siteConfig.name}`,
  description:
    "쪽집게천사 운세통의 전화상담과 천사샵 상품에 적용되는 취소·환불 기준을 안내합니다. 환불을 요청하는 방법과 처리 절차, 민원이 해결되지 않을 때의 문의 방법을 확인하세요.",
  alternates: { canonical: "/refund-policy" },
};

export default function Page() {
  return <LegalDocument source={readLegalDocument("refund-policy")} />;
}
