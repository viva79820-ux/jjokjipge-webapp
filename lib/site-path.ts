// Active router pathname only. Hidden Activity pages stay in the DOM,
// so detail chrome must not be inferred from elements inside the document.
export function isCounselorDetailPath(pathname: string | null) {
  if (!pathname) return false;
  const path = pathname.split("?")[0]?.split("#")[0] ?? "";
  const normalized =
    path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
  const parts = normalized.split("/");
  return parts.length === 3 && parts[0] === "" && parts[1] === "consult";
}

export function isClassDetailPath(pathname: string | null) {
  if (!pathname) return false;
  const path = pathname.split("?")[0]?.split("#")[0] ?? "";
  const normalized =
    path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
  const parts = normalized.split("/");
  return parts.length === 3 && parts[0] === "" && parts[1] === "class";
}

function normalizedPathname(pathname: string | null) {
  if (!pathname) return "";
  const path = pathname.split("?")[0]?.split("#")[0] ?? "";
  return path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
}

const reportOrderIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// 06 결과지는 뒤로와 "결과지" 머리줄을 따로 쓴다.
export function isAiSajuReportPath(pathname: string | null) {
  const parts = normalizedPathname(pathname).split("/");
  return (
    parts.length === 4 &&
    parts[0] === "" &&
    parts[1] === "ai-saju" &&
    parts[2] === "report" &&
    reportOrderIdPattern.test(parts[3] ?? "")
  );
}

// 결제 복귀는 결과지를 만드는 동안 "결과지" 머리줄을 따로 쓴다.
// 하단 메뉴는 여기서 숨기지 않는다.
export function isAiSajuPayReturnPath(pathname: string | null) {
  return normalizedPathname(pathname) === "/ai-saju/pay/return";
}

export function hidesSharedSiteChrome(pathname: string | null) {
  return (
    isCounselorDetailPath(pathname) ||
    isAiSajuReportPath(pathname) ||
    isClassDetailPath(pathname)
  );
}

export function isAiSajuSectionPath(pathname: string | null) {
  const path = normalizedPathname(pathname);
  return path === "/ai-saju" || path.startsWith("/ai-saju/");
}

// 사이트 하단 바만 숨긴다. 헤더와 상단 6개 메뉴는 그대로 둔다.
// 스위치가 꺼져 있으면 숨기지 않는다.
export function hidesSiteBottomBar(
  pathname: string | null,
  aiSajuEnabled: boolean,
) {
  if (!aiSajuEnabled) return false;
  return isAiSajuSectionPath(pathname);
}

// lib/ai-saju/chat/character-key.ts의 CHAT_CHARACTER_KEYS와 같다.
// 이 파일은 기존 검사가 import 없이 불러서, 키 목록을 여기서 다시 적는다.
const aiSajuChatRoomKeys = new Set([
  "mago",
  "seonnyeo",
  "todak",
  "cheongnam",
  "dosa",
  "dasibom",
]);

// 대화방(/ai-saju/chat/상담사)만. 대화 목록과 이용권·기록 화면은 포함하지 않는다.
export function isAiSajuChatRoomPath(pathname: string | null) {
  const parts = normalizedPathname(pathname).split("/");
  return (
    parts.length === 4 &&
    parts[0] === "" &&
    parts[1] === "ai-saju" &&
    parts[2] === "chat" &&
    aiSajuChatRoomKeys.has(parts[3] ?? "")
  );
}

// 클래스 상세, 결과지, 결제 복귀, 로그인 화면은 넓은 창에서도 PC 헤더를 두지 않는다.
// 상담사 상세(/consult/[id], 예약 /book 제외)는 여기 포함하지 않는다.
export function hidesPcSiteHeader(pathname: string | null) {
  return (
    isClassDetailPath(pathname) ||
    isAiSajuReportPath(pathname) ||
    isAiSajuPayReturnPath(pathname) ||
    hidesMemberAuthSiteHeader(pathname)
  );
}

export function hidesMemberAuthSiteHeader(pathname: string | null) {
  if (!pathname) return false;
  const path = pathname.split("?")[0]?.split("#")[0] ?? "";
  const normalized =
    path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
  return (
    normalized === "/login" ||
    normalized === "/signup" ||
    normalized === "/forgot-password"
  );
}
