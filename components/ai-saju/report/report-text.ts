import type { AiSajuProductCharacterKey } from "@/lib/ai-saju/product-detail";
import type { ReportVisualData } from "@/lib/ai-saju/report/visual-data";

export type ReportCharacterKey = AiSajuProductCharacterKey;

export type ReportPillar = {
  position: "시주" | "일주" | "월주" | "연주";
  hanja: string | null;
};

export type ReportSection = {
  heading: string;
  body: string;
  highlight?: string;
  question: string;
  answer: string;
};

export type ReportMonthCell = {
  label: string;
  keyword: string;
  tone: "good" | "steady" | "care";
};

export type ReportQuarterCell = {
  label: string;
  task: string;
};

export type ReportDocument = {
  headline?: string;
  summary: string;
  summaryHighlight?: string;
  sections: ReportSection[];
  closing: string;
};

export type ReportScreenData = {
  productSlug: string;
  productName: string;
  characterKey: ReportCharacterKey;
  targetYear: number;
  customerName: string;
  paidAt: string;
  expiresAt: string;
  birthLabel: string;
  pillars: ReportPillar[];
  report: ReportDocument;
  monthCells: ReportMonthCell[] | null;
  quarterCells: ReportQuarterCell[] | null;
  visuals: ReportVisualData | null;
};

export const reportReadingClass = "text-body break-keep wrap-anywhere";

const seoulDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "numeric",
  day: "numeric",
});

function seoulYmd(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts = seoulDate.formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  if (!year || !month || !day) return null;
  return { year, month: Number(month), day: Number(day) };
}

export function reportProductLabel(
  productSlug: string,
  productName: string,
  targetYear: number,
) {
  if (productSlug === "newyear") return `${targetYear}년 신년운세`;
  return productName;
}

export function reportScreenTitle(
  productSlug: string,
  customerName: string,
  targetYear: number,
) {
  if (productSlug === "newyear") return `${customerName}님의 ${targetYear}년`;
  if (productSlug === "love-marriage") {
    return `${customerName}님의 애정·결혼운`;
  }
  if (productSlug === "traditional-saju") {
    return `${customerName}님의 정통 종합사주`;
  }
  return `${customerName}님의 사주`;
}

export function reportHeadlineLabel(productSlug: string, targetYear: number) {
  if (productSlug === "newyear") return `${targetYear}년 한 줄 풀이`;
  return "한 줄 풀이";
}

export function showsHeadline(
  headline: string | undefined,
): headline is string {
  return typeof headline === "string" && headline.length > 0;
}

export function showsMonthCells(
  productSlug: string,
  monthCells: readonly ReportMonthCell[] | null,
): monthCells is readonly ReportMonthCell[] {
  return (
    productSlug === "newyear" && monthCells !== null && monthCells.length > 0
  );
}

export function showsQuarterCells(
  productSlug: string,
  quarterCells: readonly ReportQuarterCell[] | null,
): quarterCells is readonly ReportQuarterCell[] {
  return (
    productSlug === "newyear" &&
    quarterCells !== null &&
    quarterCells.length > 0
  );
}

// 다시 보기 기한. 서울 기준 "2027년 12월 31일".
export function formatReportExpiryDate(iso: string) {
  const parts = seoulYmd(iso);
  if (!parts) return "";
  return `${parts.year}년 ${parts.month}월 ${parts.day}일`;
}

// 결제일. 서울 기준 "2026.12.31".
export function formatReportPaidDate(iso: string) {
  const parts = seoulYmd(iso);
  if (!parts) return "";
  const month = String(parts.month).padStart(2, "0");
  const day = String(parts.day).padStart(2, "0");
  return `${parts.year}.${month}.${day}`;
}
