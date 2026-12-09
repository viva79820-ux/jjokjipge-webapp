import { cache, Suspense } from "react";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { CharacterIntro } from "@/components/ai-saju/characters/character-intro";
import { isIntroOnlyCharacterKey } from "@/components/ai-saju/characters/intro-only-characters";
import {
  getSajuCharacterNames,
  isSajuCharacterKey,
} from "@/lib/ai-saju/character-names";
import { isAiSajuChatEnabled, isAiSajuEnabled } from "@/lib/ai-saju/feature";
import {
  getAiSajuProduct,
  type AiSajuProductCharacterKey,
} from "@/lib/ai-saju/product-detail";
import { getTarotProduct } from "@/lib/ai-saju/tarot-products";
import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";

const previewSlug: Record<AiSajuProductCharacterKey, string | null> = {
  mago: "newyear",
  seonnyeo: "love-marriage",
  todak: null,
  dosa: "traditional-saju",
};

const loadCharacterNames = cache(getSajuCharacterNames);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ key: string }>;
}): Promise<Metadata> {
  await connection();
  if (!isAiSajuEnabled()) return { title: `AI 사주 | ${siteConfig.name}` };
  const key = (await params).key;
  if (!isSajuCharacterKey(key)) notFound();
  const names = await loadCharacterNames();
  return { title: `${names[key]} | ${siteConfig.name}` };
}

async function CharacterPage({ params }: { params: Promise<{ key: string }> }) {
  await connection();
  if (!isAiSajuEnabled()) redirect("/ai-saju");
  const key = (await params).key;
  const chatOpen = isAiSajuChatEnabled();
  if (!isSajuCharacterKey(key)) notFound();
  const slug = isIntroOnlyCharacterKey(key) ? null : previewSlug[key];
  const [product, names, tarotProduct] = await Promise.all([
    slug ? getAiSajuProduct(slug) : null,
    loadCharacterNames(),
    getTarotProduct(key),
  ]);
  return (
    <CharacterIntro
      characterKey={key}
      characterName={names[key]}
      product={product}
      tarotProduct={tarotProduct}
      chatOpen={chatOpen}
    />
  );
}

export default function Page(props: { params: Promise<{ key: string }> }) {
  return (
    <Suspense
      fallback={
        <p className="px-4 py-5 text-body text-muted">
          상담사를 확인하고 있어요.
        </p>
      }
    >
      <CharacterPage {...props} />
    </Suspense>
  );
}
