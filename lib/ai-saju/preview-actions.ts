"use server";

import { branchInfo, calculateSaju, stemInfo } from "@/lib/saju";
import type { Pillar, SajuChart, SajuInput } from "@/lib/saju";
import { sajuErrorMessage } from "./order-rules";
import { buildPreviewText, ELEMENT_MARK } from "./preview-text";
import type { PreviewCharacterKey } from "./preview-text";

const CONSENT_REQUIRED = "개인정보 수집·이용에 동의해 주세요.";
const GENDER_REQUIRED = "성별을 골라 주세요.";
const PRODUCT_INVALID = "상품을 다시 골라 주세요.";

const PRODUCT_CHARACTER = {
  newyear: "mago",
  "love-marriage": "seonnyeo",
  "traditional-saju": "dosa",
} as const satisfies Record<string, PreviewCharacterKey>;

const formFields = [
  "productSlug",
  "calendar",
  "year",
  "month",
  "day",
  "leapMonth",
  "timeUnknown",
  "hour",
  "minute",
  "gender",
  "consent",
] as const;

export type PreviewProductSlug = keyof typeof PRODUCT_CHARACTER;

export type PreviewPillar = {
  position: "시주" | "일주" | "월주" | "연주";
  hanja: { stem: string; branch: string } | null;
  stemLabel: string | null;
  branchLabel: string | null;
};

export type PreviewElements = {
  목: number;
  화: number;
  토: number;
  금: number;
  수: number;
};

export type SajuPreview = {
  productSlug: PreviewProductSlug;
  characterKey: PreviewCharacterKey;
  birthLabel: string;
  pillars: PreviewPillar[];
  elements: PreviewElements;
  elementTotal: 6 | 8;
  dayMasterExplain: string;
  termDayNotice: boolean;
  characterText: string;
  closing: string;
};

export type PreviewErrors = Partial<
  Record<"productSlug" | "gender" | "birth" | "consent", string>
>;

export type PreviewState =
  { ok: true; preview: SajuPreview } | { ok: false; errors: PreviewErrors };

function checked(value: unknown) {
  return value === true || value === "true" || value === "on";
}

function wholeNumber(value: unknown) {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) ? value : null;
  }
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!/^-?\d+$/.test(text)) return null;
  const parsed = Number(text);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function readGender(value: unknown) {
  if (value === "female" || value === "male") return value;
  return null;
}

function readProduct(value: unknown): PreviewProductSlug | null {
  if (typeof value === "string" && Object.hasOwn(PRODUCT_CHARACTER, value)) {
    return value as PreviewProductSlug;
  }
  return null;
}

function formRecord(form: FormData) {
  const raw: Record<string, unknown> = {};
  for (const key of formFields) {
    const values = form.getAll(key);
    if (values.length !== 1 || typeof values[0] !== "string") continue;
    raw[key] = values[0];
  }
  return raw;
}

function parseBirth(raw: Record<string, unknown>) {
  const calendar =
    typeof raw.calendar === "string" ? raw.calendar.trim() : raw.calendar;
  const timeUnknown = checked(raw.timeUnknown);
  const year = wholeNumber(raw.year);
  const month = wholeNumber(raw.month);
  const day = wholeNumber(raw.day);
  const hour = wholeNumber(raw.hour);
  const minute = wholeNumber(raw.minute);
  const isLeapMonth = calendar === "lunar" && checked(raw.leapMonth);
  const result = calculateSaju({
    calendar: calendar as SajuInput["calendar"],
    year: year === null ? Number.NaN : year,
    month: month === null ? Number.NaN : month,
    day: day === null ? Number.NaN : day,
    isLeapMonth,
    hour: timeUnknown ? null : hour === null ? Number.NaN : hour,
    minute: timeUnknown ? null : minute === null ? Number.NaN : minute,
  });
  if (!result.ok) {
    return { ok: false as const, message: sajuErrorMessage(result.error) };
  }
  const birthInput: SajuInput = {
    calendar: calendar as SajuInput["calendar"],
    year: year as number,
    month: month as number,
    day: day as number,
    isLeapMonth,
    hour: timeUnknown ? null : (hour as number),
    minute: timeUnknown ? null : (minute as number),
  };
  return { ok: true as const, birthInput, chart: result.chart };
}

function glyphLabel(hangul: string, element: keyof typeof ELEMENT_MARK) {
  return `${hangul} · ${ELEMENT_MARK[element]}`;
}

function pillarView(
  position: PreviewPillar["position"],
  pillar: Pillar | null,
): PreviewPillar | null {
  if (!pillar) {
    return { position, hanja: null, stemLabel: null, branchLabel: null };
  }
  const stem = stemInfo(pillar.stem);
  const branch = branchInfo(pillar.branch);
  if (!stem || !branch) return null;
  return {
    position,
    hanja: { stem: pillar.stem, branch: pillar.branch },
    stemLabel: glyphLabel(stem.hangul, stem.element),
    branchLabel: glyphLabel(branch.hangul, branch.element),
  };
}

function pillarsOf(chart: SajuChart) {
  const items: PreviewPillar[] = [];
  const pairs = [
    ["시주", chart.hour],
    ["일주", chart.day],
    ["월주", chart.month],
    ["연주", chart.year],
  ] as const;
  for (const [position, pillar] of pairs) {
    const view = pillarView(position, pillar);
    if (!view) return null;
    items.push(view);
  }
  return items;
}

function birthLabel(input: SajuInput, gender: "female" | "male") {
  const calendar = input.calendar === "lunar" ? "음력" : "양력";
  const month = input.isLeapMonth ? `윤${input.month}` : `${input.month}`;
  const time =
    input.hour === null || input.minute === null
      ? "시간 모름"
      : `${input.hour}시 ${input.minute}분`;
  const person = gender === "male" ? "남성" : "여성";
  return `${calendar} ${input.year}년 ${month}월 ${input.day}일 · ${time} · ${person}`;
}

function elementsOf(chart: SajuChart): PreviewElements {
  return {
    목: chart.elements.wood,
    화: chart.elements.fire,
    토: chart.elements.earth,
    금: chart.elements.metal,
    수: chart.elements.water,
  };
}

/**
 * 무료 미리보기. 명식을 계산하고 규칙 문장으로 짧은 오행 풀이를 돌려준다.
 * 입력과 결과는 저장하지 않는다.
 */
export async function previewSaju(
  _prev: unknown,
  form: FormData,
): Promise<PreviewState> {
  const raw = form instanceof FormData ? formRecord(form) : {};
  const errors: PreviewErrors = {};
  const productSlug = readProduct(raw.productSlug);
  if (!productSlug) errors.productSlug = PRODUCT_INVALID;
  const gender = readGender(raw.gender);
  if (!gender) errors.gender = GENDER_REQUIRED;
  const birth = parseBirth(raw);
  if (!birth.ok) errors.birth = birth.message;
  if (!checked(raw.consent)) errors.consent = CONSENT_REQUIRED;
  if (!productSlug || !gender || !birth.ok || errors.consent) {
    return { ok: false, errors };
  }

  const pillars = pillarsOf(birth.chart);
  if (!pillars) {
    return { ok: false, errors: { birth: sajuErrorMessage("invalid_date") } };
  }
  const text = buildPreviewText(birth.chart, PRODUCT_CHARACTER[productSlug]);
  return {
    ok: true,
    preview: {
      productSlug,
      characterKey: PRODUCT_CHARACTER[productSlug],
      birthLabel: birthLabel(birth.birthInput, gender),
      pillars,
      elements: elementsOf(birth.chart),
      elementTotal: birth.chart.elementTotal,
      dayMasterExplain: text.dayMasterExplain,
      termDayNotice: birth.chart.flags.termDayUnknownTime,
      characterText: text.characterText,
      closing: text.closing,
    },
  };
}
