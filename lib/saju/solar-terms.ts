import { LunarYear, Solar } from "lunar-javascript";

import type { Pillar } from "./types";

// 패키지가 돌려주는 절기 시각은 베이징 시계(UTC+8)다.
const BEIJING_MS = 8 * 60 * 60 * 1000;

// lunar-javascript JIE_QI_IN_USE 순서. 빈 칸은 중기라 월주 경계가 아니다.
const JIE_BRANCH = [
  "子",
  "",
  "丑",
  "",
  "寅",
  "",
  "卯",
  "",
  "辰",
  "",
  "巳",
  "",
  "午",
  "",
  "未",
  "",
  "申",
  "",
  "酉",
  "",
  "戌",
  "",
  "亥",
  "",
  "子",
  "",
  "丑",
  "",
  "寅",
  "",
  "卯",
] as const;

type Term = {
  utcMs: number;
  branch: string;
  beijingYear: number;
  beijingMonth: number;
};

const yearCache = new Map<number, Term[]>();

function termsOfYear(year: number): Term[] {
  const cached = yearCache.get(year);
  if (cached) return cached;
  const julianDays = LunarYear.fromYear(year).getJieQiJulianDays();
  if (julianDays.length < JIE_BRANCH.length) {
    throw new Error("Unexpected solar-term table");
  }
  const terms: Term[] = [];
  for (let index = 0; index < JIE_BRANCH.length; index += 1) {
    const branch = JIE_BRANCH[index];
    if (!branch) continue;
    const solar = Solar.fromJulianDay(julianDays[index]);
    const utcMs =
      Date.UTC(
        solar.getYear(),
        solar.getMonth() - 1,
        solar.getDay(),
        solar.getHour(),
        solar.getMinute(),
        solar.getSecond(),
      ) - BEIJING_MS;
    terms.push({
      utcMs,
      branch,
      beijingYear: solar.getYear(),
      beijingMonth: solar.getMonth(),
    });
  }
  yearCache.set(year, terms);
  return terms;
}

function termsAround(solarYear: number) {
  const merged = new Map<number, Term>();
  for (const year of [solarYear - 1, solarYear, solarYear + 1]) {
    for (const term of termsOfYear(year)) {
      merged.set(term.utcMs, term);
    }
  }
  return [...merged.values()];
}

// 시작은 포함하고 끝은 포함하지 않는다. 다음 날 00:00의 절입은 다음 날이다.
export function hasMonthTermInRange(
  startUtcMs: number,
  endUtcMs: number,
  solarYear: number,
) {
  for (const term of termsAround(solarYear)) {
    if (term.utcMs >= startUtcMs && term.utcMs < endUtcMs) return true;
  }
  return false;
}

export function monthBranchAt(utcMs: number, solarYear: number) {
  let best: Term | null = null;
  for (const term of termsAround(solarYear)) {
    if (term.utcMs <= utcMs && (best === null || term.utcMs > best.utcMs)) {
      best = term;
    }
  }
  if (!best) {
    throw new Error("No solar term before the birth instant");
  }
  return best.branch;
}

export function sajuYearAt(utcMs: number, solarYear: number) {
  let spring: Term | null = null;
  for (const term of termsAround(solarYear)) {
    if (
      term.branch === "寅" &&
      term.beijingMonth === 2 &&
      term.beijingYear === solarYear
    ) {
      spring = term;
      break;
    }
  }
  if (!spring) {
    throw new Error("No Start of Spring for the solar year");
  }
  if (utcMs >= spring.utcMs) return solarYear;
  return solarYear - 1;
}

export function dayPillar(year: number, month: number, day: number): Pillar {
  const text = Solar.fromYmd(year, month, day).getLunar().getDayInGanZhi();
  const chars = Array.from(text);
  if (chars.length !== 2) {
    throw new Error("Unexpected day pillar");
  }
  return { stem: chars[0], branch: chars[1] };
}

const SAJU_MONTH_BRANCHES = [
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
  "子",
  "丑",
] as const;

// 사주 해의 인월 입춘부터 다음 해 축월 소한까지, 12절 시작 순간.
export function monthStartsOfSajuYear(
  sajuYear: number,
): { branch: string; utcMs: number }[] {
  const terms = termsAround(sajuYear);
  const spring = terms.find(
    (term) =>
      term.branch === "寅" &&
      term.beijingMonth === 2 &&
      term.beijingYear === sajuYear,
  );
  if (!spring) {
    throw new Error("No Start of Spring for the saju year");
  }
  const starts = terms
    .filter((term) => term.utcMs >= spring.utcMs)
    .sort((left, right) => left.utcMs - right.utcMs)
    .slice(0, SAJU_MONTH_BRANCHES.length)
    .map((term) => ({ branch: term.branch, utcMs: term.utcMs }));
  const branches = starts.map((term) => term.branch).join("");
  if (
    starts.length !== SAJU_MONTH_BRANCHES.length ||
    branches !== SAJU_MONTH_BRANCHES.join("")
  ) {
    throw new Error("Unexpected saju month starts");
  }
  return starts;
}

// 출생 순간 앞뒤의 12절. 절입 순간과 같으면 이전이 그 절이고, 다음은 그 시각보다 뒤다.
export function adjacentMonthTerms(utcMs: number, solarYear: number) {
  let previousUtcMs: number | null = null;
  let nextUtcMs: number | null = null;
  for (const term of termsAround(solarYear)) {
    if (
      term.utcMs <= utcMs &&
      (previousUtcMs === null || term.utcMs > previousUtcMs)
    ) {
      previousUtcMs = term.utcMs;
    }
    if (term.utcMs > utcMs && (nextUtcMs === null || term.utcMs < nextUtcMs)) {
      nextUtcMs = term.utcMs;
    }
  }
  if (previousUtcMs === null || nextUtcMs === null) {
    throw new Error("No adjacent solar term");
  }
  return { previousUtcMs, nextUtcMs };
}
