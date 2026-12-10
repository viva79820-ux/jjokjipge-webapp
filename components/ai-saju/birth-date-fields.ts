export const BIRTH_YEAR_START = 1930;

export type SavedBirth = {
  calendar: "solar" | "lunar";
  year: number;
  month: number;
  day: number;
  isLeapMonth: boolean;
  hour: number | null;
  minute: number | null;
  gender: "female" | "male";
};

export type BirthDraftFields = {
  calendar: "solar" | "lunar";
  year: string;
  month: string;
  day: string;
  leapMonth: boolean;
  timeUnknown: boolean;
  hour: string;
  minute: string;
  gender: "female" | "male" | "";
};

export function wholeBirthNumber(value: string) {
  const text = value.trim();
  if (!/^-?\d+$/.test(text)) return null;
  const parsed = Number(text);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export function seoulYear(now: Date) {
  const value = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Seoul",
    year: "numeric",
  }).format(now);
  const year = Number(value);
  if (!Number.isInteger(year)) return BIRTH_YEAR_START;
  return year;
}

export function birthYears(now: Date) {
  const end = seoulYear(now);
  const years: number[] = [];
  for (let year = end; year >= BIRTH_YEAR_START; year -= 1) years.push(year);
  return years;
}

export function isGregorianLeapYear(year: number) {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

export function birthDayCount(
  calendar: "solar" | "lunar",
  year: number,
  month: number,
) {
  if (calendar === "lunar") return 30;
  if (month < 1 || month > 12) return 0;
  if (month === 2) return isGregorianLeapYear(year) ? 29 : 28;
  if (month === 4 || month === 6 || month === 9 || month === 11) return 30;
  return 31;
}

export function birthDays(
  calendar: "solar" | "lunar",
  yearText: string,
  monthText: string,
) {
  const month = wholeBirthNumber(monthText);
  if (month === null || month < 1 || month > 12) return [];
  const year = wholeBirthNumber(yearText);
  const count = birthDayCount(calendar, year ?? 2001, month);
  return Array.from({ length: count }, (_, index) => index + 1);
}

export const birthHours = Array.from({ length: 24 }, (_, hour) => hour);
export const birthMinutes = Array.from({ length: 60 }, (_, minute) => minute);

export function clampBirthDraft<T extends BirthDraftFields>(draft: T): T {
  const leapMonth = draft.calendar === "lunar" && draft.leapMonth;
  const days = birthDays(draft.calendar, draft.year, draft.month);
  const day = wholeBirthNumber(draft.day);
  const nextDay = day !== null && days.includes(day) ? draft.day : "";
  if (leapMonth === draft.leapMonth && nextDay === draft.day) return draft;
  return { ...draft, leapMonth, day: nextDay };
}

export function birthNumbers(draft: BirthDraftFields) {
  const year = wholeBirthNumber(draft.year);
  const month = wholeBirthNumber(draft.month);
  const day = wholeBirthNumber(draft.day);
  const hour = wholeBirthNumber(draft.hour);
  const minute = wholeBirthNumber(draft.minute);
  return {
    calendar: draft.calendar,
    year: year === null ? Number.NaN : year,
    month: month === null ? Number.NaN : month,
    day: day === null ? Number.NaN : day,
    isLeapMonth: draft.calendar === "lunar" && draft.leapMonth,
    hour: draft.timeUnknown ? null : hour === null ? Number.NaN : hour,
    minute: draft.timeUnknown ? null : minute === null ? Number.NaN : minute,
  };
}

export function draftFromSaved(
  saved: SavedBirth | null,
): BirthDraftFields | null {
  if (!saved) return null;
  if (saved.gender !== "female" && saved.gender !== "male") return null;
  const timeUnknown = saved.hour === null || saved.minute === null;
  if (timeUnknown && (saved.hour !== null || saved.minute !== null))
    return null;
  const draft = clampBirthDraft({
    calendar: saved.calendar,
    year: String(saved.year),
    month: String(saved.month),
    day: String(saved.day),
    leapMonth: saved.calendar === "lunar" && saved.isLeapMonth,
    timeUnknown,
    hour: saved.hour === null ? "" : String(saved.hour),
    minute: saved.minute === null ? "" : String(saved.minute),
    gender: saved.gender,
  });
  if (draft.year === "" || draft.month === "" || draft.day === "") return null;
  if (!draft.timeUnknown && (draft.hour === "" || draft.minute === "")) {
    return null;
  }
  const years = birthYears(new Date());
  const year = wholeBirthNumber(draft.year);
  if (year === null || !years.includes(year)) return null;
  return draft;
}

export function isBlankBirthDraft(draft: BirthDraftFields) {
  return (
    draft.year === "" &&
    draft.month === "" &&
    draft.day === "" &&
    draft.hour === "" &&
    draft.minute === "" &&
    draft.gender === "" &&
    !draft.leapMonth &&
    !draft.timeUnknown
  );
}

export function savedBirthLabel(saved: SavedBirth) {
  const calendar = saved.calendar === "lunar" ? "음력" : "양력";
  const month = saved.isLeapMonth ? `윤${saved.month}` : String(saved.month);
  const time =
    saved.hour === null || saved.minute === null
      ? "시간 모름"
      : `${saved.hour}시 ${saved.minute}분`;
  const gender = saved.gender === "male" ? "남성" : "여성";
  return `${calendar} ${saved.year}년 ${month}월 ${saved.day}일 · ${time} · ${gender}`;
}
