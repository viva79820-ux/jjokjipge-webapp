import Image from "next/image";
import {
  introOnlyCharacters,
  isIntroOnlyCharacterKey,
  type IntroOnlyCharacterKey,
} from "@/components/ai-saju/characters/intro-only-characters";
import {
  characterAvatarScale,
  characterImageSrc,
} from "@/components/ai-saju/shell/characters";
import type { AiSajuProductCharacterKey } from "@/lib/ai-saju/product-detail";

const avatarPosition: Record<AiSajuProductCharacterKey, string> = {
  mago: "50% 30%",
  seonnyeo: "50% 28%",
  todak: "50% 30%",
  dosa: "50% 18%",
};

export function CharacterAvatar({
  characterKey,
  characterName,
  size,
  priority,
  eager,
  sizes,
}: {
  characterKey: AiSajuProductCharacterKey | IntroOnlyCharacterKey;
  characterName: string;
  size: number;
  priority?: boolean;
  eager?: boolean;
  sizes?: string;
}) {
  const portrait = isIntroOnlyCharacterKey(characterKey)
    ? {
        src: introOnlyCharacters[characterKey].portrait,
        objectPosition: "50% 25%",
      }
    : {
        src: characterImageSrc(characterKey, "square"),
        objectPosition: avatarPosition[characterKey],
        transform: characterAvatarScale(characterKey),
      };
  const { src, ...imageStyle } = portrait;
  return (
    <span
      className="inline-flex shrink-0 overflow-hidden rounded-full bg-brand-soft"
      style={{ width: size, height: size }}
    >
      <Image
        src={src}
        alt={`${characterName} 이미지`}
        width={size}
        height={size}
        priority={priority}
        sizes={sizes}
        loading={eager ? "eager" : undefined}
        fetchPriority={eager ? "high" : undefined}
        className="size-full object-cover"
        style={imageStyle}
      />
    </span>
  );
}
