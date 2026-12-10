import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { LookupForm } from "@/components/ai-saju/me/lookup-form";
import { usablePassLabel } from "@/components/ai-saju/me/me-text";
import { loadChatPassHistory } from "@/lib/ai-saju/chat/pass-history";
import { isAiSajuEnabled } from "@/lib/ai-saju/feature";
import { loadLatestMemberBirth } from "@/lib/ai-saju/latest-member-birth";
import { getSajuMemberOrders } from "@/lib/ai-saju/lookup-actions";
import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: `AI 사주 내 정보 | ${siteConfig.name}`,
  robots: { index: false, follow: false },
};

export default function AiSajuMePage() {
  if (!isAiSajuEnabled()) redirect("/ai-saju");
  return (
    <div
      data-ai-saju-panel="me"
      className="flex flex-col px-4 py-5 @3xl/app:px-6"
    >
      <Suspense
        fallback={
          <p role="status" className="text-body text-muted">
            주문을 불러오는 중이에요.
          </p>
        }
      >
        <OrderLookup />
      </Suspense>
    </div>
  );
}

async function OrderLookup() {
  await connection();
  const initialState = await getSajuMemberOrders();
  const member = initialState !== null;
  const [savedBirth, passLabel] = member
    ? await Promise.all([
        loadLatestMemberBirth(),
        loadChatPassHistory().then((history) =>
          history.kind === "list" ? usablePassLabel(history.items) : null,
        ),
      ])
    : [null, null];
  return (
    <LookupForm
      phone={siteConfig.phone}
      initialState={initialState}
      savedBirth={savedBirth}
      passLabel={passLabel}
    />
  );
}
