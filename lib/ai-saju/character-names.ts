import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { createPublicClient } from "@/lib/supabase/public";

export const AI_SAJU_CHARACTERS_TAG = "ai-saju-characters";

export const defaultSajuCharacterNames = {
  mago: "마고할머니",
  seonnyeo: "선녀보살",
  todak: "토닥이(마음천사)",
  cheongnam: "청남보살",
  dosa: "쪽집게도사",
  dasibom: "다시봄(재회천사)",
} as const;

export type SajuCharacterKey = keyof typeof defaultSajuCharacterNames;
export const sajuCharacterKeys = Object.keys(
  defaultSajuCharacterNames,
) as SajuCharacterKey[];

export function isSajuCharacterKey(key: unknown): key is SajuCharacterKey {
  return (
    typeof key === "string" && Object.hasOwn(defaultSajuCharacterNames, key)
  );
}

export async function getSajuCharacterNames(): Promise<
  Record<SajuCharacterKey, string>
> {
  "use cache";
  cacheLife("hours");
  cacheTag(AI_SAJU_CHARACTERS_TAG);

  const names: Record<SajuCharacterKey, string> = {
    ...defaultSajuCharacterNames,
  };
  try {
    const { data, error } = await createPublicClient()
      .from("saju_characters")
      .select("key, name");
    if (!error && data) {
      for (const { key, name } of data) {
        if (isSajuCharacterKey(key) && typeof name === "string" && name) {
          names[key] = name;
        }
      }
    }
  } catch {
    // The public names remain available when the database cannot be reached.
  }
  return names;
}
