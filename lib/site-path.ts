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

export function isAiSajuResultPath(pathname: string | null) {
  if (!pathname) return false;
  const path = pathname.split("?")[0]?.split("#")[0] ?? "";
  const normalized =
    path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
  return normalized === "/ai-saju/result";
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

export function hidesSharedSiteChrome(pathname: string | null) {
  return (
    isCounselorDetailPath(pathname) ||
    isAiSajuResultPath(pathname) ||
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
