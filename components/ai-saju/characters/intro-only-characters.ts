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
    dutyLine: "사주로 일과 가족, 관계, 궁합, 사업 고민을 두루 살펴봐요.",
    fieldTags: ["종합사주", "일", "가족", "관계", "궁합", "사업운"],
    phoneConsultHref: `/consult/${phoneConsultCounselorIds.cheongnam}`,
  },
  dasibom: {
    name: "다시봄(재회천사)",
    portrait: "/images/ai-saju/dasibom.png",
    dutyLine:
      "이별이나 짝사랑으로 마음이 복잡할 때, 오간 말과 관계를 함께 돌아봐요.",
    fieldTags: ["연애", "이별", "재회", "짝사랑"],
  },
} satisfies Record<string, IntroOnlyCharacter>;

export type IntroOnlyCharacterKey = keyof typeof introOnlyCharacters;

export function isIntroOnlyCharacterKey(
  key: string,
): key is IntroOnlyCharacterKey {
  return Object.hasOwn(introOnlyCharacters, key);
}
