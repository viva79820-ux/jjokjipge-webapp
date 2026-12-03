import { BRANCH_LIST, STEM_LIST, branchInfo, stemInfo } from "./characters";
import type { ElementName, Pillar, SajuChart } from "./types";

export type TenGod =
  | "비견"
  | "겁재"
  | "식신"
  | "상관"
  | "편재"
  | "정재"
  | "편관"
  | "정관"
  | "편인"
  | "정인";

export type PillarTenGods = {
  stem: TenGod | "일간";
  branch: TenGod;
};

export type ChartTenGods = {
  year: PillarTenGods;
  month: PillarTenGods;
  day: PillarTenGods;
  hour: PillarTenGods | null;
};

export type TenGroupCounts = {
  비겁: number;
  식상: number;
  재성: number;
  관성: number;
  인성: number;
};

// 지지 본기. 지장간 전체는 쓰지 않는다.
export const BRANCH_MAIN_STEM = {
  子: "癸",
  丑: "己",
  寅: "甲",
  卯: "乙",
  辰: "戊",
  巳: "丙",
  午: "丁",
  未: "己",
  申: "庚",
  酉: "辛",
  戌: "戊",
  亥: "壬",
} as const satisfies Record<
  (typeof BRANCH_LIST)[number],
  (typeof STEM_LIST)[number]
>;

const ELEMENT_CYCLE: ElementName[] = [
  "wood",
  "fire",
  "earth",
  "metal",
  "water",
];

// 0 같은 오행, 1 일간이 생함, 2 일간이 극함, 3 일간을 극함, 4 일간을 생함.
const SAME_POLARITY: TenGod[] = ["비견", "식신", "편재", "편관", "편인"];
const DIFFERENT_POLARITY: TenGod[] = ["겁재", "상관", "정재", "정관", "정인"];

const GROUP_OF: Record<TenGod, keyof TenGroupCounts> = {
  비견: "비겁",
  겁재: "비겁",
  식신: "식상",
  상관: "식상",
  편재: "재성",
  정재: "재성",
  편관: "관성",
  정관: "관성",
  편인: "인성",
  정인: "인성",
};

function elementStep(from: ElementName, to: ElementName) {
  const start = ELEMENT_CYCLE.indexOf(from);
  const end = ELEMENT_CYCLE.indexOf(to);
  return (end - start + ELEMENT_CYCLE.length) % ELEMENT_CYCLE.length;
}

export function tenGodOfStem(
  dayStem: string,
  otherStem: string,
): TenGod | null {
  const day = stemInfo(dayStem);
  const other = stemInfo(otherStem);
  if (!day || !other) return null;
  const table =
    day.yinYang === other.yinYang ? SAME_POLARITY : DIFFERENT_POLARITY;
  return table[elementStep(day.element, other.element)];
}

export function tenGodOfBranch(dayStem: string, branch: string): TenGod | null {
  if (!branchInfo(branch)) return null;
  const main = BRANCH_MAIN_STEM[branch as keyof typeof BRANCH_MAIN_STEM];
  return tenGodOfStem(dayStem, main);
}

function pillarTenGods(
  dayStem: string,
  pillar: Pillar,
  isDayStem: boolean,
): PillarTenGods | null {
  const branch = tenGodOfBranch(dayStem, pillar.branch);
  if (!branch) return null;
  if (isDayStem) return { stem: "일간", branch };
  const stem = tenGodOfStem(dayStem, pillar.stem);
  if (!stem) return null;
  return { stem, branch };
}

export function chartTenGods(chart: SajuChart): ChartTenGods | null {
  const year = pillarTenGods(chart.day.stem, chart.year, false);
  const month = pillarTenGods(chart.day.stem, chart.month, false);
  const day = pillarTenGods(chart.day.stem, chart.day, true);
  if (!year || !month || !day) return null;
  if (!chart.hour) {
    return { year, month, day, hour: null };
  }
  const hour = pillarTenGods(chart.day.stem, chart.hour, false);
  if (!hour) return null;
  return { year, month, day, hour };
}

export function countTenGroups(chart: SajuChart): TenGroupCounts | null {
  const gods = chartTenGods(chart);
  if (!gods) return null;
  const counts: TenGroupCounts = {
    비겁: 0,
    식상: 0,
    재성: 0,
    관성: 0,
    인성: 0,
  };
  for (const pillar of [gods.year, gods.month, gods.day, gods.hour]) {
    if (!pillar) continue;
    if (pillar.stem !== "일간") counts[GROUP_OF[pillar.stem]] += 1;
    counts[GROUP_OF[pillar.branch]] += 1;
  }
  return counts;
}
