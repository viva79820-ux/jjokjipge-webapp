"use server";

import "server-only";

import type { SavedBirth } from "@/components/ai-saju/birth-date-fields";
import {
  isMemberSajuProfileEnabled,
  MEMBER_SAJU_PROFILE_CONSENT_VERSION,
  openMemberSession,
  parseMemberSajuProfileForm,
  type MemberSajuProfileErrors,
} from "./member-saju-profile";

const DISABLED = "사주 정보 저장을 사용할 수 없어요.";
const SAVE_AUTH = "로그인한 회원만 저장할 수 있어요.";
const SAVE_FAILED = "저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.";
const DELETE_AUTH = "로그인한 회원만 지울 수 있어요.";
const DELETE_FAILED = "지우지 못했어요. 잠시 뒤 다시 시도해 주세요.";

export type SaveMemberSajuProfileState =
  | { ok: true; profile: SavedBirth }
  | { ok: false; errors: MemberSajuProfileErrors };

export type DeleteMemberSajuProfileState =
  { ok: true } | { ok: false; message: string };

export async function saveMemberSajuProfile(
  _previous: SaveMemberSajuProfileState | null,
  form: FormData,
): Promise<SaveMemberSajuProfileState> {
  if (!isMemberSajuProfileEnabled()) {
    return { ok: false, errors: { form: DISABLED } };
  }
  try {
    const session = await openMemberSession();
    if (!session) return { ok: false, errors: { form: SAVE_AUTH } };
    const parsed = parseMemberSajuProfileForm(form);
    if (!parsed.ok) return parsed;
    const value = parsed.value;
    const { error } = await session.supabase
      .from("member_saju_profiles")
      .upsert(
        {
          user_id: session.userId,
          gender: value.gender,
          calendar: value.calendar,
          birth_year: value.year,
          birth_month: value.month,
          birth_day: value.day,
          is_leap_month: value.isLeapMonth,
          birth_hour: value.hour,
          birth_minute: value.minute,
          consent_at: new Date().toISOString(),
          consent_version: MEMBER_SAJU_PROFILE_CONSENT_VERSION,
        },
        { onConflict: "user_id" },
      );
    if (error) {
      console.error("member-saju-profile", "save");
      return { ok: false, errors: { form: SAVE_FAILED } };
    }
    return { ok: true, profile: value };
  } catch {
    console.error("member-saju-profile", "save");
    return { ok: false, errors: { form: SAVE_FAILED } };
  }
}

export async function deleteMemberSajuProfile(): Promise<DeleteMemberSajuProfileState> {
  if (!isMemberSajuProfileEnabled()) {
    return { ok: false, message: DISABLED };
  }
  try {
    const session = await openMemberSession();
    if (!session) return { ok: false, message: DELETE_AUTH };
    const { error } = await session.supabase
      .from("member_saju_profiles")
      .delete()
      .eq("user_id", session.userId);
    if (error) {
      console.error("member-saju-profile", "delete");
      return { ok: false, message: DELETE_FAILED };
    }
    return { ok: true };
  } catch {
    console.error("member-saju-profile", "delete");
    return { ok: false, message: DELETE_FAILED };
  }
}
