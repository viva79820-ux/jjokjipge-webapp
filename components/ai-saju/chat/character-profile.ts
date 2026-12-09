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
      voice:
        "이직, 사업, 돈 관리, 계약에서 고민되는 점을 말씀해 주시면 하나씩 짚어 드리겠습니다.",
    };
  }
  return aiSajuCharacterByKey[key];
}
