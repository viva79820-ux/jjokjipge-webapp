import { LegalDocument } from "@/components/legal/legal-document";
import { readLegalDocument } from "@/lib/legal/documents";
import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: `이용약관 | ${siteConfig.name}`,
  description:
    "쪽집게천사 운세통의 회원가입과 서비스 이용 조건을 안내합니다. 상담 예약, 상품 구매와 결제, 취소와 환불에 적용되는 규정과 이용자의 의무를 확인할 수 있습니다.",
  alternates: { canonical: "/terms" },
};

export default function Page() {
  return <LegalDocument source={readLegalDocument("terms-of-service")} />;
}
