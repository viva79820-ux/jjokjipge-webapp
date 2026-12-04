import { redirect } from "next/navigation";
import { LookupForm } from "@/components/ai-saju/me/lookup-form";
import { isAiSajuEnabled } from "@/lib/ai-saju/feature";
import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: `AI 사주 내 정보 | ${siteConfig.name}`,
};

export default function AiSajuMePage() {
  if (!isAiSajuEnabled()) redirect("/ai-saju");
  return (
    <div
      data-ai-saju-panel="me"
      className="flex flex-col px-4 py-5 @3xl/app:px-6"
    >
      <LookupForm phone={siteConfig.phone} />
    </div>
  );
}
