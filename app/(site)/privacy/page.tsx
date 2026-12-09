import { LegalDocument } from "@/components/legal/legal-document";
import { readLegalDocument } from "@/lib/legal/documents";
import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: `개인정보 처리방침 | ${siteConfig.name}`,
  description:
    "쪽집게천사 운세통이 개인정보를 처리하는 목적과 수집 항목, 보유 및 파기 기준을 안내합니다. 개인정보에 관한 이용자의 권리와 권리 행사 방법도 확인할 수 있습니다.",
  alternates: { canonical: "/privacy" },
};

export default function Page() {
  return <LegalDocument source={readLegalDocument("privacy-policy")} />;
}
