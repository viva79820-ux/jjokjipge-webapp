import Image from "next/image";
import Link from "next/link";
import { CharacterIntroBackButton } from "@/components/ai-saju/characters/character-intro-back-button";
import {
  introOnlyCharacters,
  isIntroOnlyCharacterKey,
  type IntroOnlyCharacterKey,
} from "@/components/ai-saju/characters/intro-only-characters";
import { characterPreviewButton } from "@/components/ai-saju/characters/preview-button";
import { AiBadge } from "@/components/ai-saju/shell/ai-badge";
import {
  aiSajuCharacterByKey,
  characterImageSrc,
  isAiSajuCharacterKey,
} from "@/components/ai-saju/shell/characters";
import { Chip } from "@/components/ui/chip";
import { isSajuChatCharacterKey } from "@/lib/ai-saju/chat/character-key";
import type { AiSajuProductCharacterKey } from "@/lib/ai-saju/product-detail";
import type { TarotProduct } from "@/lib/ai-saju/tarot-products";
import { formatWon } from "@/lib/products/rules";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

// Keep the portrait near twice the app width on 3x screens.
const portraitSizes = [
  "(min-resolution: 3dppx) and (hover: hover) and (pointer: fine) min(calc(100vw * 2 / 3), 373px)",
  "(min-resolution: 3dppx) min(calc(100vw * 2 / 3), 683px)",
  "(hover: hover) and (pointer: fine) min(100vw, 560px)",
  "min(100vw, 1024px)",
].join(", ");

const virtualCounselorNote =
  "AI가 만든 가상 상담사예요. 사람 선생님이 아니에요.";

type CharacterIntroDetails = {
  dutyLine: string;
  fieldTags: readonly string[];
  signature?: string;
  phoneConsultHref?: string;
};

export function CharacterIntro({
  characterKey,
  characterName,
  product,
  tarotProduct,
  chatOpen,
}: {
  characterKey: AiSajuProductCharacterKey | IntroOnlyCharacterKey;
  characterName: string;
  product: { slug: string; displayName: string } | null;
  tarotProduct: TarotProduct | null;
  chatOpen: boolean;
}) {
  const isIntroOnly = isIntroOnlyCharacterKey(characterKey);
  const character: CharacterIntroDetails = isIntroOnly
    ? introOnlyCharacters[characterKey]
    : aiSajuCharacterByKey[characterKey];
  const portrait = isIntroOnly
    ? introOnlyCharacters[characterKey].portrait
    : characterImageSrc(characterKey, "tall");
  const preview = characterPreviewButton(product);
  const showChatLink =
    isAiSajuCharacterKey(characterKey) ||
    (chatOpen && isSajuChatCharacterKey(characterKey));

  return (
    <article>
      <div className="relative min-h-[calc(100dvh-var(--spacing-site-header)-7rem-env(safe-area-inset-bottom))]">
        <Image
          src={portrait}
          alt={`${characterName} 이미지`}
          fill
          loading="eager"
          fetchPriority="high"
          sizes={portraitSizes}
          className="object-cover"
          style={{ objectPosition: isIntroOnly ? "center 7%" : "center 18%" }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "linear-gradient(to top, var(--color-foreground) 0%, color-mix(in srgb, var(--color-foreground) 82%, transparent) 46%, transparent 72%)",
          }}
        />
        <CharacterIntroBackButton />
        <div className="relative z-10 flex min-h-[calc(100dvh-var(--spacing-site-header)-7rem-env(safe-area-inset-bottom))] flex-col justify-end gap-3.5 break-keep px-4 pt-18 pb-5 wrap-anywhere @3xl/app:px-6">
          <div className="flex flex-col gap-2">
            <p className="text-caption font-extrabold text-on-brand">
              AI 사주 · AI 가상 상담사
            </p>
            <h1 className="flex items-center gap-2 text-display font-extrabold text-on-brand">
              <span className="min-w-0 wrap-anywhere">{characterName}</span>
              <AiBadge />
            </h1>
            <p className="text-label text-on-brand-muted">
              {character.dutyLine} · {virtualCounselorNote}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {character.fieldTags.map((tag) => (
                <Chip key={tag}>{tag}</Chip>
              ))}
            </div>
            {character.signature ? (
              <p className="rounded-xl bg-brand-soft px-3.5 py-3 text-body text-brand-deep">
                {character.signature}
              </p>
            ) : null}
          </div>
          <div className="flex flex-col gap-2">
            {preview ? (
              <Link
                href={preview.href}
                className={`inline-flex min-h-13 w-full cursor-pointer items-center justify-center rounded-full bg-brand px-5 py-2 text-center text-body font-bold text-on-brand ${focus}`}
              >
                {preview.label}
              </Link>
            ) : null}
            {showChatLink ? (
              <Link
                href={`/ai-saju/chat/${characterKey}`}
                className={`inline-flex h-12 w-full cursor-pointer items-center justify-center rounded-full border border-brand bg-surface px-5 text-body font-bold text-brand ${focus}`}
              >
                {chatOpen ? "대화하기" : "대화 준비 중"}
              </Link>
            ) : null}
            {character.phoneConsultHref ? (
              <Link
                href={character.phoneConsultHref}
                className={`inline-flex min-h-12 w-full cursor-pointer items-center justify-center rounded-full border border-brand bg-surface px-4 py-2 text-center text-body font-bold text-brand ${focus}`}
              >
                청남 선생님 전화상담 보기
              </Link>
            ) : null}
          </div>
        </div>
      </div>
      {tarotProduct ? (
        <section
          aria-labelledby="character-tarot-product"
          className="m-4 rounded-card border border-border bg-surface p-3 wrap-anywhere @3xl/app:m-6 @3xl/app:p-4"
        >
          <h2 id="character-tarot-product" className="text-title font-bold">
            대표 상품
          </h2>
          <p className="mt-2 text-subtitle font-bold">{tarotProduct.name}</p>
          <p className="text-price font-extrabold text-pink">
            {formatWon(tarotProduct.price)}
          </p>
          <p className="mt-1 text-caption text-muted">
            배송 없는 상담 상품 · 무통장입금
          </p>
          <Link
            href={tarotProduct.href}
            className={`mt-3 inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-full border border-brand px-4 py-2 text-center text-label font-bold text-brand ${focus}`}
          >
            천사샵 상품 보기
          </Link>
        </section>
      ) : null}
    </article>
  );
}
