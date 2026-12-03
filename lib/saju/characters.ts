import type { ElementCounts, ElementName, Pillar } from "./types";

export type YinYang = "yin" | "yang";

export type CharacterInfo = {
  hangul: string;
  element: ElementName;
  yinYang: YinYang;
};

export const STEM_LIST = [
  "甲",
  "乙",
  "丙",
  "丁",
  "戊",
  "己",
  "庚",
  "辛",
  "壬",
  "癸",
] as const;

export const BRANCH_LIST = [
  "子",
  "丑",
  "寅",
  "卯",
  "辰",
  "巳",
  "午",
  "未",
  "申",
  "酉",
  "戌",
  "亥",
] as const;

const STEM_INFO: Record<(typeof STEM_LIST)[number], CharacterInfo> = {
  甲: { hangul: "갑", element: "wood", yinYang: "yang" },
  乙: { hangul: "을", element: "wood", yinYang: "yin" },
  丙: { hangul: "병", element: "fire", yinYang: "yang" },
  丁: { hangul: "정", element: "fire", yinYang: "yin" },
  戊: { hangul: "무", element: "earth", yinYang: "yang" },
  己: { hangul: "기", element: "earth", yinYang: "yin" },
  庚: { hangul: "경", element: "metal", yinYang: "yang" },
  辛: { hangul: "신", element: "metal", yinYang: "yin" },
  壬: { hangul: "임", element: "water", yinYang: "yang" },
  癸: { hangul: "계", element: "water", yinYang: "yin" },
};

const BRANCH_INFO: Record<(typeof BRANCH_LIST)[number], CharacterInfo> = {
  子: { hangul: "자", element: "water", yinYang: "yang" },
  丑: { hangul: "축", element: "earth", yinYang: "yin" },
  寅: { hangul: "인", element: "wood", yinYang: "yang" },
  卯: { hangul: "묘", element: "wood", yinYang: "yin" },
  辰: { hangul: "진", element: "earth", yinYang: "yang" },
  巳: { hangul: "사", element: "fire", yinYang: "yin" },
  午: { hangul: "오", element: "fire", yinYang: "yang" },
  未: { hangul: "미", element: "earth", yinYang: "yin" },
  申: { hangul: "신", element: "metal", yinYang: "yang" },
  酉: { hangul: "유", element: "metal", yinYang: "yin" },
  戌: { hangul: "술", element: "earth", yinYang: "yang" },
  亥: { hangul: "해", element: "water", yinYang: "yin" },
};

function isStem(value: string): value is (typeof STEM_LIST)[number] {
  return (STEM_LIST as readonly string[]).includes(value);
}

function isBranch(value: string): value is (typeof BRANCH_LIST)[number] {
  return (BRANCH_LIST as readonly string[]).includes(value);
}

export function stemInfo(stem: string): CharacterInfo | null {
  if (!isStem(stem)) return null;
  return STEM_INFO[stem];
}

export function branchInfo(branch: string): CharacterInfo | null {
  if (!isBranch(branch)) return null;
  return BRANCH_INFO[branch];
}

export function countElements(pillars: Pillar[]): ElementCounts {
  const elements: ElementCounts = {
    wood: 0,
    fire: 0,
    earth: 0,
    metal: 0,
    water: 0,
  };
  for (const pillar of pillars) {
    const stem = stemInfo(pillar.stem);
    const branch = branchInfo(pillar.branch);
    if (!stem || !branch) {
      throw new Error("Unknown pillar character");
    }
    elements[stem.element] += 1;
    elements[branch.element] += 1;
  }
  return elements;
}
