import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";
import { InquiryForm } from "@/components/support/inquiry-form";

export const metadata: Metadata = {
  title: `1:1 문의 | ${siteConfig.name}`,
  robots: { index: false, follow: false },
};
export default function Page() {
  return (
    <div data-pc-wide className="desk:min-w-0 desk:flex-1 desk:pt-14">
      <InquiryForm />
    </div>
  );
}
