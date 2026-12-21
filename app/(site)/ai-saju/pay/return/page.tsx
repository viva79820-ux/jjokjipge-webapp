import { Suspense } from "react";
import { redirect } from "next/navigation";
import { PaymentReturn } from "@/components/ai-saju/pay/payment-return";
import { isAiSajuEnabled } from "@/lib/ai-saju/feature";
import {
  abandonSajuKcpOrder,
  type SajuKcpReturnQuery,
} from "@/lib/ai-saju/kcp-abandon";
import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: `결제 확인 | ${siteConfig.name}`,
  robots: { index: false, follow: false },
};

type Props = { searchParams: Promise<SajuKcpReturnQuery> };

async function PaymentReturnContent({ searchParams }: Props) {
  await abandonSajuKcpOrder("report", await searchParams);
  return <PaymentReturn />;
}

export default function AiSajuPayReturnPage({ searchParams }: Props) {
  if (!isAiSajuEnabled()) redirect("/ai-saju");
  return (
    <Suspense
      fallback={
        <p className="px-4 py-5 text-body text-muted">
          결제를 확인하고 있어요.
        </p>
      }
    >
      <PaymentReturnContent searchParams={searchParams} />
    </Suspense>
  );
}
