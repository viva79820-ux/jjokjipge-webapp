import Link from "next/link";
import { Info } from "lucide-react";
import { AiSajuComingSoon } from "@/components/ai-saju/coming-soon";
import { CounselorDirectory } from "@/components/ai-saju/home/counselor-directory";
import { AiSajuFinePrint } from "@/components/ai-saju/home/fine-print";
import { ProductCard } from "@/components/ai-saju/home/product-card";
import { ReportLink } from "@/components/ai-saju/home/report-link";
import { TodakCard } from "@/components/ai-saju/home/todak-card";
import { getSajuCharacterNames } from "@/lib/ai-saju/character-names";
import { isAiSajuEnabled } from "@/lib/ai-saju/feature";
import { getAiSajuProducts } from "@/lib/ai-saju/products";
import { getTarotProducts } from "@/lib/ai-saju/tarot-products";
import { siteConfig } from "@/lib/site-config";
import type { Metadata, ResolvingMetadata } from "next";

export async function generateMetadata(
  _props: unknown,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  const title = `AI 사주 | ${siteConfig.name}`;
  if (!isAiSajuEnabled()) {
    return {
      title,
      robots: { index: false, follow: false },
    };
  }
  const description =
    "생년월일만 넣으면 사주 네 기둥과 오행 풀이를 무료로 보여 드려요.";
  const url = "/ai-saju";
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { ...(await parent).openGraph, title, description, url },
  };
}

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

export default async function AiSajuPage() {
  if (!isAiSajuEnabled()) return <AiSajuComingSoon />;
  const [products, characterNames, tarotProducts] = await Promise.all([
    getAiSajuProducts(),
    getSajuCharacterNames(),
    getTarotProducts(),
  ]);
  return (
    <div
      data-ai-saju-panel="home"
      data-pc-wide
      className="flex flex-col gap-4 px-4 py-5 pc:gap-4.5 pc:px-6 pc:py-7 @3xl/app:px-6 desk:mx-auto desk:box-content desk:max-w-[1200px] desk:gap-10 desk:px-10 desk:pt-10 desk:pb-16"
    >
      <div data-ai-home-heading="" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <p className="text-caption font-extrabold text-brand">AI 사주</p>
          <h1 className="text-display font-extrabold">
            내 사주, 무료로 먼저 보기
          </h1>
          <h2 id="ai-saju-products" className="text-body text-muted">
            생년월일만 넣으면 사주 네 기둥과 오행 풀이를 무료로 보여 드려요.
          </h2>
        </div>
        <p
          data-ai-home-note=""
          className="flex gap-2 rounded-xl bg-brand-soft px-3.5 py-3 text-caption text-brand-deep pc:px-4"
        >
          <Info size={18} aria-hidden="true" className="mt-px shrink-0" />
          <span>
            <strong className="font-bold">AI가 만든 가상 상담사입니다.</strong>{" "}
            사람 선생님 상담은{" "}
            <Link
              href="/consult"
              className={`cursor-pointer font-extrabold text-brand underline hover:text-brand-deep ${focus}`}
            >
              전화상담
            </Link>
            에서 받아요.
          </span>
        </p>
      </div>
      {products.length === 0 ? (
        <p
          data-ai-saju-empty
          className="rounded-card border border-border bg-surface px-4 py-8 text-center text-body text-muted"
        >
          지금 준비 중인 풀이예요
        </p>
      ) : (
        <section
          aria-labelledby="ai-saju-products"
          data-ai-saju-products=""
          className="flex flex-col gap-4 pc:gap-4.5 desk:grid desk:grid-cols-2 desk:gap-6"
        >
          {products.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              characterName={characterNames[product.characterKey]}
            />
          ))}
        </section>
      )}
      <TodakCard characterName={characterNames.todak} />
      <CounselorDirectory
        characterNames={characterNames}
        tarotProducts={tarotProducts}
      />
      <ReportLink />
      <AiSajuFinePrint />
    </div>
  );
}
