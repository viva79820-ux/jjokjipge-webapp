"use server";

import { branchInfo, calculateSaju, stemInfo } from "@/lib/saju";
import type {
  ElementCounts,
  ElementName,
  Pillar,
  SajuChart,
  SajuInput,
} from "@/lib/saju";
import { sajuErrorMessage } from "./order-rules";
import { targetYearFor } from "./order-data";
import { buildPreviewText, NEW_YEAR_PREVIEW_YEAR } from "./preview-text";
import type { PreviewCharacterKey, PreviewText } from "./preview-text";
import {
  isSajuStartProductSlug,
  SAJU_START_CHARACTERS,
  type SajuStartProductSlug,
} from "./start-products";

const CONSENT_REQUIRED = "개인정보 수집·이용에 동의해 주세요.";
const GENDER_REQUIRED = "성별을 골라 주세요.";
const PRODUCT_INVALID = "상품을 다시 골라 주세요.";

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

export type PreviewProductSlug = SajuStartProductSlug;

export type PreviewGlyph = {
  hanja: string;
  hangul: string;
  element: ElementName;
};

export type PreviewPillar = {
  position: "시주" | "일주" | "월주" | "연주";
  glyphs: { stem: PreviewGlyph; branch: PreviewGlyph } | null;
};

export type SajuPreview = {
  productSlug: PreviewProductSlug;
  characterKey: PreviewCharacterKey;
  birthLabel: string;
  pillars: PreviewPillar[];
  elements: ElementCounts;
  elementTotal: 6 | 8;
  termDayNotice: boolean;
  text: PreviewText;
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

function pillarView(
  position: PreviewPillar["position"],
  pillar: Pillar | null,
): PreviewPillar | null {
  if (!pillar) {
    return { position, glyphs: null };
  }
  const stem = stemInfo(pillar.stem);
  const branch = branchInfo(pillar.branch);
  if (!stem || !branch) return null;
  return {
    position,
    glyphs: {
      stem: { hanja: pillar.stem, hangul: stem.hangul, element: stem.element },
      branch: {
        hanja: pillar.branch,
        hangul: branch.hangul,
        element: branch.element,
      },
    },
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

/**
 * 무료 미리보기. 명식을 계산하고 규칙 문장으로 풀이를 돌려준다.
 * 입력과 결과는 저장하지 않는다.
 */
export async function previewSaju(
  _prev: unknown,
  form: FormData,
): Promise<PreviewState> {
  const raw = form instanceof FormData ? formRecord(form) : {};
  const errors: PreviewErrors = {};
  const productSlug = isSajuStartProductSlug(raw.productSlug)
    ? raw.productSlug
    : null;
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
  const characterKey = SAJU_START_CHARACTERS[productSlug];
  const showNewYear =
    productSlug === "newyear" &&
    targetYearFor(productSlug) === NEW_YEAR_PREVIEW_YEAR;
  const text = buildPreviewText(birth.chart, characterKey, showNewYear);
  if (!pillars || !text) {
    return { ok: false, errors: { birth: sajuErrorMessage("invalid_date") } };
  }
  return {
    ok: true,
    preview: {
      productSlug,
      characterKey,
      birthLabel: birthLabel(birth.birthInput, gender),
      pillars,
      elements: birth.chart.elements,
      elementTotal: birth.chart.elementTotal,
      termDayNotice: birth.chart.flags.termDayUnknownTime,
      text,
    },
  };
}
