import { cache, Suspense } from "react";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { CharacterIntro } from "@/components/ai-saju/characters/character-intro";
import {
  introOnlyCharacters,
  isIntroOnlyCharacterKey,
} from "@/components/ai-saju/characters/intro-only-characters";
import { aiSajuCharacterByKey } from "@/components/ai-saju/shell/characters";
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
import type { Metadata, ResolvingMetadata } from "next";

const previewSlug: Record<AiSajuProductCharacterKey, string | null> = {
  mago: "newyear",
  seonnyeo: "love-marriage",
  todak: null,
  dosa: "traditional-saju",
};

const loadCharacterNames = cache(getSajuCharacterNames);

export async function generateMetadata(
  { params }: { params: Promise<{ key: string }> },
  parent: ResolvingMetadata,
): Promise<Metadata> {
  await connection();
  if (!isAiSajuEnabled()) {
    return {
      title: `AI 사주 | ${siteConfig.name}`,
      robots: { index: false, follow: false },
    };
  }
  const key = (await params).key;
  if (!isSajuCharacterKey(key)) notFound();
  const names = await loadCharacterNames();
  const character = isIntroOnlyCharacterKey(key)
    ? introOnlyCharacters[key]
    : aiSajuCharacterByKey[key];
  const title = `${names[key]} | ${siteConfig.name}`;
  const description = `${names[key]} · AI 가상 상담사 · ${character.dutyLine}`;
  const url = `/ai-saju/characters/${key}`;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { ...(await parent).openGraph, title, description, url },
  };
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
