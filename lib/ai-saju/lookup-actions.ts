"use server";

import "server-only";

import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { grantSajuAccess } from "./access";
import {
  clearLookupFailures,
  clientKeyFromHeaders,
  hashClientKey,
  isLookupLocked,
  recordLookupFailure,
  remainingLookupAttempts,
} from "./lookup-limit";
import { parseLookupForm } from "./order-rules";

const lockedMessage =
  "입력이 여러 번 틀려서 10분 동안 조회할 수 없어요. 잠시 뒤 다시 시도해 주세요.";
const retryMessage = "잠시 뒤 다시 시도해 주세요.";
const lookupColumns =
  "id, order_no, product_name, paid_at, report_status, expires_at";
const lookupLimit = 20;
const orderNoPattern =
  /^A-[0-9]{8}-([0-9]{3}[1-9]|[0-9]{2}[1-9][0-9]|[0-9][1-9][0-9]{2}|[1-9][0-9]{3,9})$/;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const reportStatuses = new Set<SajuReportStatus>([
  "none",
  "generating",
  "ready",
  "failed",
]);

type SajuReportStatus = "none" | "generating" | "ready" | "failed";

export type SajuLookupOrder = {
  id: string;
  orderNo: string;
  productName: string;
  paidAt: string;
  reportStatus: SajuReportStatus;
  expiresAt: string;
};

export type SajuLookupState =
  { ok: true; orders: SajuLookupOrder[] } | { ok: false; message: string };

type DbResult = {
  data: unknown;
  error: { code?: string } | null;
};

interface RowQuery extends PromiseLike<DbResult> {
  eq(column: string, value: string): RowQuery;
  gt(column: string, value: string): RowQuery;
  order(column: string, options: { ascending: boolean }): RowQuery;
  limit(count: number): RowQuery;
}

type AdminDb = {
  from(table: string): {
    select(columns: string): RowQuery;
  };
};

function adminDb() {
  return createAdminClient() as unknown as AdminDb;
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

function readOrder(row: unknown, now: number): SajuLookupOrder | null {
  if (!row || typeof row !== "object" || Array.isArray(row)) return null;
  const value = row as Record<string, unknown>;
  const id = readUuid(value.id);
  const productName = readText(value.product_name, 100);
  const paidAt = readTime(value.paid_at);
  const expiresAt = readTime(value.expires_at);
  if (
    !id ||
    !productName ||
    !paidAt ||
    !expiresAt ||
    new Date(expiresAt).getTime() <= now ||
    typeof value.order_no !== "string" ||
    !orderNoPattern.test(value.order_no) ||
    typeof value.report_status !== "string" ||
    !reportStatuses.has(value.report_status as SajuReportStatus)
  ) {
    return null;
  }
  return {
    id,
    orderNo: value.order_no,
    productName,
    paidAt,
    reportStatus: value.report_status as SajuReportStatus,
    expiresAt,
  };
}

async function rejectLookup(hash: string | null): Promise<SajuLookupState> {
  await recordLookupFailure(hash);
  const remaining = await remainingLookupAttempts(hash);
  if (remaining <= 0) return { ok: false, message: lockedMessage };
  return {
    ok: false,
    message: `결제할 때 입력한 이름과 번호를 확인해 주세요. (남은 시도 ${remaining}번)`,
  };
}

function formRecord(form: FormData) {
  const raw: Record<string, unknown> = {};
  for (const key of ["name", "phone"] as const) {
    const values = form.getAll(key);
    if (values.length !== 1 || typeof values[0] !== "string") continue;
    raw[key] = values[0];
  }
  return raw;
}

/**
 * 이름과 휴대폰 번호로 결제된 결과지 주문을 찾고, 맞으면 열람 쿠키를 남긴다.
 */
export async function lookupSajuOrders(
  _prev: SajuLookupState | null,
  form: FormData,
): Promise<SajuLookupState> {
  try {
    const headerStore = await headers();
    const hash = hashClientKey(clientKeyFromHeaders(headerStore));
    if (await isLookupLocked(hash)) {
      return { ok: false, message: lockedMessage };
    }

    const parsed = parseLookupForm(
      form instanceof FormData ? formRecord(form) : {},
    );
    if (!parsed.ok) return rejectLookup(hash);

    const now = Date.now();
    const { data, error } = await adminDb()
      .from("saju_orders")
      .select(lookupColumns)
      .eq("customer_name", parsed.value.customerName)
      .eq("customer_phone", parsed.value.customerPhone)
      .eq("payment_status", "paid")
      .gt("expires_at", new Date(now).toISOString())
      .order("paid_at", { ascending: false })
      .limit(lookupLimit);
    if (error) {
      console.error("saju-lookup", errorCode(error));
      return { ok: false, message: retryMessage };
    }
    if (!Array.isArray(data)) {
      console.error("saju-lookup", "unknown");
      return { ok: false, message: retryMessage };
    }

    const orders: SajuLookupOrder[] = [];
    for (const row of data) {
      const order = readOrder(row, now);
      if (!order) {
        console.error("saju-lookup", "unknown");
        return { ok: false, message: retryMessage };
      }
      orders.push(order);
    }
    if (orders.length < 1) return rejectLookup(hash);

    await clearLookupFailures(hash);
    await grantSajuAccess(orders.map((order) => order.id));
    return { ok: true, orders };
  } catch {
    console.error("saju-lookup", "unknown");
    return { ok: false, message: retryMessage };
  }
}
