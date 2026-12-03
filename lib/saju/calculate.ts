import { Lunar, LunarYear } from "lunar-javascript";

import { countElements } from "./characters";
import { hourPillar, monthPillar, yearPillar } from "./pillars";
import {
  resolveSeoulWall,
  standardClock,
  toStandardOffset,
} from "./seoul-time";
import {
  dayPillar,
  hasMonthTermInRange,
  monthBranchAt,
  sajuYearAt,
} from "./solar-terms";
import type {
  Pillar,
  SajuChart,
  SajuError,
  SajuInput,
  SajuResult,
} from "./types";

const VERSION = "saju-calc-v1" as const;
const MIN_SOLAR_YEAR = 1900;
const MAX_SOLAR_YEAR = 2099;
const MIN_LUNAR_YEAR = 1890;
const MAX_LUNAR_YEAR = 2101;

type DateParts = { year: number; month: number; day: number };
type Clock = { hour: number; minute: number };

type Prepared =
  | { ok: true; solar: DateParts; time: Clock | null }
  | { ok: false; error: SajuError };

function fail(error: SajuError): { ok: false; error: SajuError } {
  return { ok: false, error };
}

function isInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

function inSolarRange(year: number) {
  return year >= MIN_SOLAR_YEAR && year <= MAX_SOLAR_YEAR;
}

function isRealSolarDate(year: number, month: number, day: number) {
  if (month < 1 || month > 12 || day < 1) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function shiftDate(date: DateParts, days: number): DateParts {
  const shifted = new Date(
    Date.UTC(date.year, date.month - 1, date.day + days),
  );
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

function readTime(
  input: SajuInput,
): { ok: true; time: Clock | null } | Prepared {
  const hour = input.hour;
  const minute = input.minute;
  if (hour === null && minute === null) {
    return { ok: true, time: null };
  }
  if (hour === null || minute === null) return fail("invalid_time");
  if (!isInteger(hour) || !isInteger(minute)) return fail("invalid_time");
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return fail("invalid_time");
  }
  return { ok: true, time: { hour, minute } };
}

function prepare(input: SajuInput): Prepared {
  if (typeof input !== "object" || input === null) return fail("invalid_date");
  if (input.calendar !== "solar" && input.calendar !== "lunar") {
    return fail("invalid_date");
  }
  if (
    input.isLeapMonth !== undefined &&
    input.isLeapMonth !== true &&
    input.isLeapMonth !== false
  ) {
    return fail("invalid_date");
  }
  if (
    !isInteger(input.year) ||
    !isInteger(input.month) ||
    !isInteger(input.day)
  ) {
    return fail("invalid_date");
  }

  const leap = input.isLeapMonth === true;
  let solar: DateParts;
  if (input.calendar === "solar") {
    if (!inSolarRange(input.year)) return fail("out_of_range");
    if (leap) return fail("invalid_leap_month");
    if (!isRealSolarDate(input.year, input.month, input.day)) {
      return fail("invalid_date");
    }
    solar = { year: input.year, month: input.month, day: input.day };
  } else {
    if (input.year < MIN_LUNAR_YEAR || input.year > MAX_LUNAR_YEAR) {
      return fail("out_of_range");
    }
    if (input.month < 1 || input.month > 12) return fail("invalid_date");
    let leapMonth = 0;
    try {
      leapMonth = LunarYear.fromYear(input.year).getLeapMonth();
    } catch {
      return fail("invalid_date");
    }
    if (leap && leapMonth !== input.month) return fail("invalid_leap_month");
    try {
      const converted = Lunar.fromYmd(
        input.year,
        leap ? -input.month : input.month,
        input.day,
      ).getSolar();
      solar = {
        year: converted.getYear(),
        month: converted.getMonth(),
        day: converted.getDay(),
      };
    } catch {
      return fail("invalid_date");
    }
    if (!inSolarRange(solar.year)) return fail("out_of_range");
  }

  const time = readTime(input);
  if (!time.ok) return time;
  return { ok: true, solar, time: time.time };
}

function resolveTermInstant(solar: DateParts, time: Clock | null) {
  if (time) {
    const resolved = resolveSeoulWall({ ...solar, ...time });
    if (!resolved) return fail("nonexistent_time");
    return { ok: true as const, ...resolved };
  }
  for (const hour of [12, 15, 8, 18, 10]) {
    const resolved = resolveSeoulWall({ ...solar, hour, minute: 0 });
    if (resolved) return { ok: true as const, ...resolved };
  }
  return fail("nonexistent_time");
}

// 시간을 모를 때만 본다. 00:00과 24:00은 그날 정오의 오프셋으로 바꾼다.
// 서머타임이 시작하거나 끝나는 날의 자정 오프셋 차이는 넣지 않는다.
function unknownTimeOnTermDay(solar: DateParts, time: Clock | null) {
  if (time) return false;
  const noon = resolveSeoulWall({ ...solar, hour: 12, minute: 0 });
  if (!noon) return false;
  const startUtcMs =
    Date.UTC(solar.year, solar.month - 1, solar.day, 0, 0, 0) - noon.offsetMs;
  const endUtcMs =
    Date.UTC(solar.year, solar.month - 1, solar.day + 1, 0, 0, 0) -
    noon.offsetMs;
  return hasMonthTermInRange(startUtcMs, endUtcMs, solar.year);
}

function buildChart(
  solar: DateParts,
  time: Clock | null,
  instant: { utcMs: number; offsetMs: number },
): SajuChart {
  const year = yearPillar(sajuYearAt(instant.utcMs, solar.year));
  const month = monthPillar(
    year.stem,
    monthBranchAt(instant.utcMs, solar.year),
  );

  let dayDate = solar;
  let hourValue: number | null = null;
  let standardTime: SajuChart["standardTime"] = {
    year: solar.year,
    month: solar.month,
    day: solar.day,
    hour: null,
    minute: null,
  };
  let dstAdjusted = false;
  let lateNightNextDay = false;

  if (time) {
    const standardOffset = toStandardOffset(instant.offsetMs);
    const clock = standardClock(instant.utcMs, standardOffset);
    dstAdjusted = standardOffset !== instant.offsetMs;
    lateNightNextDay = clock.hour >= 23;
    hourValue = clock.hour;
    standardTime = {
      year: clock.year,
      month: clock.month,
      day: clock.day,
      hour: clock.hour,
      minute: clock.minute,
    };
    dayDate = lateNightNextDay
      ? shiftDate(clock, 1)
      : { year: clock.year, month: clock.month, day: clock.day };
  }

  const day = dayPillar(dayDate.year, dayDate.month, dayDate.day);
  const hour: Pillar | null =
    hourValue === null ? null : hourPillar(day.stem, hourValue);
  const pillars = hour ? [year, month, day, hour] : [year, month, day];
  const elementTotal: 6 | 8 = hour ? 8 : 6;

  return {
    year,
    month,
    day,
    hour,
    elements: countElements(pillars),
    elementTotal,
    solar,
    standardTime,
    flags: {
      dstAdjusted,
      lateNightNextDay,
      termDayUnknownTime: unknownTimeOnTermDay(solar, time),
    },
    version: VERSION,
  };
}

type BirthInstant =
  | {
      ok: true;
      solar: DateParts;
      time: Clock | null;
      utcMs: number;
      offsetMs: number;
    }
  | { ok: false; error: SajuError };

// 연주·월주와 같은 출생 순간. 시간을 모르면 정오(없으면 같은 대체 시각)다.
export function birthInstant(input: SajuInput): BirthInstant {
  const prepared = prepare(input);
  if (!prepared.ok) return prepared;
  const instant = resolveTermInstant(prepared.solar, prepared.time);
  if (!instant.ok) return instant;
  return {
    ok: true,
    solar: prepared.solar,
    time: prepared.time,
    utcMs: instant.utcMs,
    offsetMs: instant.offsetMs,
  };
}

export function calculateSaju(input: SajuInput): SajuResult {
  const birth = birthInstant(input);
  if (!birth.ok) return birth;
  return {
    ok: true,
    chart: buildChart(birth.solar, birth.time, {
      utcMs: birth.utcMs,
      offsetMs: birth.offsetMs,
    }),
  };
}
