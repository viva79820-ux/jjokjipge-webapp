import "server-only";

// 서버 환경변수만 읽는다. "1"일 때만 AI 사주 새 화면을 켠다.
export function isAiSajuEnabled() {
  return process.env.AI_SAJU_ENABLED === "1";
}
