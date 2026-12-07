import "server-only";

// 서버 환경변수만 읽는다. "1"일 때만 AI 사주 새 화면을 켠다.
export function isAiSajuEnabled() {
  return process.env.AI_SAJU_ENABLED === "1";
}

// 대화방은 결과지와 대화 스위치가 둘 다 "1"일 때만 연다. 12/31 가오픈은 결과지만 연다.
export function isAiSajuChatEnabled() {
  return isAiSajuEnabled() && process.env.AI_SAJU_CHAT_ENABLED === "1";
}
