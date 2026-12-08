import Image from "next/image";
import Link from "next/link";
import { characterPreviewButton } from "@/components/ai-saju/characters/preview-button";
import { AiBadge } from "@/components/ai-saju/shell/ai-badge";
import {
  aiSajuCharacterByKey,
  characterImageSrc,
} from "@/components/ai-saju/shell/characters";
import { Chip } from "@/components/ui/chip";
import type { AiSajuProductCharacterKey } from "@/lib/ai-saju/product-detail";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

const virtualCounselorNote =
  "AI가 만든 가상 상담사예요. 사람 선생님이 아니에요.";

export function CharacterIntro({
  characterKey,
  product,
  chatOpen,
}: {
  characterKey: AiSajuProductCharacterKey;
  product: { slug: string; displayName: string } | null;
  chatOpen: boolean;
}) {
  const character = aiSajuCharacterByKey[characterKey];
  const preview = characterPreviewButton(product);

  return (
    <article className="relative min-h-[calc(100dvh-var(--spacing-site-header)-7rem-env(safe-area-inset-bottom))]">
      <Image
        src={characterImageSrc(characterKey, "tall")}
        alt={`${character.name} 캐릭터 이미지`}
        fill
        priority
        sizes="(min-width: 1024px) 560px, 100vw"
        className="object-cover"
        style={{ objectPosition: "center 18%" }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "linear-gradient(to top, var(--color-foreground) 0%, color-mix(in srgb, var(--color-foreground) 82%, transparent) 38%, transparent 72%)",
        }}
      />
      <div className="relative z-10 flex min-h-[calc(100dvh-var(--spacing-site-header)-7rem-env(safe-area-inset-bottom))] flex-col justify-end gap-3.5 break-keep px-4 py-5 wrap-anywhere @3xl/app:px-6">
        <div className="flex flex-col gap-2">
          <p className="text-caption font-extrabold text-on-brand">
            AI 사주 · AI 가상 상담사
          </p>
          <h1 className="flex items-center gap-2 text-display font-extrabold text-on-brand">
            {character.name}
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
          {"signature" in character ? (
            <p className="rounded-xl bg-brand-soft px-3.5 py-3 text-body text-brand-deep">
              {character.signature}
            </p>
          ) : null}
        </div>
        <div className="flex flex-col gap-2">
          {preview ? (
            <Link
              href={preview.href}
              className={`inline-flex h-13 w-full cursor-pointer items-center justify-center rounded-full bg-brand px-5 text-body font-bold text-on-brand ${focus}`}
            >
              {preview.label}
            </Link>
          ) : null}
          {characterKey !== "dosa" ? (
            <Link
              href={`/ai-saju/chat/${characterKey}`}
              className={`inline-flex h-12 w-full cursor-pointer items-center justify-center rounded-full border border-brand bg-surface px-5 text-body font-bold text-brand ${focus}`}
            >
              {chatOpen ? "대화하기" : "대화 준비 중"}
            </Link>
          ) : null}
        </div>
      </div>
    </article>
  );
}
