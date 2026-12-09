"use server";

import "server-only";

import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { readBankTransferAccount } from "@/lib/payments/bank-account";
import type { BankTransferConfig } from "@/lib/bank-transfer-config";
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
import { getSajuSessionUserId, readSajuReportPayment } from "./report-view";
import type { SajuPaymentMethod } from "./report-view";

const lockedMessage =
  "입력이 여러 번 틀려서 10분 동안 조회할 수 없어요. 잠시 뒤 다시 시도해 주세요.";
const retryMessage = "잠시 뒤 다시 시도해 주세요.";
const lookupColumns =
  "id, order_no, product_name, payment_method, payment_status, paid_at, report_status, expires_at, deposit_due_at, depositor_name, amount";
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
} & (
  | {
      paymentMethod: SajuPaymentMethod;
      paymentStatus: "paid";
      paidAt: string;
      reportStatus: SajuReportStatus;
      expiresAt: string;
    }
  | {
      paymentMethod: "bank_transfer";
      paymentStatus: "pending";
      deposit: { dueAt: string; depositorName: string; amount: number } | null;
    }
  | { paymentMethod: "bank_transfer"; paymentStatus: "cancelled" }
);

type LookupResult = {
  ok: true;
  orders: SajuLookupOrder[];
  checkedAt: number;
  bank: BankTransferConfig | null;
};

export type SajuLookupState = LookupResult | { ok: false; message: string };

type DbResult = {
  data: unknown;
  error: { code?: string } | null;
};

interface RowQuery extends PromiseLike<DbResult> {
  eq(column: string, value: string): RowQuery;
  is(column: string, value: null): RowQuery;
  or(filters: string): RowQuery;
  order(
    column: string,
    options: { ascending: boolean; nullsFirst?: boolean },
  ): RowQuery;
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
  if (
    !id ||
    !productName ||
    typeof value.order_no !== "string" ||
    !orderNoPattern.test(value.order_no)
  ) {
    return null;
  }
  const identity = { id, orderNo: value.order_no, productName };
  if (value.payment_method === "bank_transfer") {
    if (value.payment_status === "cancelled") {
      return {
        ...identity,
        paymentMethod: "bank_transfer",
        paymentStatus: "cancelled",
      };
    }
    if (value.payment_status === "pending") {
      const dueAt = readTime(value.deposit_due_at);
      const depositorName =
        typeof value.depositor_name === "string"
          ? value.depositor_name.trim()
          : "";
      const amount = value.amount;
      if (
        !dueAt ||
        !depositorName ||
        typeof amount !== "number" ||
        !Number.isSafeInteger(amount) ||
        amount < 1 ||
        amount > 10_000_000
      )
        return null;
      return {
        ...identity,
        paymentMethod: "bank_transfer",
        paymentStatus: "pending",
        deposit:
          Date.parse(dueAt) > now ? { dueAt, depositorName, amount } : null,
      };
    }
  }

  const payment = readSajuReportPayment(value, now);
  if (
    !payment.ok ||
    typeof value.report_status !== "string" ||
    !reportStatuses.has(value.report_status as SajuReportStatus)
  ) {
    return null;
  }
  return {
    ...identity,
    paymentMethod: payment.paymentMethod,
    paymentStatus: "paid",
    paidAt: payment.paidAt,
    reportStatus: value.report_status as SajuReportStatus,
    expiresAt: payment.expiresAt,
  };
}

async function rejectLookup(hash: string | null): Promise<SajuLookupState> {
  await recordLookupFailure(hash);
  const remaining = await remainingLookupAttempts(hash);
  if (remaining <= 0) return { ok: false, message: lockedMessage };
  return {
    ok: false,
    message: `주문할 때 입력한 이름과 번호를 확인해 주세요. (남은 시도 ${remaining}번)`,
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

async function loadOrders(query: RowQuery): Promise<LookupResult> {
  const checkedAt = Date.now();
  const iso = new Date(checkedAt).toISOString();
  const { data, error } = await query
    .or(
      [
        `and(payment_status.eq.paid,expires_at.gt.${iso})`,
        "and(payment_method.eq.bank_transfer,payment_status.eq.cancelled)",
        "and(payment_method.eq.bank_transfer,payment_status.eq.pending,deposit_due_at.not.is.null)",
      ].join(","),
    )
    .order("paid_at", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(lookupLimit);
  if (error || !Array.isArray(data)) throw new Error(errorCode(error));

  const orders: SajuLookupOrder[] = [];
  for (const row of data) {
    const order = readOrder(row, checkedAt);
    if (!order) throw new Error("invalid_row");
    orders.push(order);
  }
  return {
    ok: true,
    orders,
    checkedAt,
    bank: orders.some(
      (order) => order.paymentStatus === "pending" && order.deposit !== null,
    )
      ? readBankTransferAccount()
      : null,
  };
}

function orderQuery() {
  return adminDb().from("saju_orders").select(lookupColumns);
}

function lookupError(error: unknown): SajuLookupState {
  const code = error instanceof Error ? error.message : "";
  console.error("saju-lookup", /^[0-9A-Z]{5}$/.test(code) ? code : "unknown");
  return { ok: false, message: retryMessage };
}

export async function getSajuMemberOrders(): Promise<SajuLookupState | null> {
  try {
    const userId = await getSajuSessionUserId();
    if (!userId) return null;
    return await loadOrders(orderQuery().eq("user_id", userId));
  } catch (error) {
    return lookupError(error);
  }
}

export async function lookupSajuOrders(
  _prev: SajuLookupState | null,
  form: FormData,
): Promise<SajuLookupState> {
  try {
    const userId = await getSajuSessionUserId();
    if (userId) return await loadOrders(orderQuery().eq("user_id", userId));

    const headerStore = await headers();
    const hash = hashClientKey(clientKeyFromHeaders(headerStore));
    if (await isLookupLocked(hash)) {
      return { ok: false, message: lockedMessage };
    }

    const parsed = parseLookupForm(
      form instanceof FormData ? formRecord(form) : {},
    );
    if (!parsed.ok) return rejectLookup(hash);

    const result = await loadOrders(
      orderQuery()
        .is("user_id", null)
        .eq("customer_name", parsed.value.customerName)
        .eq("customer_phone", parsed.value.customerPhone),
    );
    if (result.orders.length < 1) return rejectLookup(hash);

    await clearLookupFailures(hash);
    const now = Date.now();
    const ids = result.orders
      .filter(
        (order) =>
          order.paymentStatus === "paid" && Date.parse(order.expiresAt) > now,
      )
      .map((order) => order.id);
    if (ids.length > 0) await grantSajuAccess(ids);
    return result;
  } catch (error) {
    return lookupError(error);
  }
}
