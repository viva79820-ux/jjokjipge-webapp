import { phoneConsultCounselorIds } from "@/lib/phone-consult-offer";

type IntroOnlyCharacter = {
  name: string;
  portrait: string;
  dutyLine: string;
  fieldTags: readonly string[];
  phoneConsultHref?: string;
};

export const introOnlyCharacters = {
  cheongnam: {
    name: "청남보살",
    portrait: "/images/ai-saju/cheongnam.png",
    dutyLine:
      "사주와 타로로 내 전반적인 운세와 궁합, 사업 고민을 함께 살펴봐요.",
    fieldTags: ["종합사주", "타로", "궁합", "사업운", "인생상담"],
    phoneConsultHref: `/consult/${phoneConsultCounselorIds.cheongnam}`,
  },
  dasibom: {
    name: "다시봄(재회천사)",
    portrait: "/images/ai-saju/dasibom.png",
    dutyLine:
      "이별이나 짝사랑으로 마음이 복잡할 때, 상대의 마음과 앞으로의 관계를 함께 살펴봐요.",
    fieldTags: ["연애", "이별", "재회", "짝사랑", "속마음"],
  },
} satisfies Record<string, IntroOnlyCharacter>;

export type IntroOnlyCharacterKey = keyof typeof introOnlyCharacters;

export function isIntroOnlyCharacterKey(
  key: string,
): key is IntroOnlyCharacterKey {
  return Object.hasOwn(introOnlyCharacters, key);
}
