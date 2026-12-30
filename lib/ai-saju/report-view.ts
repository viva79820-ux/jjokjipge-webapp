import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { branchInfo, stemInfo } from "@/lib/saju/characters";
import type { SajuChart } from "@/lib/saju";
import { hasSajuAccess } from "./access";
import type { AiSajuProductCharacterKey } from "./product-detail";
import type { SajuReportMonth, SajuReportSection } from "./report/schema";
import {
  buildReportVisualData,
  resolveReportChart,
  type ReportVisualData,
} from "./report/visual-data";

const orderColumns =
  "id, order_no, product_name, target_year, customer_name, gender, birth_input, chart, personal_purged_at, payment_method, payment_status, paid_at, expires_at, report_status, product_id, user_id";
const productColumns = "character_key, toc, slug";
const reportColumns = "content";

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const slugPattern = /^[a-z0-9-]{1,50}$/;
const orderNoPattern =
  /^A-[0-9]{8}-([0-9]{3}[1-9]|[0-9]{2}[1-9][0-9]|[0-9][1-9][0-9]{2}|[1-9][0-9]{3,9})$/;
const characterKeys = new Set(["mago", "seonnyeo", "todak"]);
const reportStatuses = new Set<SajuReportStatus>([
  "none",
  "generating",
  "ready",
  "failed",
]);
const paymentStatuses = new Set(["pending", "paid", "cancelled", "refunded"]);
const pillarFields = [
  ["시주", "hour"],
  ["일주", "day"],
  ["월주", "month"],
  ["연주", "year"],
] as const;

type SajuReportStatus = "none" | "generating" | "ready" | "failed";
export type SajuPaymentMethod =
  | "bank_transfer"
  | "portone_test"
  | "portone_live"
  | "kcp_test"
  | "kcp_live"
  | "points";
type PillarPosition = (typeof pillarFields)[number][0];
type ViewError =
  "invalid" | "no_access" | "not_found" | "not_paid" | "refunded" | "expired";

export type SajuReportPillar = {
  position: PillarPosition;
  hanja: string | null;
};

export type SajuReportViewContent = {
  title: string;
  headline?: string;
  summary: string;
  summaryHighlight?: string;
  sections: SajuReportSection[];
  closing: string;
};

export type SajuReportMonthCell = {
  label: string;
  keyword: string;
  tone: SajuReportMonth["tone"];
};

export type SajuReportQuarterCell = {
  label: string;
  task: string;
};

export type SajuReportView = {
  orderId: string;
  orderNo: string;
  productSlug: string;
  productName: string;
  characterKey: AiSajuProductCharacterKey;
  targetYear: number;
  customerName: string;
  paymentMethod: SajuPaymentMethod;
  paidAt: string;
  expiresAt: string;
  reportStatus: SajuReportStatus;
  birthLabel: string;
  pillars: SajuReportPillar[];
  report: SajuReportViewContent | null;
  monthCells: SajuReportMonthCell[] | null;
  quarterCells: SajuReportQuarterCell[] | null;
  visuals: ReportVisualData | null;
};

export type SajuReportViewResult =
  { ok: true; view: SajuReportView } | { ok: false; error: ViewError };

type DbResult = {
  data: unknown;
  error: { code?: string } | null;
};

interface RowQuery extends PromiseLike<DbResult> {
  eq(column: string, value: string): RowQuery;
  maybeSingle(): Promise<DbResult>;
}

type AdminDb = {
  from(table: string): {
    select(columns: string): RowQuery;
  };
};

type BirthInput = {
  calendar: "solar" | "lunar";
  year: number;
  month: number;
  day: number;
  isLeapMonth: boolean;
  hour: number | null;
  minute: number | null;
};

function adminDb() {
  return createAdminClient() as unknown as AdminDb;
}

function fail(orderId: string, error: ViewError): SajuReportViewResult {
  console.error("saju-report-view", orderId, error);
  return { ok: false, error };
}

function errorCode(error: unknown) {
  if (!error || typeof error !== "object" || !("code" in error)) {
    return "unknown";
  }
  const code = error.code;
  return typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)
    ? code
    : "unknown";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readUuid(value: unknown) {
  if (typeof value !== "string") return null;
  const id = value.trim().toLowerCase();
  return uuidPattern.test(id) ? id : null;
}

function readText(value: unknown, maximum: number) {
  if (typeof value !== "string") return null;
  if (value !== value.trim() || !/\S/.test(value)) return null;
  if (Array.from(value).length > maximum) return null;
  return value;
}

function readTime(value: unknown) {
  if (typeof value !== "string" || value.trim() === "") return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

function readWhole(value: unknown, min: number, max: number) {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) return null;
  if (value < min || value > max) return null;
  return value;
}

function twoDigits(value: number) {
  return value < 10 ? `0${value}` : String(value);
}

function isPersonalPurged(row: Record<string, unknown>) {
  if (row.personal_purged_at != null) return true;
  return row.birth_input == null && row.chart == null;
}

function readBirth(value: unknown): BirthInput | null {
  if (!isRecord(value)) return null;
  const calendar = value.calendar;
  if (calendar !== "solar" && calendar !== "lunar") return null;
  const year = readWhole(value.year, 1900, 2099);
  const month = readWhole(value.month, 1, 12);
  const day = readWhole(value.day, 1, 31);
  if (year === null || month === null || day === null) return null;
  const leap = value.isLeapMonth;
  if (leap !== undefined && typeof leap !== "boolean") return null;
  const hourUnknown = value.hour === null && value.minute === null;
  const hour = hourUnknown ? null : readWhole(value.hour, 0, 23);
  const minute = hourUnknown ? null : readWhole(value.minute, 0, 59);
  if (!hourUnknown && (hour === null || minute === null)) return null;
  return {
    calendar,
    year,
    month,
    day,
    isLeapMonth: leap === true,
    hour,
    minute,
  };
}

function birthLabel(birth: BirthInput, gender: "female" | "male") {
  const calendar =
    birth.calendar === "lunar"
      ? birth.isLeapMonth
        ? "음력(윤)"
        : "음력"
      : "양력";
  const date = `${birth.year}.${twoDigits(birth.month)}.${twoDigits(birth.day)}`;
  const time =
    birth.hour === null || birth.minute === null
      ? "시간 모름"
      : `${twoDigits(birth.hour)}:${twoDigits(birth.minute)}`;
  const who = gender === "female" ? "여성" : "남성";
  return `${calendar} ${date} · ${time} · ${who}`;
}

function readHanja(value: unknown) {
  if (!isRecord(value)) return null;
  const stem = value.stem;
  const branch = value.branch;
  if (typeof stem !== "string" || typeof branch !== "string") return null;
  if (!stemInfo(stem) || !branchInfo(branch)) return null;
  return `${stem}${branch}`;
}

function readPillars(chart: unknown, birth: BirthInput) {
  if (!isRecord(chart)) return null;
  const unknown = birth.hour === null || birth.minute === null;
  const pillars: SajuReportPillar[] = [];
  for (const [position, field] of pillarFields) {
    const value = chart[field];
    if (position === "시주") {
      if (unknown) {
        pillars.push({ position, hanja: null });
        continue;
      }
      const hanja = readHanja(value);
      if (!hanja) return null;
      pillars.push({ position, hanja });
      continue;
    }
    const hanja = readHanja(value);
    if (!hanja) return null;
    pillars.push({ position, hanja });
  }
  return pillars;
}

function readToc(value: unknown) {
  if (!Array.isArray(value) || value.length > 10) return null;
  if (!value.every((item) => typeof item === "string")) return null;
  return value as string[];
}

function isReportCharacterKey(
  slug: string,
  key: unknown,
): key is AiSajuProductCharacterKey {
  if (slug === "traditional-saju") return key === "dosa";
  return typeof key === "string" && characterKeys.has(key);
}

const monthLabels = [
  "2월",
  "3월",
  "4월",
  "5월",
  "6월",
  "7월",
  "8월",
  "9월",
  "10월",
  "11월",
  "12월",
  "이듬해 1월",
] as const;

const quarterLabels = ["1분기", "2분기", "3분기", "4분기"] as const;

type ReadReport = {
  report: SajuReportViewContent;
  months: unknown;
  quarters: unknown;
};

function readOptionalText(value: unknown) {
  if (typeof value !== "string" || value === "") return null;
  return value;
}

function readContainedText(text: string, value: unknown) {
  const phrase = readOptionalText(value);
  if (!phrase || !text.includes(phrase)) return null;
  return phrase;
}

function readSection(value: unknown): SajuReportSection | null {
  if (!isRecord(value)) return null;
  const heading = value.heading;
  const body = value.body;
  const question = value.question;
  const answer = value.answer;
  if (
    typeof heading !== "string" ||
    typeof body !== "string" ||
    typeof question !== "string" ||
    typeof answer !== "string" ||
    heading === "" ||
    body === "" ||
    question === "" ||
    answer === ""
  ) {
    return null;
  }
  const section: SajuReportSection = { heading, body, question, answer };
  const highlight = readContainedText(body, value.highlight);
  if (highlight) section.highlight = highlight;
  return section;
}

function readMonthCells(
  productSlug: string,
  months: unknown,
): SajuReportMonthCell[] | null {
  if (
    productSlug !== "newyear" ||
    !Array.isArray(months) ||
    months.length !== monthLabels.length
  ) {
    return null;
  }
  const cells: SajuReportMonthCell[] = [];
  for (let index = 0; index < months.length; index += 1) {
    const month = months[index];
    if (!isRecord(month)) return null;
    const keyword = month.keyword;
    const tone = month.tone;
    if (typeof keyword !== "string") return null;
    const length = Array.from(keyword).length;
    if (length < 1 || length > 4) return null;
    if (tone !== "good" && tone !== "steady" && tone !== "care") return null;
    const label = monthLabels[index];
    if (!label) return null;
    cells.push({ label, keyword, tone });
  }
  return cells;
}

function readQuarterCells(
  productSlug: string,
  quarters: unknown,
): SajuReportQuarterCell[] | null {
  if (
    productSlug !== "newyear" ||
    !Array.isArray(quarters) ||
    quarters.length !== quarterLabels.length
  ) {
    return null;
  }
  const cells: SajuReportQuarterCell[] = [];
  for (let index = 0; index < quarters.length; index += 1) {
    const quarter = quarters[index];
    if (!isRecord(quarter)) return null;
    const task = quarter.task;
    if (typeof task !== "string" || task === "") return null;
    const label = quarterLabels[index];
    if (!label) return null;
    cells.push({ label, task });
  }
  return cells;
}

function readReport(value: unknown): ReadReport | null {
  if (!isRecord(value) || !isRecord(value.content)) return null;
  const content = value.content;
  const title = content.title;
  const summary = content.summary;
  const closing = content.closing;
  if (
    typeof title !== "string" ||
    typeof summary !== "string" ||
    typeof closing !== "string" ||
    title === "" ||
    summary === "" ||
    closing === "" ||
    !Array.isArray(content.sections)
  ) {
    return null;
  }
  const sections: SajuReportSection[] = [];
  for (const section of content.sections) {
    const read = readSection(section);
    if (!read) return null;
    sections.push(read);
  }
  const report: SajuReportViewContent = {
    title,
    summary,
    sections,
    closing,
  };
  const headline = readOptionalText(content.headline);
  if (headline) report.headline = headline;
  const summaryHighlight = readContainedText(
    summary,
    content.summary_highlight,
  );
  if (summaryHighlight) report.summaryHighlight = summaryHighlight;
  return {
    report,
    months: content.months,
    quarters: content.quarters,
  };
}

export function readSajuReportPayment(
  row: Record<string, unknown>,
  now: number,
) {
  const paymentMethod = row.payment_method;
  const status = row.payment_status;
  if (
    (paymentMethod !== "bank_transfer" &&
      paymentMethod !== "portone_test" &&
      paymentMethod !== "portone_live" &&
      paymentMethod !== "kcp_test" &&
      paymentMethod !== "kcp_live" &&
      paymentMethod !== "points") ||
    typeof status !== "string" ||
    !paymentStatuses.has(status)
  ) {
    return { ok: false, error: "invalid" } as const;
  }
  if (status === "refunded") return { ok: false, error: "refunded" } as const;
  if (status !== "paid") return { ok: false, error: "not_paid" } as const;

  const paidAt = readTime(row.paid_at);
  const expiresAt = readTime(row.expires_at);
  if (!paidAt || !expiresAt) return { ok: false, error: "invalid" } as const;
  if (Date.parse(expiresAt) <= now || row.personal_purged_at != null) {
    return { ok: false, error: "expired" } as const;
  }
  return { ok: true, paymentMethod, paidAt, expiresAt } as const;
}

export async function getSajuSessionUserId() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error?.name === "AuthSessionMissingError") return null;
  if (error) throw new Error("auth");
  if (!data.user) return null;
  const id = readUuid(data.user.id);
  if (!id) throw new Error("auth");
  return id;
}

export function canAccessSajuOrder(
  row: Record<string, unknown>,
  userId: string | null,
  cookieAccess: boolean,
) {
  if (userId !== null && readUuid(row.user_id) === userId) return true;
  // 탈퇴로 회원 연결이 사라져도 포인트 주문은 열람 쿠키로 열지 않는다.
  if (row.payment_method === "points") return false;
  // 카드 결제 복귀는 열람 쿠키를 사용한다. 회원 무통장 주문은 세션으로만 연다.
  return (
    cookieAccess &&
    (row.payment_method !== "bank_transfer" || row.user_id === null)
  );
}

async function selectOne(
  table: string,
  columns: string,
  column: string,
  value: string,
) {
  return adminDb().from(table).select(columns).eq(column, value).maybeSingle();
}

function logQueryError(orderId: string, error: unknown) {
  console.error("saju-report-view", orderId, errorCode(error));
}

/**
 * 쿠키로 열람이 허용됐거나 로그인한 회원 본인의 결제 주문이면 결과지 화면 데이터를 돌려준다.
 */
export async function getSajuReportView(
  orderId: string,
): Promise<SajuReportViewResult> {
  const id = readUuid(orderId);
  if (!id) {
    console.error("saju-report-view", "invalid");
    return { ok: false, error: "invalid" };
  }

  try {
    const [cookieAccess, userId, orderResult] = await Promise.all([
      hasSajuAccess(id),
      getSajuSessionUserId().catch(() => null),
      selectOne("saju_orders", orderColumns, "id", id),
    ]);
    if (orderResult.error) {
      logQueryError(id, orderResult.error);
      return { ok: false, error: "invalid" };
    }
    if (orderResult.data == null)
      return fail(id, cookieAccess ? "not_found" : "no_access");
    if (!isRecord(orderResult.data)) return fail(id, "invalid");

    const row = orderResult.data;
    if (!canAccessSajuOrder(row, userId, cookieAccess))
      return fail(id, "no_access");

    const payment = readSajuReportPayment(row, Date.now());
    if (!payment.ok) return fail(id, payment.error);
    if (isPersonalPurged(row)) return fail(id, "expired");

    const productId = readUuid(row.product_id);
    const orderNo = typeof row.order_no === "string" ? row.order_no : "";
    const productName = readText(row.product_name, 100);
    const customerName = readText(row.customer_name, 30);
    const gender =
      row.gender === "female" || row.gender === "male" ? row.gender : null;
    const targetYear = readWhole(row.target_year, 2026, 2100);
    const reportStatus =
      typeof row.report_status === "string" &&
      reportStatuses.has(row.report_status as SajuReportStatus)
        ? (row.report_status as SajuReportStatus)
        : null;
    const birth = readBirth(row.birth_input);
    const chart = birth
      ? reportStatus === "ready"
        ? resolveReportChart(row.chart, birth)
        : row.chart
      : null;
    const pillars = birth ? readPillars(chart, birth) : null;
    if (
      !productId ||
      !orderNoPattern.test(orderNo) ||
      !productName ||
      !customerName ||
      !gender ||
      targetYear === null ||
      !reportStatus ||
      !birth ||
      !pillars
    ) {
      return fail(id, "invalid");
    }

    const [productResult, reportResult] = await Promise.all([
      selectOne("saju_products", productColumns, "id", productId),
      selectOne("saju_reports", reportColumns, "order_id", id),
    ]);
    if (productResult.error) {
      logQueryError(id, productResult.error);
      return { ok: false, error: "invalid" };
    }
    if (reportResult.error) {
      logQueryError(id, reportResult.error);
      return { ok: false, error: "invalid" };
    }
    if (!isRecord(productResult.data)) return fail(id, "invalid");
    const slug = productResult.data.slug;
    const characterKey = productResult.data.character_key;
    const toc = readToc(productResult.data.toc);
    if (
      typeof slug !== "string" ||
      !slugPattern.test(slug) ||
      !isReportCharacterKey(slug, characterKey) ||
      !toc
    ) {
      return fail(id, "invalid");
    }

    const stored =
      reportResult.data == null ? null : readReport(reportResult.data);
    if (reportResult.data != null && !stored) return fail(id, "invalid");

    const visuals =
      stored &&
      reportStatus === "ready" &&
      (slug === "newyear" || slug === "traditional-saju")
        ? buildReportVisualData({
            chart: {
              ...(chart as SajuChart),
              hour: pillars[0].hanja ? (chart as SajuChart).hour : null,
            },
            birth,
            gender,
            productSlug: slug,
            targetYear,
          })
        : null;

    return {
      ok: true,
      view: {
        orderId: id,
        orderNo,
        productSlug: slug,
        productName,
        characterKey,
        targetYear,
        customerName,
        paymentMethod: payment.paymentMethod,
        paidAt: payment.paidAt,
        expiresAt: payment.expiresAt,
        reportStatus,
        birthLabel: birthLabel(birth, gender),
        pillars,
        report: stored ? stored.report : null,
        monthCells: stored ? readMonthCells(slug, stored.months) : null,
        quarterCells: stored ? readQuarterCells(slug, stored.quarters) : null,
        visuals,
      },
    };
  } catch {
    return fail(id, "invalid");
  }
}
