import {
  introOnlyCharacters,
  isIntroOnlyCharacterKey,
} from "@/components/ai-saju/characters/intro-only-characters";
import { aiSajuCharacterByKey } from "@/components/ai-saju/shell/characters";
import type { SajuChatCharacterKey } from "@/lib/ai-saju/chat/character-key";

export function chatCharacterProfile(key: SajuChatCharacterKey) {
  if (isIntroOnlyCharacterKey(key)) {
    const { name, dutyLine } = introOnlyCharacters[key];
    return { name, voice: dutyLine };
  }
  if (key === "dosa") {
    return {
      name: aiSajuCharacterByKey.dosa.name,
      voice: "이직, 사업, 돈 관리, 계약 중 어떤 고민을 먼저 살펴볼까요?",
    };
  }
  return aiSajuCharacterByKey[key];
}
