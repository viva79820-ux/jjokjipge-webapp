import { birthInstant, calculateSaju } from "./calculate";
import { BRANCH_LIST, STEM_LIST, stemInfo } from "./characters";
import { adjacentMonthTerms } from "./solar-terms";
import type { Pillar, SajuError, SajuInput } from "./types";

const DAY_MS = 24 * 60 * 60 * 1000;
const COUNT = 10;

export type DaeunItem = {
  index: number;
  pillar: Pillar;
  startAge: number;
  startYear: number;
};

export type DaeunResult =
  | {
      ok: true;
      forward: boolean;
      startAge: number;
      days: number;
      list: DaeunItem[];
    }
  | { ok: false; error: SajuError };

function fail(error: SajuError): DaeunResult {
  return { ok: false, error };
}

function mod(value: number, size: number) {
  return ((value % size) + size) % size;
}

function readGender(gender: string): "female" | "male" | null {
  if (gender === "female" || gender === "male") return gender;
  return null;
}

function shiftPillar(pillar: Pillar, steps: number): Pillar {
  const stemIndex = STEM_LIST.indexOf(
    pillar.stem as (typeof STEM_LIST)[number],
  );
  const branchIndex = BRANCH_LIST.indexOf(
    pillar.branch as (typeof BRANCH_LIST)[number],
  );
  if (stemIndex < 0 || branchIndex < 0) {
    throw new Error("Unknown daeun pillar");
  }
  return {
    stem: STEM_LIST[mod(stemIndex + steps, STEM_LIST.length)],
    branch: BRANCH_LIST[mod(branchIndex + steps, BRANCH_LIST.length)],
  };
}

// 양남·음녀는 순행. 양녀·음남은 역행.
function isForward(yearStem: string, gender: "female" | "male") {
  const info = stemInfo(yearStem);
  if (!info) {
    throw new Error("Unknown year stem");
  }
  const yang = info.yinYang === "yang";
  return (yang && gender === "male") || (!yang && gender === "female");
}

export function calculateDaeun(
  input: SajuInput,
  gender: "female" | "male",
): DaeunResult {
  const birth = birthInstant(input);
  if (!birth.ok) return birth;
  const parsedGender = readGender(gender);
  if (!parsedGender) return fail("invalid_date");

  const chart = calculateSaju(input);
  if (!chart.ok) return chart;

  const forward = isForward(chart.chart.year.stem, parsedGender);
  const terms = adjacentMonthTerms(birth.utcMs, birth.solar.year);
  const targetMs = forward ? terms.nextUtcMs : terms.previousUtcMs;
  const days = Math.abs(targetMs - birth.utcMs) / DAY_MS;
  let startAge = Math.round(days / 3);
  if (startAge === 0) startAge = 1;

  const list: DaeunItem[] = [];
  for (let index = 1; index <= COUNT; index += 1) {
    const startAgeAt = startAge + 10 * (index - 1);
    list.push({
      index,
      pillar: shiftPillar(chart.chart.month, forward ? index : -index),
      startAge: startAgeAt,
      startYear: birth.solar.year + startAgeAt,
    });
  }

  return { ok: true, forward, startAge, days, list };
}

// 시작 해부터 10년. 첫 대운 전이나 열 번째가 끝난 뒤는 null.
export function currentDaeun(
  daeun: DaeunResult,
  year: number,
): DaeunItem | null {
  if (!daeun.ok || !Number.isInteger(year)) return null;
  for (const item of daeun.list) {
    if (year >= item.startYear && year < item.startYear + 10) return item;
  }
  return null;
}
