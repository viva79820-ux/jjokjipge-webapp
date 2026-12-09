"use server";

import { revalidatePath, updateTag } from "next/cache";
import { AI_SAJU_CHARACTERS_TAG } from "@/lib/ai-saju/character-names";
import { createClient } from "@/lib/supabase/server";
import { requireAdmin } from "./auth";
import { parseSajuCharacterForm } from "./saju-character-rules";

export type SajuCharacterActionState =
  | { success: true; message: string; updatedAt: string }
  | { success: false; message: string; conflict?: true; nameInvalid?: true };

const denied = {
  success: false,
  message: "관리자 권한이 필요합니다.",
} as const;
const saveError = {
  success: false,
  message: "이름을 저장하지 못했습니다. 다시 시도해 주세요.",
} as const;

export async function updateSajuCharacterName(
  _previous: SajuCharacterActionState,
  form: FormData,
): Promise<SajuCharacterActionState> {
  if (!(await requireAdmin())) return denied;
  if (!(form instanceof FormData)) {
    return { success: false, message: "요청 내용을 다시 확인해 주세요." };
  }
  const parsed = parseSajuCharacterForm(form);
  if (!("value" in parsed)) return { success: false, ...parsed };

  const { key, name, updated_at } = parsed.value;
  let updatedAt: string;
  try {
    const db = await createClient();
    const { data, error } = await db
      .from("saju_characters")
      .update({ name })
      .eq("key", key)
      .eq("updated_at", updated_at)
      .select("updated_at");
    if (error) return error.code === "42501" ? denied : saveError;

    if (!data?.length) {
      const { data: existing, error: lookupError } = await db
        .from("saju_characters")
        .select("key")
        .eq("key", key)
        .maybeSingle();
      if (lookupError) return saveError;
      if (!existing) {
        return { success: false, message: "AI 상담사를 찾을 수 없습니다." };
      }
      return {
        success: false,
        conflict: true,
        message:
          "다른 관리자 화면에서 먼저 저장한 내용이 있어요. 새로고침해서 최신 내용을 확인한 뒤 다시 저장해 주세요.",
      };
    }

    if (typeof data[0].updated_at !== "string" || !data[0].updated_at) {
      return saveError;
    }
    updatedAt = data[0].updated_at;
  } catch {
    return saveError;
  }

  updateTag(AI_SAJU_CHARACTERS_TAG);
  revalidatePath("/admin/saju-characters");
  revalidatePath("/ai-saju");
  return { success: true, message: "이름을 저장했습니다.", updatedAt };
}
