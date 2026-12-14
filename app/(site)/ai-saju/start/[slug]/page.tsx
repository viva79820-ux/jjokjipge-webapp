import { Suspense } from "react";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { StartFlow } from "@/components/ai-saju/start/start-flow";
import { getSajuCharacterNames } from "@/lib/ai-saju/character-names";
import { isAiSajuEnabled } from "@/lib/ai-saju/feature";
import { loadLatestMemberBirth } from "@/lib/ai-saju/latest-member-birth";
import { getAiSajuProduct } from "@/lib/ai-saju/product-detail";
import { getConfirmedUser } from "@/lib/member-auth/session";
import { siteConfig } from "@/lib/site-config";
import type { Metadata, ResolvingMetadata } from "next";

export async function generateMetadata(
  { params }: { params: Promise<{ slug: string }> },
  parent: ResolvingMetadata,
): Promise<Metadata> {
  await connection();
  if (!isAiSajuEnabled()) {
    return {
      title: `AI 사주 | ${siteConfig.name}`,
      robots: { index: false, follow: false },
    };
  }
  const product = await getAiSajuProduct((await params).slug);
  if (!product) notFound();
  const names = await getSajuCharacterNames();
  const summary = product.summary.trim().replace(/\s+/g, " ");
  const intro =
    summary.length > 100 ? `${summary.slice(0, 99).trimEnd()}…` : summary;
  const title = `${product.displayName} | ${siteConfig.name}`;
  const description = `${names[product.characterKey]} · ${intro || "정보 입력 · 무료 미리보기"}`;
  const url = `/ai-saju/start/${product.slug}`;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { ...(await parent).openGraph, title, description, url },
  };
}

async function StartPage({ params }: { params: Promise<{ slug: string }> }) {
  await connection();
  if (!isAiSajuEnabled()) redirect("/ai-saju");
  const product = await getAiSajuProduct((await params).slug);
  if (!product) notFound();
  const [names, savedBirth, member] = await Promise.all([
    getSajuCharacterNames(),
    loadLatestMemberBirth(),
    getConfirmedUser(),
  ]);
  return (
    <StartFlow
      product={product}
      characterName={names[product.characterKey]}
      savedBirth={savedBirth}
      memberEmail={member.status === "ok" ? member.email : ""}
    />
  );
}

export default function Page(props: { params: Promise<{ slug: string }> }) {
  return (
    <Suspense
      fallback={
        <p className="px-4 py-5 text-body text-muted">
          상품을 확인하고 있어요.
        </p>
      }
    >
      <StartPage {...props} />
    </Suspense>
  );
}
