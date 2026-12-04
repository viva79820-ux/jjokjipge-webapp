export type SajuReportStatus = "none" | "generating" | "ready" | "failed";

export type ListedOrder = {
  id: string;
  productName: string;
  paidAt: string;
  reportStatus: SajuReportStatus;
  expiresAt: string;
};

const LOOKUP_LOCK_PHRASE = "10분 동안 조회할 수 없어요";
const orderIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isLookupLockedMessage(message: string) {
  return message.includes(LOOKUP_LOCK_PHRASE);
}

export function lookupLockMessage(message: string, phone: string) {
  return `${message} 급하면 ${phone}로 문의해 주세요.`;
}

export function reportPath(id: string) {
  if (!orderIdPattern.test(id)) return null;
  return `/ai-saju/report/${id}`;
}

export function listHeading(count: number) {
  return `내 결과지 ${count}건`;
}

function seoulDateParts(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  const year = read("year");
  const month = read("month");
  const day = read("day");
  if (!year || !month || !day) return null;
  return { year, month, day };
}

export function formatPaidDate(iso: string) {
  const parts = seoulDateParts(iso);
  if (!parts) return "";
  return `${parts.year}.${parts.month}.${parts.day}`;
}

export function formatExpiresDate(iso: string) {
  const parts = seoulDateParts(iso);
  if (!parts) return "";
  return `${parts.year}년 ${Number(parts.month)}월 ${Number(parts.day)}일`;
}

export function paidLine(paidAt: string) {
  return `· 결제 ${formatPaidDate(paidAt)}`;
}

export function isOrderExpired(expiresAt: string, now: number) {
  const time = new Date(expiresAt).getTime();
  return Number.isNaN(time) || time <= now;
}

export function orderStatusLine(
  order: { reportStatus: SajuReportStatus; expiresAt: string },
  now: number,
) {
  if (isOrderExpired(order.expiresAt, now)) return "다시 보기 기간이 끝났어요";
  if (order.reportStatus === "ready") {
    return `${formatExpiresDate(order.expiresAt)}까지 볼 수 있어요`;
  }
  if (order.reportStatus === "failed") return "만들지 못했어요";
  return "만드는 중이에요";
}

export function orderActionLabel(status: SajuReportStatus) {
  if (status === "ready") return "결과지 열기";
  if (status === "failed") return "상태 확인";
  return "만드는 중 · 상태 확인";
}

export function orderActionVariant(
  status: SajuReportStatus,
): "primary" | "secondary" {
  return status === "ready" ? "primary" : "secondary";
}
