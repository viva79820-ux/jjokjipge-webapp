import "server-only";

import { isSajuCharacterKey } from "@/lib/ai-saju/character-names";
import { createClient } from "@/lib/supabase/server";
import { requireAdmin } from "./auth";
import type { SajuCharacter } from "./saju-character-rules";

export const sajuCharactersLoadError = "AI 상담사 이름을 불러오지 못했습니다.";

export async function listSajuCharacters(): Promise<SajuCharacter[] | null> {
  if (!(await requireAdmin())) return null;
  const db = await createClient();
  const { data, error } = await db
    .from("saju_characters")
    .select("key, name, updated_at");
  if (error || !data) throw new Error(sajuCharactersLoadError);

  return data.map(({ key, name, updated_at }) => {
    if (
      !isSajuCharacterKey(key) ||
      typeof name !== "string" ||
      typeof updated_at !== "string" ||
      !updated_at
    ) {
      throw new Error(sajuCharactersLoadError);
    }
    return { key, name, updated_at };
  });
}
