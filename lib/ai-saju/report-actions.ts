"use server";

import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

import { grantSajuAccess, hasSajuAccess } from "./access";
import { confirmSajuPayment } from "./order-actions";
import { generateSajuReport } from "./report";
import {
  canAccessSajuOrder,
  getSajuSessionUserId,
  readSajuReportPayment,
} from "./report-view";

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
const accessColumns =
  "user_id, payment_method, payment_status, paid_at, expires_at, personal_purged_at";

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

function readOrder(orderId: string, columns: string) {
  return adminDb()
    .from("saju_orders")
    .select(columns)
    .eq("id", orderId)
    .maybeSingle();
}

function orderRow(data: unknown): Record<string, unknown> | null {
  return data && typeof data === "object" && !Array.isArray(data)
    ? (data as Record<string, unknown>)
    : null;
}

async function loadAccessibleOrder(orderId: string, columns: string) {
  const [cookieAccess, userId] = await Promise.all([
    allowOrder(orderId),
    getSajuSessionUserId().catch(() => null),
  ]);
  if (!cookieAccess && !userId)
    return { ok: false, message: noAccessMessage } as const;

  const { data, error } = await readOrder(orderId, columns);
  if (error) {
    logIssue(orderId, errorCode(error));
    return { ok: false, message: statusMessage } as const;
  }
  const row = orderRow(data);
  if (!row && cookieAccess) {
    logIssue(orderId, "not_found");
    return { ok: false, message: missingOrderMessage } as const;
  }
  if (!row || !canAccessSajuOrder(row, userId, cookieAccess)) {
    return { ok: false, message: noAccessMessage } as const;
  }
  const payment = readSajuReportPayment(row, Date.now());
  if (!payment.ok) {
    if (row.personal_purged_at != null) {
      logIssue(orderId, "purged");
      return { ok: false, message: purgedMessage } as const;
    }
    return { ok: false, message: noAccessMessage } as const;
  }
  return { ok: true, row } as const;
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

  if (!payment.ok) {
    if (payment.code !== "kcp") return { ok: false, message: payment.message };
    // KCP 주문번호로 UUID를 알 수 있으므로 복귀에서 승인한 열람 쿠키나 본인 세션이 필요하다.
    try {
      const loaded = await loadAccessibleOrder(id, accessColumns);
      if (!loaded.ok) return loaded;
      if (
        loaded.row.payment_method !== "kcp_test" &&
        loaded.row.payment_method !== "kcp_live"
      ) {
        return { ok: false, message: noAccessMessage };
      }
    } catch {
      logIssue(id, "unknown");
      return { ok: false, message: slowPaymentMessage };
    }
  } else {
    try {
      const { data, error } = await readOrder(id, accessColumns);
      if (error) {
        logIssue(id, errorCode(error));
        return { ok: false, message: slowPaymentMessage };
      }
      const row = orderRow(data);
      if (
        row?.payment_method !== "portone_test" ||
        !readSajuReportPayment(row, Date.now()).ok
      ) {
        return { ok: false, message: noAccessMessage };
      }
    } catch {
      logIssue(id, "unknown");
      return { ok: false, message: slowPaymentMessage };
    }

    try {
      await grantSajuAccess([id]);
    } catch {
      logIssue(id, "access");
    }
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
  try {
    const loaded = await loadAccessibleOrder(
      id,
      `${accessColumns}, report_status`,
    );
    if (!loaded.ok) return loaded;
    const reportStatus = readStoredStatus(loaded.row);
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
  try {
    const loaded = await loadAccessibleOrder(id, accessColumns);
    if (!loaded.ok) return loaded;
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
