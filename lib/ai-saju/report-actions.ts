"use server";

import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

import { grantSajuAccess, hasSajuAccess } from "./access";
import { confirmSajuPayment } from "./order-actions";
import { generateSajuReport } from "./report";

const invalidOrderMessage = "주문을 확인해 주세요.";
const noAccessMessage =
  "결과지를 볼 수 있는 권한이 없어요. 내 정보에서 다시 찾아 주세요.";
const limitMessage =
  "지금은 결과지를 만들 수 없어요. 0507-1498-0232로 문의해 주세요.";
const purgedMessage = "개인정보 보관 기간이 끝나 결과지를 다시 만들 수 없어요.";
const statusMessage =
  "결과지 상태를 확인하지 못했어요. 잠시 뒤 다시 시도해 주세요.";
const missingOrderMessage = "주문을 찾지 못했어요.";
const slowPaymentMessage =
  "결제 확인이 늦어지고 있어요. 잠시 뒤 다시 시도해 주세요.";

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export type SajuReportFlowState =
  | { ok: true; reportStatus: "ready" | "generating" | "failed" }
  | { ok: false; message: string };

export type SajuReportStatusState =
  | {
      ok: true;
      reportStatus: "none" | "generating" | "ready" | "failed";
    }
  | { ok: false; message: string };

type GenerateResult =
  { ok: true; status: string } | { ok: false; error: string };

type StoredReportStatus = "none" | "generating" | "ready" | "failed";

type DbResult = {
  data: unknown;
  error: { code?: string } | null;
};

interface StatusQuery {
  eq(
    column: string,
    value: string,
  ): {
    maybeSingle(): Promise<DbResult>;
  };
}

type AdminDb = {
  from(table: string): {
    select(columns: string): StatusQuery;
  };
};

function adminDb(): AdminDb {
  return createAdminClient() as unknown as AdminDb;
}

function readUuid(value: unknown) {
  if (typeof value !== "string") return null;
  const id = value.trim().toLowerCase();
  return uuidPattern.test(id) ? id : null;
}

function safeCode(code: string) {
  return /^[A-Za-z0-9_]{1,40}$/.test(code) ? code : "unknown";
}

function logIssue(orderId: string, code: string) {
  console.error("saju_report_action", {
    orderId,
    code: safeCode(code),
  });
}

function errorCode(error: unknown) {
  if (!error || typeof error !== "object" || !("code" in error)) {
    return "unknown";
  }
  const code = error.code;
  return typeof code === "string" ? safeCode(code) : "unknown";
}

function readStoredStatus(data: unknown): StoredReportStatus | null {
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return null;
  }
  if (!("report_status" in data)) return null;
  const status = data.report_status;
  if (
    status === "none" ||
    status === "generating" ||
    status === "ready" ||
    status === "failed"
  ) {
    return status;
  }
  return null;
}

function flowFromGenerate(
  orderId: string,
  result: GenerateResult,
): SajuReportFlowState {
  if (result.ok) {
    if (result.status === "ready" || result.status === "already_ready") {
      return { ok: true, reportStatus: "ready" };
    }
    logIssue(orderId, "unknown");
    return { ok: true, reportStatus: "failed" };
  }
  if (result.error === "in_progress") {
    return { ok: true, reportStatus: "generating" };
  }
  logIssue(orderId, result.error);
  return { ok: true, reportStatus: "failed" };
}

async function allowOrder(orderId: string) {
  try {
    return await hasSajuAccess(orderId);
  } catch {
    logIssue(orderId, "access");
    return false;
  }
}

export async function finalizeSajuPayment(
  orderId: string,
): Promise<SajuReportFlowState> {
  const id = readUuid(orderId);
  if (!id) return { ok: false, message: invalidOrderMessage };

  let payment: Awaited<ReturnType<typeof confirmSajuPayment>>;
  try {
    payment = await confirmSajuPayment(id);
  } catch {
    logIssue(id, "unknown");
    return { ok: false, message: slowPaymentMessage };
  }
  if (!payment.ok) return { ok: false, message: payment.message };

  try {
    await grantSajuAccess([id]);
  } catch {
    logIssue(id, "access");
  }

  try {
    return flowFromGenerate(id, await generateSajuReport(id));
  } catch {
    logIssue(id, "unknown");
    return { ok: true, reportStatus: "failed" };
  }
}

export async function getSajuReportStatus(
  orderId: string,
): Promise<SajuReportStatusState> {
  const id = readUuid(orderId);
  if (!id) return { ok: false, message: invalidOrderMessage };
  if (!(await allowOrder(id))) {
    return { ok: false, message: noAccessMessage };
  }

  try {
    const loaded = await adminDb()
      .from("saju_orders")
      .select("report_status")
      .eq("id", id)
      .maybeSingle();
    if (loaded.error) {
      logIssue(id, errorCode(loaded.error));
      return { ok: false, message: statusMessage };
    }
    if (loaded.data == null) {
      logIssue(id, "not_found");
      return { ok: false, message: missingOrderMessage };
    }
    const reportStatus = readStoredStatus(loaded.data);
    if (!reportStatus) {
      logIssue(id, "invalid_status");
      return { ok: false, message: statusMessage };
    }
    return { ok: true, reportStatus };
  } catch {
    logIssue(id, "unknown");
    return { ok: false, message: statusMessage };
  }
}

export async function retrySajuReport(
  orderId: string,
): Promise<SajuReportFlowState> {
  const id = readUuid(orderId);
  if (!id) return { ok: false, message: invalidOrderMessage };
  if (!(await allowOrder(id))) {
    return { ok: false, message: noAccessMessage };
  }

  try {
    const generated = await generateSajuReport(id);
    if (!generated.ok && generated.error === "limit_reached") {
      logIssue(id, "limit_reached");
      return { ok: false, message: limitMessage };
    }
    if (!generated.ok && generated.error === "purged") {
      logIssue(id, "purged");
      return { ok: false, message: purgedMessage };
    }
    return flowFromGenerate(id, generated);
  } catch {
    logIssue(id, "unknown");
    return { ok: true, reportStatus: "failed" };
  }
}
