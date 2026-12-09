import Image from "next/image";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { introOnlyCharacters } from "@/components/ai-saju/characters/intro-only-characters";
import { AiBadge } from "@/components/ai-saju/shell/ai-badge";
import { CharacterAvatar } from "@/components/ai-saju/shell/character-avatar";
import { aiSajuCharacterByKey } from "@/components/ai-saju/shell/characters";
import type { SajuCharacterKey } from "@/lib/ai-saju/character-names";
import type { TarotProduct } from "@/lib/ai-saju/tarot-products";
import { sharpPhotoSizes } from "@/lib/images";
import { formatWon } from "@/lib/products/rules";

const directoryAvatarSizes = `(min-resolution: 3dppx) 32px, ${sharpPhotoSizes(48, 96)}`;

const counselors = [
  aiSajuCharacterByKey.mago,
  { key: "cheongnam", ...introOnlyCharacters.cheongnam },
  { key: "dosa", ...aiSajuCharacterByKey.dosa },
  aiSajuCharacterByKey.todak,
  { key: "dasibom", ...introOnlyCharacters.dasibom },
] as const;

export function CounselorDirectory({
  characterNames,
  tarotProducts,
}: {
  characterNames: Record<SajuCharacterKey, string>;
  tarotProducts: Partial<Record<SajuCharacterKey, TarotProduct | null>>;
}) {
  return (
    <section aria-labelledby="ai-counselor-directory-title">
      <h2
        id="ai-counselor-directory-title"
        className="mb-3 text-title font-bold"
      >
        AI 상담사 둘러보기
      </h2>
      <ul className="grid gap-2 @3xl/app:grid-cols-2">
        {counselors.map((counselor) => {
          const tarotProduct = tarotProducts[counselor.key];
          return (
            <li key={counselor.key} className="min-w-0">
              <Link
                href={`/ai-saju/characters/${counselor.key}`}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-card border border-border bg-surface p-3 hover:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                {"portrait" in counselor ? (
                  <Image
                    src={counselor.portrait}
                    alt={`${characterNames[counselor.key]} 이미지`}
                    width={48}
                    height={48}
                    sizes={directoryAvatarSizes}
                    className="size-12 shrink-0 rounded-full bg-brand-soft object-cover object-top"
                  />
                ) : (
                  <CharacterAvatar
                    characterKey={counselor.key}
                    characterName={characterNames[counselor.key]}
                    size={48}
                    sizes={directoryAvatarSizes}
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="min-w-0 text-label font-bold wrap-anywhere">
                      {characterNames[counselor.key]}
                    </span>
                    <AiBadge />
                  </div>
                  <p className="text-caption text-muted">
                    {counselor.fieldTags.join(" · ")}
                  </p>
                  {tarotProduct ? (
                    <p className="mt-1 text-caption font-bold wrap-anywhere">
                      {tarotProduct.name}{" "}
                      <span className="text-pink">
                        {formatWon(tarotProduct.price)}
                      </span>
                    </p>
                  ) : null}
                </div>
                <ChevronRight
                  size={18}
                  aria-hidden="true"
                  className="shrink-0 text-muted"
                />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
