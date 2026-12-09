import type { AiSajuProductCharacterKey } from "@/lib/ai-saju/product-detail";

export type AiSajuCharacterKey = "mago" | "seonnyeo" | "todak";

const characterKeys = ["mago", "seonnyeo", "todak"] as const;

export function isAiSajuCharacterKey(
  value: string,
): value is AiSajuCharacterKey {
  return characterKeys.some((key) => key === value);
}

export function characterAvatarScale(key: AiSajuProductCharacterKey) {
  return key === "seonnyeo" ? "scale(1.15)" : undefined;
}

export type AiSajuCharacter = {
  key: AiSajuCharacterKey;
  name: string;
  alt: string;
  role: string;
  cardRole: string;
  tags: readonly string[];
  chatTopics: readonly [string, string];
  voice: string;
  productVoice?: string;
  productNote?: string;
  dutyLine: string;
  fieldTags: readonly string[];
  signature: string;
};

// 풀이, 대화, 상담사 소개에서 쓰는 문구다.
export const aiSajuCharacterByKey: Record<
  AiSajuCharacterKey,
  AiSajuCharacter
> & {
  dosa: Pick<
    AiSajuCharacter,
    "name" | "alt" | "cardRole" | "dutyLine" | "fieldTags"
  >;
} = {
  mago: {
    key: "mago",
    name: "마고할머니",
    alt: "마고할머니 이미지",
    role: "신년운세 결과지 · 대화 · AI가 만든 가상 상담사예요. 사람 선생님이 아니에요.",
    cardRole: "신년운세 · AI 가상 상담사",
    tags: ["인생총운", "신년운세", "가족운"],
    chatTopics: ["인생총운", "신년운세·가족운"],
    voice:
      "아이고 야야, 결론부터 말해 주꾸마. 서두르지 말고 내 말 한번 들어 봐라.",
    productVoice:
      "2027년 니 한 해가 우째 흘러가는지, 결론부터 달마다 짚어 주꾸마.",
    dutyLine: "신년운세 결과지 · 대화",
    fieldTags: ["인생총운", "신년운세", "가족운"],
    signature:
      "“아이고 야야, 결론부터 말해 주꾸마. 서두르지 말고 내 말 한번 들어 봐라.”",
  },
  seonnyeo: {
    key: "seonnyeo",
    name: "선녀보살",
    alt: "선녀보살 이미지",
    role: "연애·결혼 결과지 · 대화 · AI가 만든 가상 상담사예요. 사람 선생님이 아니에요.",
    cardRole: "연애·결혼 · AI 가상 상담사",
    tags: ["연애", "궁합", "재회"],
    chatTopics: ["연애·궁합", "재회"],
    voice: "두 분은 물과 나무처럼 서로를 키우는 사이예요.",
    productVoice:
      "인연은 물길처럼 때가 있어요. 어떤 사람과, 언제 이어지는지 차분히 살펴 드릴게요.",
    dutyLine: "연애·결혼 결과지 · 대화",
    fieldTags: ["연애", "궁합", "재회"],
    signature: "“두 분은 물과 나무처럼 서로를 키우는 사이예요.”",
  },
  todak: {
    key: "todak",
    name: "토닥이(마음천사)",
    alt: "토닥이(마음천사) 이미지",
    role: "대화 전용 · AI가 만든 가상 상담사예요. 사람 선생님이 아니에요.",
    cardRole: "대화 전용 · 고민 상담과 마음 위로",
    tags: ["마음 위로", "인간관계", "직장 고민", "일상 타로"],
    chatTopics: ["마음 위로·인간관계", "직장·일상 고민"],
    voice: "많이 힘들었죠? 괜찮아요! 제가 다 들어 드릴게요.",
    productNote:
      "첫 질문은 결론 한 줄까지 무료예요. 세 상담사 모두 대화 탭에서 만날 수 있어요.",
    dutyLine: "대화 전용",
    fieldTags: ["마음 위로", "인간관계", "직장 고민", "일상 타로"],
    signature: "“많이 힘들었죠? 괜찮아요! 제가 다 들어 드릴게요.”",
  },
  dosa: {
    name: "쪽집게도사",
    alt: "쪽집게도사 이미지",
    cardRole: "정통 종합사주 · AI 가상 상담사",
    dutyLine: "정통 종합사주 결과지",
    fieldTags: ["정통사주", "사업운", "재물운", "직업운", "문서운"],
  },
};

export const aiSajuCharacters = [
  aiSajuCharacterByKey.mago,
  aiSajuCharacterByKey.seonnyeo,
  aiSajuCharacterByKey.todak,
];

export function characterImageSrc(
  key: AiSajuProductCharacterKey,
  shape: "square" | "tall",
) {
  if (key === "dosa") return "/images/ai-saju/dosa.webp";
  return `/images/ai-saju/${key}-${shape}.webp`;
}
