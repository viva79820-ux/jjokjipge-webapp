import "server-only";

// 서버 환경변수만 읽는다. "1"일 때만 회원 포인트 조회를 연다.
export function isPointsEnabled() {
  return process.env.POINTS_ENABLED === "1";
}
