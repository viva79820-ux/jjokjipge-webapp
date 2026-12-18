import "server-only";

import {
  BIRTH_YEAR_START,
  seoulYear,
  type SavedBirth,
} from "@/components/ai-saju/birth-date-fields";
import { calculateSaju } from "@/lib/saju/calculate";
import type { SajuInput } from "@/lib/saju/types";
import { createClient } from "@/lib/supabase/server";
import { sajuErrorMessage } from "./order-rules";

export const MEMBER_SAJU_PROFILE_CONSENT_VERSION = "2026-12-member-saju-v1";

const GENDER_REQUIRED = "성별을 골라 주세요.";
const CONSENT_REQUIRED = "저장에 동의해 주세요.";
const YEAR_RANGE = "1930년부터 올해까지만 저장할 수 있어요.";

const formFields = [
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

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type MemberSajuProfileErrors = Partial<
  Record<"form" | "gender" | "birth" | "consent", string>
>;

type SessionClient = Awaited<ReturnType<typeof createClient>>;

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

function readUuid(value: unknown) {
  if (typeof value !== "string") return null;
  const id = value.trim().toLowerCase();
  return uuidPattern.test(id) ? id : null;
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

export function isMemberSajuProfileEnabled() {
  return process.env.MEMBER_SAJU_PROFILE_ENABLED === "1";
}

export function parseMemberSajuProfileForm(
  form: FormData,
):
  | { ok: true; value: SavedBirth }
  | { ok: false; errors: MemberSajuProfileErrors } {
  const raw = form instanceof FormData ? formRecord(form) : {};
  const errors: MemberSajuProfileErrors = {};
  const gender = readGender(raw.gender);
  if (!gender) errors.gender = GENDER_REQUIRED;
  if (!checked(raw.consent)) errors.consent = CONSENT_REQUIRED;

  const calendar =
    typeof raw.calendar === "string" ? raw.calendar.trim() : raw.calendar;
  const timeUnknown = checked(raw.timeUnknown);
  const year = wholeNumber(raw.year);
  const month = wholeNumber(raw.month);
  const day = wholeNumber(raw.day);
  const hour = wholeNumber(raw.hour);
  const minute = wholeNumber(raw.minute);
  const isLeapMonth = calendar === "lunar" && checked(raw.leapMonth);
  const birthInput: SajuInput = {
    calendar: calendar as SajuInput["calendar"],
    year: year === null ? Number.NaN : year,
    month: month === null ? Number.NaN : month,
    day: day === null ? Number.NaN : day,
    isLeapMonth,
    hour: timeUnknown ? null : hour === null ? Number.NaN : hour,
    minute: timeUnknown ? null : minute === null ? Number.NaN : minute,
  };
  const thisYear = seoulYear(new Date());
  if (year !== null && (year < BIRTH_YEAR_START || year > thisYear)) {
    errors.birth = YEAR_RANGE;
  } else {
    const result = calculateSaju(birthInput);
    if (!result.ok) errors.birth = sajuErrorMessage(result.error);
  }

  if (!gender || errors.birth || errors.consent) return { ok: false, errors };
  if (calendar !== "solar" && calendar !== "lunar") {
    return { ok: false, errors };
  }
  return {
    ok: true,
    value: {
      calendar,
      year: year as number,
      month: month as number,
      day: day as number,
      isLeapMonth,
      hour: timeUnknown ? null : (hour as number),
      minute: timeUnknown ? null : (minute as number),
      gender,
    },
  };
}

function readClock(hour: unknown, minute: unknown) {
  if (hour === null && minute === null) {
    return { hour: null, minute: null };
  }
  if (
    typeof hour === "number" &&
    Number.isInteger(hour) &&
    typeof minute === "number" &&
    Number.isInteger(minute)
  ) {
    return { hour, minute };
  }
  return null;
}

function savedBirthFromRow(
  row: Record<string, unknown>,
  userId: string,
): SavedBirth | null {
  if (readUuid(row.user_id) !== userId) return null;
  const gender = readGender(row.gender);
  const calendar =
    row.calendar === "lunar" || row.calendar === "solar" ? row.calendar : null;
  if (!gender || !calendar) return null;
  const year = wholeNumber(row.birth_year);
  const month = wholeNumber(row.birth_month);
  const day = wholeNumber(row.birth_day);
  if (year === null || month === null || day === null) return null;
  if (typeof row.is_leap_month !== "boolean") return null;
  if (row.is_leap_month && calendar !== "lunar") return null;
  const clock = readClock(row.birth_hour, row.birth_minute);
  if (!clock) return null;
  const thisYear = seoulYear(new Date());
  if (year < BIRTH_YEAR_START || year > thisYear) return null;
  const birth: SajuInput = {
    calendar,
    year,
    month,
    day,
    isLeapMonth: row.is_leap_month,
    hour: clock.hour,
    minute: clock.minute,
  };
  try {
    const result = calculateSaju(birth);
    if (!result.ok) return null;
  } catch {
    return null;
  }
  return {
    calendar,
    year,
    month,
    day,
    isLeapMonth: row.is_leap_month,
    hour: clock.hour,
    minute: clock.minute,
    gender,
  };
}

export async function openMemberSession() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user || user.is_anonymous) return null;
  const userId = readUuid(user.id);
  if (!userId) return null;
  return { supabase, userId };
}

export async function readOwnMemberSajuProfile(
  supabase: SessionClient,
  userId: string,
): Promise<SavedBirth | null> {
  try {
    const { data, error } = await supabase
      .from("member_saju_profiles")
      .select(
        "user_id, gender, calendar, birth_year, birth_month, birth_day, is_leap_month, birth_hour, birth_minute",
      )
      .eq("user_id", userId)
      .maybeSingle();
    if (error || !data || typeof data !== "object" || Array.isArray(data)) {
      return null;
    }
    return savedBirthFromRow(data as Record<string, unknown>, userId);
  } catch {
    return null;
  }
}

export async function loadMemberSajuProfile(): Promise<SavedBirth | null> {
  if (!isMemberSajuProfileEnabled()) return null;
  try {
    const session = await openMemberSession();
    if (!session) return null;
    return await readOwnMemberSajuProfile(session.supabase, session.userId);
  } catch {
    return null;
  }
}
