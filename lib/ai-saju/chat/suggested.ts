// 대화 첫 화면의 추천 질문. 마고는 S08 시안 문구를 그대로 둔다.
// 선녀, 토닥, 청남, 도사, 다시봄은 시안에 질문이 없어 같은 길이의 질문체로 적었다.

import type { SajuChatCharacterKey } from "./character-key";

export const CHAT_SUGGESTED_QUESTIONS: Record<
  SajuChatCharacterKey,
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
  cheongnam: [
    "올해 전체 흐름은 어때요?",
    "가족 관계가 풀릴까요?",
    "우리 궁합은 어떤가요?",
    "사업을 시작해도 될까요?",
  ],
  dosa: [
    "제게 맞는 일은 뭘까요?",
    "올해 돈이 들어올까요?",
    "이 계약 해도 될까요?",
    "사업을 넓혀도 될까요?",
  ],
  dasibom: [
    "그 사람과 다시 만날까요?",
    "먼저 연락해도 될까요?",
    "이별을 어떻게 정리하죠?",
    "새 인연은 언제 올까요?",
  ],
};

export function suggestedQuestions(
  characterKey: SajuChatCharacterKey,
): readonly string[] {
  return CHAT_SUGGESTED_QUESTIONS[characterKey];
}
