export const SAJU_START_CHARACTERS = {
  newyear: "mago",
  "love-marriage": "seonnyeo",
  "traditional-saju": "dosa",
} as const;

export type SajuStartProductSlug = keyof typeof SAJU_START_CHARACTERS;

export function isSajuStartProductSlug(
  value: unknown,
): value is SajuStartProductSlug {
  return (
    typeof value === "string" && Object.hasOwn(SAJU_START_CHARACTERS, value)
  );
}
