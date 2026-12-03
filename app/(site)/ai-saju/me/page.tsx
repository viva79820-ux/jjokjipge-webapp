import { redirect } from "next/navigation";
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
      className="flex flex-col gap-4 px-4 py-5 @3xl/app:px-6"
    >
      <div className="flex flex-col gap-1">
        <p className="text-caption font-extrabold text-brand">내 정보</p>
        <h1 className="text-display font-extrabold">결과지 다시 보기</h1>
        <p className="text-label text-muted">
          결제할 때 입력한 이름과 휴대폰 번호로 찾아요.
        </p>
      </div>
      <section
        aria-label="다음 작업"
        className="rounded-card border border-dashed border-border bg-surface px-4 py-8 text-center text-body text-muted"
      >
        다음 작업
      </section>
    </div>
  );
}
