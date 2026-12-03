import Link from "next/link";
import { Info } from "lucide-react";
import { AiSajuInputForm } from "@/components/ai-saju/input-form";
import { isAiSajuEnabled } from "@/lib/ai-saju/feature";
import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";

export const metadata: Metadata = { title: `AI 사주 | ${siteConfig.name}` };

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

export default function AiSajuPage() {
  if (!isAiSajuEnabled()) return <AiSajuInputForm />;
  return (
    <div
      data-ai-saju-panel="home"
      className="flex flex-col gap-4 px-4 py-5 @3xl/app:px-6"
    >
      <div className="flex flex-col gap-1.5">
        <p className="text-caption font-extrabold text-brand">AI 사주</p>
        <h1 className="text-display font-extrabold">
          내 사주, 무료로 먼저 보기
        </h1>
        <p className="text-body text-muted">
          생년월일만 넣으면 사주 네 기둥과 오행 풀이를 무료로 보여 드려요.
        </p>
      </div>
      <p className="flex gap-2 rounded-xl bg-brand-soft px-3.5 py-3 text-caption text-brand-deep">
        <Info size={18} aria-hidden="true" className="mt-px shrink-0" />
        <span>
          <strong className="font-bold">AI가 만든 가상 상담사입니다.</strong>{" "}
          사람 선생님 상담은{" "}
          <Link
            href="/consult"
            className={`cursor-pointer font-extrabold text-brand underline ${focus}`}
          >
            전화상담
          </Link>
          에서 받아요.
        </span>
      </p>
      <section
        aria-label="상품 카드 자리(다음 작업)"
        className="rounded-card border border-dashed border-border bg-surface px-4 py-8 text-center text-body text-muted"
      >
        상품 카드 자리(다음 작업)
      </section>
    </div>
  );
}
