"use server";

import "server-only";

import {
  BIRTH_YEAR_START,
  birthDayCount,
  seoulYear,
  type SavedBirth,
} from "@/components/ai-saju/birth-date-fields";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const latestBirthColumns = "user_id, gender, birth_input";
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function readUuid(value: unknown) {
  if (typeof value !== "string") return null;
  const id = value.trim().toLowerCase();
  return uuidPattern.test(id) ? id : null;
}

function readWhole(value: unknown) {
  if (typeof value !== "number" || !Number.isInteger(value)) return null;
  return value;
}

function readSavedBirth(
  row: Record<string, unknown>,
  userId: string,
): SavedBirth | null {
  if (readUuid(row.user_id) !== userId) return null;
  const gender =
    row.gender === "female" || row.gender === "male" ? row.gender : null;
  const birth = row.birth_input;
  if (!gender || !birth || typeof birth !== "object" || Array.isArray(birth)) {
    return null;
  }
  const raw = birth as Record<string, unknown>;
  const calendar =
    raw.calendar === "lunar"
      ? "lunar"
      : raw.calendar === "solar"
        ? "solar"
        : null;
  if (!calendar) return null;
  const year = readWhole(raw.year);
  const month = readWhole(raw.month);
  const day = readWhole(raw.day);
  if (year === null || month === null || day === null) return null;
  const thisYear = seoulYear(new Date());
  if (year < BIRTH_YEAR_START || year > thisYear) return null;
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > birthDayCount(calendar, year, month)) return null;
  if (raw.isLeapMonth !== undefined && typeof raw.isLeapMonth !== "boolean") {
    return null;
  }
  const isLeapMonth = raw.isLeapMonth === true;
  if (isLeapMonth && calendar !== "lunar") return null;
  const hourMissing = raw.hour === null && raw.minute === null;
  const hour = hourMissing ? null : readWhole(raw.hour);
  const minute = hourMissing ? null : readWhole(raw.minute);
  if (!hourMissing && (hour === null || minute === null)) return null;
  if (hour !== null && (hour < 0 || hour > 23)) return null;
  if (minute !== null && (minute < 0 || minute > 59)) return null;
  return {
    calendar,
    year,
    month,
    day,
    isLeapMonth,
    hour,
    minute,
    gender,
  };
}

/**
 * 로그인한 회원 본인의 사주 입력값을 읽는다.
 * 저장 스위치가 켜져 있고 저장한 값이 있으면 그 값을 먼저 쓴다.
 * 없거나 스위치가 꺼져 있으면 가장 최근 대화방 값을 읽는다.
 * 세션 user_id가 없으면 조회하지 않고, 비회원 방과 다른 회원 방은 조건에 넣지 않는다.
 */
export async function loadLatestMemberBirth(): Promise<SavedBirth | null> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (error || !user || user.is_anonymous) return null;
    const userId = readUuid(user.id);
    if (!userId) return null;

    if (process.env.MEMBER_SAJU_PROFILE_ENABLED === "1") {
      const { readOwnMemberSajuProfile } =
        await import("./member-saju-profile");
      const saved = await readOwnMemberSajuProfile(supabase, userId);
      if (saved) return saved;
    }

    const db = createAdminClient();
    const { data, error: readError } = await db
      .from("saju_chat_threads")
      .select(latestBirthColumns)
      .eq("user_id", userId)
      .order("last_used_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (readError || !data || typeof data !== "object" || Array.isArray(data)) {
      return null;
    }
    return readSavedBirth(data as Record<string, unknown>, userId);
  } catch {
    return null;
  }
}
