import { monthPillar, yearPillar } from "./pillars";
import { monthStartsOfSajuYear } from "./solar-terms";
import type { Pillar } from "./types";

const MIN_YEAR = 1900;
const MAX_YEAR = 2099;

export type YearFlow = {
  year: number;
  pillar: Pillar;
};

export type MonthFlow = {
  index: number;
  branch: string;
  pillar: Pillar;
  startUtcMs: number;
  startSeoul: string;
};

const seoulClock = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Seoul",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

function inRange(year: number) {
  return Number.isInteger(year) && year >= MIN_YEAR && year <= MAX_YEAR;
}

function pad(value: number) {
  return String(value).padStart(2, "0");
}

// 절입 순간의 한국 실제 시계. 초는 버리고 분까지 적는다.
function formatSeoulMinute(utcMs: number) {
  const map: Record<string, string> = {};
  for (const part of seoulClock.formatToParts(new Date(utcMs))) {
    map[part.type] = part.value;
  }
  let year = Number(map.year);
  let month = Number(map.month);
  let day = Number(map.day);
  let hour = Number(map.hour);
  if (hour === 24) {
    hour = 0;
    const next = new Date(Date.UTC(year, month - 1, day + 1));
    year = next.getUTCFullYear();
    month = next.getUTCMonth() + 1;
    day = next.getUTCDate();
  }
  return `${year}-${pad(month)}-${pad(day)} ${pad(hour)}:${pad(Number(map.minute))}`;
}

export function yearFlow(sajuYear: number): YearFlow | null {
  if (!inRange(sajuYear)) return null;
  return { year: sajuYear, pillar: yearPillar(sajuYear) };
}

export function monthFlows(sajuYear: number): MonthFlow[] | null {
  if (!inRange(sajuYear)) return null;
  const yearStem = yearPillar(sajuYear).stem;
  return monthStartsOfSajuYear(sajuYear).map((start, offset) => ({
    index: offset + 1,
    branch: start.branch,
    pillar: monthPillar(yearStem, start.branch),
    startUtcMs: start.utcMs,
    startSeoul: formatSeoulMinute(start.utcMs),
  }));
}
