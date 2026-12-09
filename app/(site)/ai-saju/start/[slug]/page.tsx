import { Suspense } from "react";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { StartFlow } from "@/components/ai-saju/start/start-flow";
import { getSajuCharacterNames } from "@/lib/ai-saju/character-names";
import { isAiSajuEnabled } from "@/lib/ai-saju/feature";
import { getAiSajuProduct } from "@/lib/ai-saju/product-detail";
import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  await connection();
  if (!isAiSajuEnabled()) return { title: `AI 사주 | ${siteConfig.name}` };
  const product = await getAiSajuProduct((await params).slug);
  if (!product) notFound();
  return { title: `${product.displayName} | ${siteConfig.name}` };
}

async function StartPage({ params }: { params: Promise<{ slug: string }> }) {
  await connection();
  if (!isAiSajuEnabled()) redirect("/ai-saju");
  const product = await getAiSajuProduct((await params).slug);
  if (!product) notFound();
  const names = await getSajuCharacterNames();
  return (
    <StartFlow product={product} characterName={names[product.characterKey]} />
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
