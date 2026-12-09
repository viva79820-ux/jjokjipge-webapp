// 명식으로 결과지 AI 요청을 만든다. AI를 호출하지 않고 DB도 건드리지 않는다.
// 이름, 연락처, 생년월일 원문, 양력 날짜, 표준시는 자료에 넣지 않는다.

import type { AiJsonRequest } from "@/lib/ai/types";
import {
  branchInfo,
  chartTenGods,
  countTenGroups,
  monthFlows,
  stemInfo,
  tenGodOfBranch,
  tenGodOfStem,
  yearFlow,
  type ElementName,
  type Pillar,
  type SajuChart,
} from "@/lib/saju";

import {
  CHARACTER_VOICE,
  COMMON_RULES,
  NEWYEAR_TOC,
  PRODUCT_GUIDE,
} from "./prompt-text";
import {
  REPORT_SCHEMA,
  REPORT_SCHEMA_NAME,
  TRADITIONAL_SAJU_TOC,
  type ReportProductSlug,
} from "./schema";

export type { ReportProductSlug } from "./schema";
export type ReportCharacterKey = keyof typeof CHARACTER_VOICE;
export type ReportGender = "female" | "male";

export type ReportRequestInput = {
  productSlug: ReportProductSlug;
  characterKey: ReportCharacterKey;
  characterName?: string;
  toc: string[];
  chart: SajuChart | null;
  gender: ReportGender | null;
  targetYear: number;
  birthYear: number;
};

export type ReportRequestError =
  | "toc_count"
  | "heading_mismatch"
  | "out_of_range"
  | "invalid_chart"
  | "purged";

export type ReportRequestResult =
  | { ok: true; request: AiJsonRequest }
  | { ok: false; error: ReportRequestError };

const TOC_LENGTH = 5;

const PRODUCT = {
  "love-marriage": {
    name: "연애·결혼 사주",
    yearCount: 3,
    includeMonths: false,
  },
  newyear: {
    name: "신년운세",
    yearCount: 1,
    includeMonths: true,
  },
  "traditional-saju": {
    name: "정통 종합사주",
    yearCount: 1,
    includeMonths: false,
  },
} as const;

const GENDER_LABEL = {
  female: "여성",
  male: "남성",
} as const;

const ELEMENT_LABEL: Record<ElementName, string> = {
  wood: "목",
  fire: "화",
  earth: "토",
  metal: "금",
  water: "수",
};

type PillarPosition = "연주" | "월주" | "일주" | "시주";

type PillarLetters = {
  hangul: string;
  hanja: string;
  stemElement: string;
  branchElement: string;
};

type NamedPillar = {
  hangul: string;
  hanja: string;
  stem_ten_god: string;
  branch_ten_god: string;
};

type NatalPayload = NamedPillar & {
  position: PillarPosition;
  stem_element: string;
  branch_element: string;
};

type YearPayload = NamedPillar & {
  year: number;
};

type MonthPayload = NamedPillar & {
  label: string;
  start_seoul: string;
};

function reject(error: ReportRequestError): ReportRequestResult {
  return { ok: false, error };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPillar(value: unknown): value is Pillar {
  if (!isRecord(value)) return false;
  return typeof value.stem === "string" && typeof value.branch === "string";
}

function hasKey<T extends object>(
  record: T,
  key: string,
): key is Extract<keyof T, string> {
  return Object.hasOwn(record, key);
}

function ageBand(targetYear: number, birthYear: number): string | null {
  if (!Number.isInteger(targetYear) || !Number.isInteger(birthYear)) {
    return null;
  }
  const age = targetYear - birthYear;
  if (age < 0) return null;
  if (age < 20) return "10대";
  if (age >= 70) return "70대 이상";
  return `${Math.floor(age / 10) * 10}대`;
}

function pillarLetters(pillar: Pillar): PillarLetters | null {
  const stem = stemInfo(pillar.stem);
  const branch = branchInfo(pillar.branch);
  if (!stem || !branch) return null;
  return {
    hangul: `${stem.hangul}${branch.hangul}`,
    hanja: `${pillar.stem}${pillar.branch}`,
    stemElement: ELEMENT_LABEL[stem.element],
    branchElement: ELEMENT_LABEL[branch.element],
  };
}

function natalPillar(
  position: PillarPosition,
  pillar: Pillar,
  ten: { stem: string; branch: string },
) {
  const letters = pillarLetters(pillar);
  if (!letters) return null;
  return {
    position,
    hangul: letters.hangul,
    hanja: letters.hanja,
    stem_element: letters.stemElement,
    branch_element: letters.branchElement,
    stem_ten_god: ten.stem,
    branch_ten_god: ten.branch,
  };
}

function flowMarks(dayStem: string, pillar: Pillar) {
  const letters = pillarLetters(pillar);
  const stemTenGod = tenGodOfStem(dayStem, pillar.stem);
  const branchTenGod = tenGodOfBranch(dayStem, pillar.branch);
  if (!letters || !stemTenGod || !branchTenGod) return null;
  return {
    hangul: letters.hangul,
    hanja: letters.hanja,
    stem_ten_god: stemTenGod,
    branch_ten_god: branchTenGod,
  };
}

function readableChart(chart: SajuChart) {
  if (!isRecord(chart)) return false;
  if (!isPillar(chart.year) || !isPillar(chart.month) || !isPillar(chart.day)) {
    return false;
  }
  if (chart.hour !== null && !isPillar(chart.hour)) return false;
  if (!isRecord(chart.elements) || !isRecord(chart.flags)) return false;
  if (chart.elementTotal !== 6 && chart.elementTotal !== 8) return false;
  if (typeof chart.flags.termDayUnknownTime !== "boolean") return false;
  const counts = [
    chart.elements.wood,
    chart.elements.fire,
    chart.elements.earth,
    chart.elements.metal,
    chart.elements.water,
  ];
  let sum = 0;
  for (const count of counts) {
    if (typeof count !== "number") return false;
    sum += count;
  }
  return sum === chart.elementTotal;
}

function elementPayload(chart: SajuChart) {
  return {
    목: chart.elements.wood,
    화: chart.elements.fire,
    토: chart.elements.earth,
    금: chart.elements.metal,
    수: chart.elements.water,
    total: chart.elementTotal,
  };
}

function monthLabel(startSeoul: string, sajuYear: number): string | null {
  const matched = /^(\d{4})-(\d{2})-\d{2} \d{2}:\d{2}$/.exec(startSeoul);
  if (!matched) return null;
  const year = Number(matched[1]);
  const month = Number(matched[2]);
  if (month < 1 || month > 12) return null;
  if (year === sajuYear + 1 && month === 1) return "이듬해 1월";
  return `${month}월`;
}

function dayMaster(stemText: string) {
  const stem = stemInfo(stemText);
  if (!stem) return null;
  return {
    hangul: stem.hangul,
    hanja: stemText,
    element: ELEMENT_LABEL[stem.element],
    yin_yang: stem.yinYang === "yang" ? "양" : "음",
  };
}

export function buildReportRequest(
  input: ReportRequestInput,
): ReportRequestResult {
  if (!isRecord(input)) return reject("out_of_range");
  if (input.chart == null || input.gender == null) return reject("purged");
  if (!hasKey(PRODUCT, input.productSlug)) return reject("out_of_range");
  if (!hasKey(CHARACTER_VOICE, input.characterKey)) {
    return reject("out_of_range");
  }
  const traditional = input.productSlug === "traditional-saju";
  if (traditional !== (input.characterKey === "dosa")) {
    return reject("out_of_range");
  }
  if (!hasKey(GENDER_LABEL, input.gender)) return reject("out_of_range");
  if (!Array.isArray(input.toc) || input.toc.length !== TOC_LENGTH) {
    return reject("toc_count");
  }
  if (input.toc.some((item) => typeof item !== "string")) {
    return reject("out_of_range");
  }
  const expectedToc = traditional
    ? TRADITIONAL_SAJU_TOC
    : input.productSlug === "newyear"
      ? NEWYEAR_TOC
      : null;
  if (expectedToc?.some((heading, index) => heading !== input.toc[index])) {
    return reject("heading_mismatch");
  }

  const product = PRODUCT[input.productSlug];
  const band = ageBand(input.targetYear, input.birthYear);
  if (!band) return reject("out_of_range");
  if (!readableChart(input.chart)) return reject("invalid_chart");

  const gods = chartTenGods(input.chart);
  const groups = countTenGroups(input.chart);
  const master = dayMaster(input.chart.day.stem);
  if (!gods || !groups || !master || gods.day.stem !== "일간") {
    return reject("invalid_chart");
  }

  const pillarRows: Array<NatalPayload | null> = [
    natalPillar("연주", input.chart.year, gods.year),
    natalPillar("월주", input.chart.month, gods.month),
    natalPillar("일주", input.chart.day, gods.day),
  ];
  if (input.chart.hour !== null) {
    if (!gods.hour) return reject("invalid_chart");
    pillarRows.push(natalPillar("시주", input.chart.hour, gods.hour));
  }
  const pillars = pillarRows.filter(
    (pillar): pillar is NatalPayload => pillar !== null,
  );
  if (pillars.length !== pillarRows.length) return reject("invalid_chart");

  const yearFlows: YearPayload[] = [];
  for (let offset = 0; offset < product.yearCount; offset += 1) {
    const flow = yearFlow(input.targetYear + offset);
    if (!flow) return reject("out_of_range");
    const marks = flowMarks(input.chart.day.stem, flow.pillar);
    if (!marks) return reject("invalid_chart");
    yearFlows.push({ year: flow.year, ...marks });
  }

  const monthPayload: MonthPayload[] = [];
  if (product.includeMonths) {
    const months = monthFlows(input.targetYear);
    if (!months) return reject("out_of_range");
    if (months.length !== 12) return reject("invalid_chart");
    for (const month of months) {
      const marks = flowMarks(input.chart.day.stem, month.pillar);
      if (!marks) return reject("invalid_chart");
      const label = monthLabel(month.startSeoul, input.targetYear);
      if (!label) return reject("invalid_chart");
      monthPayload.push({
        label,
        start_seoul: month.startSeoul,
        hangul: marks.hangul,
        hanja: marks.hanja,
        stem_ten_god: marks.stem_ten_god,
        branch_ten_god: marks.branch_ten_god,
      });
    }
  }

  // 화면과 주문은 같은 연도 선택 규칙을 쓴다. 결과지는 주문에 저장된 연도를 따른다.
  const productName = product.includeMonths
    ? `${input.targetYear}년 ${product.name}`
    : product.name;
  const productGuide =
    input.productSlug === "newyear"
      ? PRODUCT_GUIDE.newyear(productName)
      : PRODUCT_GUIDE[input.productSlug];

  const material: Record<string, unknown> = {
    product: productName,
    toc: input.toc,
    gender: GENDER_LABEL[input.gender],
    age_band: band,
    target_year: input.targetYear,
    pillars,
    day_master: master,
    elements: elementPayload(input.chart),
    ten_groups: groups,
    flags: {
      hour_unknown: input.chart.hour === null,
      term_day_unknown_time: input.chart.flags.termDayUnknownTime,
    },
    year_flows: yearFlows,
  };
  if (product.includeMonths) {
    material.month_flows = monthPayload;
  }

  const request: AiJsonRequest = {
    messages: [
      {
        role: "system",
        content: [
          COMMON_RULES,
          CHARACTER_VOICE[input.characterKey](input.characterName),
          productGuide,
        ].join("\n\n"),
      },
      {
        role: "user",
        content: `[명식 자료]\n${JSON.stringify(material, null, 2)}\n\n위 자료로 결과지를 써 줘.`,
      },
    ],
    schemaName: REPORT_SCHEMA_NAME,
    schema: REPORT_SCHEMA,
    maxOutputTokens: 6000,
    temperature: 0.8,
  };

  return { ok: true, request };
}
