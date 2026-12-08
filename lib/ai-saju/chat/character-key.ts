export const CHAT_CHARACTER_KEYS = [
  "mago",
  "seonnyeo",
  "todak",
  "cheongnam",
  "dosa",
  "dasibom",
] as const;

export type SajuChatCharacterKey = (typeof CHAT_CHARACTER_KEYS)[number];

export function isSajuChatCharacterKey(
  value: string,
): value is SajuChatCharacterKey {
  return CHAT_CHARACTER_KEYS.some((key) => key === value);
}
