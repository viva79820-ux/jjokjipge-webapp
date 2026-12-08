import { Suspense } from "react";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { CharacterIntro } from "@/components/ai-saju/characters/character-intro";
import {
  introOnlyCharacters,
  isIntroOnlyCharacterKey,
} from "@/components/ai-saju/characters/intro-only-characters";
import {
  aiSajuCharacterByKey,
  isAiSajuCharacterKey,
} from "@/components/ai-saju/shell/characters";
import { isAiSajuChatEnabled, isAiSajuEnabled } from "@/lib/ai-saju/feature";
import {
  getAiSajuProduct,
  type AiSajuProductCharacterKey,
} from "@/lib/ai-saju/product-detail";
import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";

const previewSlug: Record<AiSajuProductCharacterKey, string | null> = {
  mago: "newyear",
  seonnyeo: "love-marriage",
  todak: null,
  dosa: "traditional-saju",
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ key: string }>;
}): Promise<Metadata> {
  await connection();
  if (!isAiSajuEnabled()) return { title: `AI 사주 | ${siteConfig.name}` };
  const key = (await params).key;
  if (isIntroOnlyCharacterKey(key)) {
    return { title: `${introOnlyCharacters[key].name} | ${siteConfig.name}` };
  }
  if (key !== "dosa" && !isAiSajuCharacterKey(key)) notFound();
  return { title: `${aiSajuCharacterByKey[key].name} | ${siteConfig.name}` };
}

async function CharacterPage({ params }: { params: Promise<{ key: string }> }) {
  await connection();
  if (!isAiSajuEnabled()) redirect("/ai-saju");
  const key = (await params).key;
  const chatOpen = isAiSajuChatEnabled();
  if (isIntroOnlyCharacterKey(key)) {
    return (
      <CharacterIntro characterKey={key} product={null} chatOpen={chatOpen} />
    );
  }
  if (key !== "dosa" && !isAiSajuCharacterKey(key)) notFound();
  const slug = previewSlug[key];
  const product = slug ? await getAiSajuProduct(slug) : null;
  return (
    <CharacterIntro
      characterKey={key}
      product={product}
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
