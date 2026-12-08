// 대화 첫 화면의 추천 질문. 마고는 S08 시안 문구를 그대로 둔다.
// 선녀와 토닥은 시안에 질문이 없어 같은 길이의 질문체로 적었다.

import {
  isAiSajuCharacterKey,
  type AiSajuCharacterKey,
} from "@/components/ai-saju/shell/characters";
import type { SajuChatCharacterKey } from "./character-key";

export const CHAT_SUGGESTED_QUESTIONS: Record<
  AiSajuCharacterKey,
  readonly [string, string, string, string]
> = {
  mago: [
    "올해 이직해도 될까요?",
    "올해 재물운은 어때요?",
    "가을에 움직여도 될까요?",
    "제 귀인은 누구예요?",
  ],
  seonnyeo: [
    "올해 인연이 올까요?",
    "그 사람과 잘 맞을까요?",
    "재회해도 될까요?",
    "결혼은 어떻게 볼까요?",
  ],
  todak: [
    "요즘 왜 이렇게 힘들까요?",
    "마음을 어떻게 달래죠?",
    "혼자 있어도 괜찮을까요?",
    "어디부터 말하면 돼요?",
  ],
};

export function suggestedQuestions(
  characterKey: SajuChatCharacterKey,
): readonly string[] {
  return isAiSajuCharacterKey(characterKey)
    ? CHAT_SUGGESTED_QUESTIONS[characterKey]
    : [];
}
