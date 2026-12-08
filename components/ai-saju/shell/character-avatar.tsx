import Image from "next/image";
import {
  introOnlyCharacters,
  isIntroOnlyCharacterKey,
  type IntroOnlyCharacterKey,
} from "@/components/ai-saju/characters/intro-only-characters";
import {
  aiSajuCharacterByKey,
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
  size,
  priority,
}: {
  characterKey: AiSajuProductCharacterKey | IntroOnlyCharacterKey;
  size: number;
  priority?: boolean;
}) {
  const portrait = isIntroOnlyCharacterKey(characterKey)
    ? {
        src: introOnlyCharacters[characterKey].portrait,
        alt: `${introOnlyCharacters[characterKey].name} 이미지`,
        objectPosition: "50% 25%",
      }
    : {
        src: characterImageSrc(characterKey, "square"),
        alt: aiSajuCharacterByKey[characterKey].alt,
        objectPosition: avatarPosition[characterKey],
        transform: characterAvatarScale(characterKey),
      };
  const { src, alt, ...imageStyle } = portrait;
  return (
    <span
      className="inline-flex shrink-0 overflow-hidden rounded-full bg-brand-soft"
      style={{ width: size, height: size }}
    >
      <Image
        src={src}
        alt={alt}
        width={size}
        height={size}
        priority={priority}
        className="size-full object-cover"
        style={imageStyle}
      />
    </span>
  );
}
