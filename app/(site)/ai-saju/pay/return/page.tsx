import { Suspense } from "react";
import { redirect } from "next/navigation";
import { PaymentReturn } from "@/components/ai-saju/pay/payment-return";
import { isAiSajuEnabled } from "@/lib/ai-saju/feature";
import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: `결제 확인 | ${siteConfig.name}`,
  robots: { index: false, follow: false },
};

export default function AiSajuPayReturnPage() {
  if (!isAiSajuEnabled()) redirect("/ai-saju");
  return (
    <Suspense
      fallback={
        <p className="px-4 py-5 text-body text-muted">
          결제를 확인하고 있어요.
        </p>
      }
    >
      <PaymentReturn />
    </Suspense>
  );
}
