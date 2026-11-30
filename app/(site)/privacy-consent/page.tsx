import Link from "next/link";
import { LegalDocument } from "@/components/legal/legal-document";
import { readLegalDocument } from "@/lib/legal/documents";
import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: `개인정보 수집·이용 동의 | ${siteConfig.name}`,
};

export default function Page() {
  return (
    <>
      <LegalDocument source={readLegalDocument("privacy-consent-signup")} />
      <p className="mx-4 mt-4 mb-8 text-body @3xl/app:mx-6">
        <Link
          href="/privacy"
          className="inline-flex min-h-11 cursor-pointer items-center font-bold text-brand underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          개인정보처리방침
        </Link>
      </p>
    </>
  );
}
