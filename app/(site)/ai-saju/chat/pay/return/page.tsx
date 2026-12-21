import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ChatPassReturn } from "@/components/ai-saju/chat/chat-pass-return";
import { isAiSajuEnabled } from "@/lib/ai-saju/feature";
import {
  abandonSajuKcpOrder,
  type SajuKcpReturnQuery,
} from "@/lib/ai-saju/kcp-abandon";
import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: `대화 상담권 결제 확인 | ${siteConfig.name}`,
  robots: { index: false, follow: false },
};

type Props = { searchParams: Promise<SajuKcpReturnQuery> };

async function ChatPassReturnContent({ searchParams }: Props) {
  await abandonSajuKcpOrder("chat", await searchParams);
  return <ChatPassReturn />;
}

export default function ChatPassReturnPage({ searchParams }: Props) {
  if (!isAiSajuEnabled()) redirect("/ai-saju");
  return (
    <div className="flex flex-col gap-4 px-4 py-5 @3xl/app:px-6">
      <h1 className="text-title">대화 상담권 결제 확인</h1>
      <Suspense
        fallback={
          <p role="status" className="text-body text-muted">
            결제를 확인하고 있어요.
          </p>
        }
      >
        <ChatPassReturnContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
