import Image from "next/image";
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
  characterKey: AiSajuProductCharacterKey;
  size: number;
  priority?: boolean;
}) {
  const character = aiSajuCharacterByKey[characterKey];
  return (
    <span
      className="inline-flex shrink-0 overflow-hidden rounded-full bg-brand-soft"
      style={{ width: size, height: size }}
    >
      <Image
        src={characterImageSrc(characterKey, "square")}
        alt={character.alt}
        width={size}
        height={size}
        priority={priority}
        className="size-full object-cover"
        style={{
          objectPosition: avatarPosition[characterKey],
          transform: characterAvatarScale(characterKey),
        }}
      />
    </span>
  );
}
