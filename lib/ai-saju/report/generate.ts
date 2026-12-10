// 결제된 주문 하나의 결과지를 만든다.
// 순서는 명식, AI 요청, 응답 검사, 저장, 상태 변경, 비용 기록이다.
// 로그에는 주문 id와 오류 코드만 남긴다.

import "server-only";

import { generateJson } from "@/lib/ai";
import type { AiJsonRequest, AiJsonResult } from "@/lib/ai/types";
import { isMonthlyLimitReached, recordAiUsage } from "@/lib/ai-saju/usage-log";
import type { SajuChart } from "@/lib/saju";
import { createAdminClient } from "@/lib/supabase/admin";

import {
  buildReportRequest,
  type ReportCharacterKey,
  type ReportGender,
  type ReportProductSlug,
} from "./build-request";
import { REPORT_PROMPT_VERSION } from "./prompt-text";
import { omitReportCounselorIntro } from "./prose";
import { validateReportContent } from "./schema";

export type SajuReportGenerateError =
  | "not_found"
  | "not_paid"
  | "in_progress"
  | "limit_reached"
  | "unsupported_product"
  | "ai_failed"
  | "invalid_output"
  | "db_error"
  | "purged";

export type SajuReportGenerateResult =
  | { ok: true; status: "ready" | "already_ready" }
  | { ok: false; error: SajuReportGenerateError };

const REPORT_ATTEMPTS = 2;
const CLAIM_STALE_MS = 5 * 60 * 1000;
const ORDER_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ORDER_COLUMNS =
  "id, product_id, payment_status, report_status, chart, gender, birth_input, personal_purged_at, target_year, updated_at";
const PRODUCT_COLUMNS = "id, slug, character_key, toc";
const REPORT_COLUMNS = "order_id";

type AdminDb = ReturnType<typeof createAdminClient>;

type OrderRow = {
  productId: string;
  paymentStatus: string;
  reportStatus: string;
  chart: unknown;
  gender: string | null;
  targetYear: unknown;
};

type ProductRow = {
  slug: string;
  characterKey: string;
  toc: unknown;
};

type Stage = "open" | "claimed" | "saved";

function logIssue(orderId: string, code: string) {
  console.error("saju_report", {
    orderId,
    code: /^[A-Za-z0-9_]{1,40}$/.test(code) ? code : "unknown",
  });
}

function errorCode(error: unknown): string {
  if (!error || typeof error !== "object" || !("code" in error)) {
    return "unknown";
  }
  const code = error.code;
  if (typeof code !== "string") return "unknown";
  return /^[A-Za-z0-9_]{1,40}$/.test(code) ? code : "unknown";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function integerOf(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value)) return null;
  return value;
}

function solarYear(chart: unknown): number | null {
  if (!isRecord(chart) || !isRecord(chart.solar)) return null;
  return integerOf(chart.solar.year);
}

function tocOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  if (value.some((item) => typeof item !== "string")) return [];
  return value;
}

function isSlug(value: string): value is ReportProductSlug {
  return (
    value === "love-marriage" ||
    value === "newyear" ||
    value === "traditional-saju"
  );
}

function isCharacter(value: string): value is ReportCharacterKey {
  return value === "seonnyeo" || value === "mago" || value === "dosa";
}

function isGender(value: string): value is ReportGender {
  return value === "female" || value === "male";
}

function failure(error: SajuReportGenerateError): SajuReportGenerateResult {
  return { ok: false, error };
}

function isPurgedRecord(data: Record<string, unknown>) {
  if (data.personal_purged_at != null) return true;
  return data.birth_input == null && data.chart == null;
}

function readOrder(data: unknown): OrderRow | null {
  if (!isRecord(data)) return null;
  if (typeof data.product_id !== "string") return null;
  if (typeof data.payment_status !== "string") return null;
  if (typeof data.report_status !== "string") return null;
  if (data.gender != null && typeof data.gender !== "string") return null;
  return {
    productId: data.product_id,
    paymentStatus: data.payment_status,
    reportStatus: data.report_status,
    chart: data.chart ?? null,
    gender: typeof data.gender === "string" ? data.gender : null,
    targetYear: data.target_year,
  };
}

function readProduct(data: unknown): ProductRow | null {
  if (!isRecord(data)) return null;
  if (typeof data.slug !== "string") return null;
  if (typeof data.character_key !== "string") return null;
  return {
    slug: data.slug,
    characterKey: data.character_key,
    toc: data.toc,
  };
}

async function loadOrder(
  db: AdminDb,
  orderId: string,
): Promise<
  | { ok: true; order: OrderRow }
  | { ok: false; error: "not_found" | "db_error" | "purged" }
> {
  try {
    const { data, error } = await db
      .from("saju_orders")
      .select(ORDER_COLUMNS)
      .eq("id", orderId)
      .maybeSingle();
    if (error) {
      logIssue(orderId, errorCode(error));
      return { ok: false, error: "db_error" };
    }
    if (data == null) return { ok: false, error: "not_found" };
    if (isRecord(data) && isPurgedRecord(data)) {
      logIssue(orderId, "purged");
      return { ok: false, error: "purged" };
    }
    const order = readOrder(data);
    if (!order || order.gender == null)
      return { ok: false, error: "not_found" };
    return { ok: true, order };
  } catch (error) {
    logIssue(orderId, errorCode(error));
    return { ok: false, error: "db_error" };
  }
}

async function loadProduct(
  db: AdminDb,
  orderId: string,
  productId: string,
): Promise<
  | { ok: true; product: ProductRow }
  | { ok: false; error: "not_found" | "db_error" }
> {
  try {
    const { data, error } = await db
      .from("saju_products")
      .select(PRODUCT_COLUMNS)
      .eq("id", productId)
      .maybeSingle();
    if (error) {
      logIssue(orderId, errorCode(error));
      return { ok: false, error: "db_error" };
    }
    const product = readProduct(data);
    if (!product) return { ok: false, error: "not_found" };
    return { ok: true, product };
  } catch (error) {
    logIssue(orderId, errorCode(error));
    return { ok: false, error: "db_error" };
  }
}

async function reportExists(
  db: AdminDb,
  orderId: string,
): Promise<{ ok: true; exists: boolean } | { ok: false; error: "db_error" }> {
  try {
    const { data, error } = await db
      .from("saju_reports")
      .select(REPORT_COLUMNS)
      .eq("order_id", orderId)
      .maybeSingle();
    if (error) {
      logIssue(orderId, errorCode(error));
      return { ok: false, error: "db_error" };
    }
    return { ok: true, exists: isRecord(data) };
  } catch (error) {
    logIssue(orderId, errorCode(error));
    return { ok: false, error: "db_error" };
  }
}

async function setReportStatus(
  db: AdminDb,
  orderId: string,
  reportStatus: "ready" | "failed",
): Promise<boolean> {
  try {
    const { error } = await db
      .from("saju_orders")
      .update({ report_status: reportStatus })
      .eq("id", orderId);
    if (error) {
      logIssue(orderId, errorCode(error));
      return false;
    }
    return true;
  } catch (error) {
    logIssue(orderId, errorCode(error));
    return false;
  }
}

function claimFilter(now: number): string {
  const staleBefore = new Date(now - CLAIM_STALE_MS).toISOString();
  return [
    "report_status.eq.none",
    "report_status.eq.failed",
    `and(report_status.eq.generating,updated_at.lte."${staleBefore}")`,
  ].join(",");
}

async function claimGeneration(
  db: AdminDb,
  orderId: string,
): Promise<{ ok: true } | { ok: false; error: "in_progress" | "db_error" }> {
  try {
    const { data, error } = await db
      .from("saju_orders")
      .update({ report_status: "generating" })
      .eq("id", orderId)
      .or(claimFilter(Date.now()))
      .select("id");
    if (error) {
      logIssue(orderId, errorCode(error));
      return { ok: false, error: "db_error" };
    }
    if (!Array.isArray(data) || data.length === 0) {
      return { ok: false, error: "in_progress" };
    }
    return { ok: true };
  } catch (error) {
    logIssue(orderId, errorCode(error));
    return { ok: false, error: "db_error" };
  }
}

async function limitBlocks(orderId: string): Promise<boolean> {
  try {
    return await isMonthlyLimitReached();
  } catch (error) {
    logIssue(orderId, errorCode(error));
    return true;
  }
}

async function rememberUsage(
  orderId: string,
  result: AiJsonResult<unknown>,
): Promise<void> {
  try {
    await recordAiUsage({
      kind: "report",
      orderId,
      result,
      promptVersion: REPORT_PROMPT_VERSION,
    });
  } catch (error) {
    logIssue(orderId, errorCode(error));
  }
}

async function callModel(
  request: AiJsonRequest,
): Promise<AiJsonResult<unknown>> {
  try {
    return await generateJson(request);
  } catch {
    return {
      ok: false,
      error: "provider_error",
      message: "",
      provider: "mock",
      model: "unknown",
      latencyMs: 0,
    };
  }
}

async function insertReport(
  db: AdminDb,
  orderId: string,
  result: Extract<AiJsonResult<unknown>, { ok: true }>,
): Promise<{ ok: true } | { ok: false; code: string }> {
  try {
    const { error } = await db.from("saju_reports").insert({
      order_id: orderId,
      content: result.data,
      provider: result.provider,
      model: result.model,
      input_tokens: result.usage.inputTokens,
      output_tokens: result.usage.outputTokens,
      cost_usd: result.usage.costUsd,
      prompt_version: REPORT_PROMPT_VERSION,
    });
    if (!error) return { ok: true };
    return { ok: false, code: errorCode(error) };
  } catch (error) {
    return { ok: false, code: errorCode(error) };
  }
}

async function finishReady(
  db: AdminDb,
  orderId: string,
  stage: { current: Stage },
): Promise<SajuReportGenerateResult> {
  stage.current = "saved";
  const ready = await setReportStatus(db, orderId, "ready");
  if (!ready) return failure("db_error");
  return { ok: true, status: "ready" };
}

async function generateFromRequest(
  db: AdminDb,
  orderId: string,
  request: AiJsonRequest,
  toc: string[],
  productSlug: ReportProductSlug,
  stage: { current: Stage },
): Promise<SajuReportGenerateResult> {
  let reason: "ai_failed" | "invalid_output" = "ai_failed";
  for (let attempt = 0; attempt < REPORT_ATTEMPTS; attempt += 1) {
    const result = await callModel(request);
    await rememberUsage(orderId, result);
    if (!result.ok) {
      logIssue(orderId, result.error);
      reason = "ai_failed";
      continue;
    }
    const checked = validateReportContent(result.data, toc, productSlug);
    if (!checked.ok) {
      logIssue(orderId, checked.reason);
      reason = "invalid_output";
      continue;
    }
    const saved = await insertReport(db, orderId, {
      ...result,
      data: omitReportCounselorIntro(result.data),
    });
    if (!saved.ok && saved.code !== "23505") {
      logIssue(orderId, "report_insert_failed");
      logIssue(orderId, saved.code);
      const marked = await setReportStatus(db, orderId, "failed");
      if (!marked) return failure("db_error");
      return failure("db_error");
    }
    return finishReady(db, orderId, stage);
  }
  logIssue(
    orderId,
    reason === "invalid_output" ? "report_invalid" : "report_ai_failed",
  );
  const marked = await setReportStatus(db, orderId, "failed");
  if (!marked) return failure("db_error");
  return failure(reason);
}

async function runGeneration(
  orderId: string,
  stage: { current: Stage },
): Promise<SajuReportGenerateResult> {
  const db = createAdminClient();
  const loaded = await loadOrder(db, orderId);
  if (!loaded.ok) return failure(loaded.error);
  const order = loaded.order;
  if (typeof order.gender !== "string") return failure("not_found");

  const productLoaded = await loadProduct(db, orderId, order.productId);
  if (!productLoaded.ok) return failure(productLoaded.error);
  const product = productLoaded.product;

  if (order.paymentStatus !== "paid") return failure("not_paid");

  const existing = await reportExists(db, orderId);
  if (!existing.ok) return failure(existing.error);
  if (existing.exists) {
    if (order.reportStatus !== "ready") {
      const aligned = await setReportStatus(db, orderId, "ready");
      if (!aligned) return failure("db_error");
    }
    return { ok: true, status: "already_ready" };
  }

  if (await limitBlocks(orderId)) {
    logIssue(orderId, "limit_reached");
    const marked = await setReportStatus(db, orderId, "failed");
    if (!marked) return failure("db_error");
    return failure("limit_reached");
  }

  const claimed = await claimGeneration(db, orderId);
  if (!claimed.ok) return failure(claimed.error);
  stage.current = "claimed";

  if (
    !isSlug(product.slug) ||
    !isCharacter(product.characterKey) ||
    (product.slug === "traditional-saju") !== (product.characterKey === "dosa")
  ) {
    logIssue(orderId, "unsupported_product");
    const marked = await setReportStatus(db, orderId, "failed");
    if (!marked) return failure("db_error");
    return failure("unsupported_product");
  }

  const gender = isGender(order.gender) ? order.gender : null;
  const targetYear = integerOf(order.targetYear);
  const birthYear = solarYear(order.chart);
  const toc = tocOf(product.toc);
  if (!gender || targetYear == null || birthYear == null) {
    logIssue(orderId, "out_of_range");
    const marked = await setReportStatus(db, orderId, "failed");
    if (!marked) return failure("db_error");
    return failure("invalid_output");
  }

  const { defaultSajuCharacterNames, getSajuCharacterNames } =
    await import("@/lib/ai-saju/character-names");
  const names = await getSajuCharacterNames().catch(
    () => defaultSajuCharacterNames,
  );
  const built = buildReportRequest({
    productSlug: product.slug,
    characterKey: product.characterKey,
    characterName: names[product.characterKey],
    toc,
    chart: order.chart as SajuChart,
    gender,
    targetYear,
    birthYear,
  });
  if (!built.ok) {
    logIssue(orderId, built.error);
    if (built.error === "purged") return failure("purged");
    const marked = await setReportStatus(db, orderId, "failed");
    if (!marked) return failure("db_error");
    return failure("invalid_output");
  }

  return generateFromRequest(
    db,
    orderId,
    built.request,
    toc,
    product.slug,
    stage,
  );
}

export async function generateSajuReport(
  orderId: string,
): Promise<SajuReportGenerateResult> {
  if (typeof orderId !== "string" || !ORDER_ID_PATTERN.test(orderId)) {
    return failure("not_found");
  }
  const stage: { current: Stage } = { current: "open" };
  try {
    return await runGeneration(orderId, stage);
  } catch (error) {
    logIssue(orderId, errorCode(error));
    if (stage.current === "claimed") {
      try {
        const db = createAdminClient();
        await setReportStatus(db, orderId, "failed");
      } catch (statusError) {
        logIssue(orderId, errorCode(statusError));
      }
    }
    return failure("db_error");
  }
}
