"use server";

import "server-only";

import { randomUUID } from "node:crypto";
import { actionAsyncStorage } from "next/dist/server/app-render/action-async-storage.external";

import type { BankTransferConfig } from "@/lib/bank-transfer-config";
import { readBankTransferAccount } from "@/lib/payments/bank-account";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { sajuPaymentId, verifyPortonePaid } from "@/lib/payments/portone";
import type { PortoneVerifyResult } from "@/lib/payments/portone";
import {
  depositDueAtFrom,
  expiresAtFrom,
  PAYMENT_METHOD_DEFAULT,
  targetYearFor,
} from "./order-data";
import {
  parseSajuDepositorName,
  parseSajuOrderForm,
  type SajuOrderErrors,
} from "./order-rules";
import {
  isSajuStartProductSlug,
  SAJU_START_CHARACTERS,
  type SajuStartProductSlug,
} from "./start-products";

// KCP 복귀: approveKcpPayment → confirmSajuKcpPayment → 성공하면 열람 쿠키 발급 후 결과지 생성.

const requestMessage =
  "주문 요청을 확인하지 못했어요. 화면을 새로고침한 뒤 다시 시도해 주세요.";
const inputMessage = "입력한 내용을 확인해 주세요.";
const productMessage = "상품을 다시 골라 주세요.";
const priceChangedMessage =
  "결제 금액이 바뀌었어요. 새 금액을 확인한 뒤 다시 눌러 주세요.";
const savedAmountMessage =
  "저장된 주문 금액이 달라요. 화면을 새로고침한 뒤 다시 시도해 주세요.";
const failureMessage = "주문을 접수하지 못했어요. 잠시 후 다시 시도해 주세요.";
const bankAccountMessage =
  "입금 계좌가 준비 중이에요. 잠시 뒤 다시 시도해 주세요.";
const loginMessage =
  "로그인 상태를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.";
const orderInvalidMessage = "주문을 확인해 주세요.";
const orderMissingMessage = "주문을 찾지 못했어요.";
const methodMessage = "이 주문은 카드 결제로 확인할 수 없어요.";
const slowMessage = "결제 확인이 늦어지고 있어요. 잠시 뒤 다시 시도해 주세요.";
const notPaidMessage = "결제가 아직 끝나지 않았어요.";
const amountMessage = "결제 금액이 주문과 달라요. 고객센터로 문의해 주세요.";

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const kcpOrderNoPattern = /^r[0-9a-f]{32}$/;
const kcpTransactionNoPattern = /^[A-Za-z0-9]{14}$/;
const slugPattern = /^[a-z0-9-]{1,50}$/;
const orderNoPattern =
  /^A-[0-9]{8}-([0-9]{3}[1-9]|[0-9]{2}[1-9][0-9]|[0-9][1-9][0-9]{2}|[1-9][0-9]{3,9})$/;
const formFields = [
  "productSlug",
  "name",
  "phone",
  "gender",
  "calendar",
  "year",
  "month",
  "day",
  "leapMonth",
  "timeUnknown",
  "hour",
  "minute",
  "consent",
] as const;

type BankOrderDetails = {
  paymentMethod: "bank_transfer";
  depositorName: string | null;
  depositDueAt: string | null;
};

type KcpPaymentMethod = "kcp_test" | "kcp_live";
type NewPaymentMethod = typeof PAYMENT_METHOD_DEFAULT | KcpPaymentMethod;
type KcpOrderDetails = { paymentMethod: KcpPaymentMethod; paymentId: string };

type OrderCheckout = {
  ok: true;
  orderId: string;
  orderNo: string;
  amount: number;
  orderName: string;
  paymentStatus: PaymentOrder["paymentStatus"];
} & (
  | (BankOrderDetails & { account: BankTransferConfig })
  | { paymentMethod: "portone_test"; paymentId: string }
  | (KcpOrderDetails & { productName: string })
);

export type SajuOrderState =
  | OrderCheckout
  | {
      ok: false;
      code: "price_changed";
      currentAmount: number;
      message: string;
    }
  | {
      ok: false;
      message: string;
      errors?: SajuOrderErrors;
    };

export type SajuPaymentState =
  | { ok: true; alreadyPaid: boolean }
  | { ok: false; message: string; code?: "kcp" };

type SajuKcpPaymentState =
  | { ok: true; orderId: string }
  | {
      ok: false;
      reason: "not_found" | "amount_mismatch" | "already_paid_other" | "failed";
    };

type DbResult = {
  data: unknown;
  error: { code?: string } | null;
};

interface RowQuery extends PromiseLike<DbResult> {
  eq(column: string, value: string | number | boolean): RowQuery;
  select(columns: string): RowQuery;
  maybeSingle(): Promise<DbResult>;
  single(): Promise<DbResult>;
}

type AdminDb = {
  from(table: string): {
    select(columns: string): RowQuery;
    insert(row: Record<string, unknown>): { select(columns: string): RowQuery };
    update(row: Record<string, unknown>): RowQuery;
  };
};

type ProductRow = {
  id: string;
  slug: string;
  name: string;
  price: number;
};

type SavedOrder = {
  id: string;
  orderNo: string;
  amount: number;
  orderName: string;
  paymentStatus: PaymentOrder["paymentStatus"];
} & (BankOrderDetails | { paymentMethod: "portone_test" } | KcpOrderDetails);

type PaymentOrder = {
  amount: number;
  paymentStatus: "pending" | "paid" | "cancelled" | "refunded";
  paymentMethod: "portone_test" | NewPaymentMethod;
};

function isKcpPaymentMethod(value: unknown): value is KcpPaymentMethod {
  return value === "kcp_test" || value === "kcp_live";
}

function kcpOrderNo(id: string) {
  return `r${id.replaceAll("-", "")}`;
}

function adminDb(): AdminDb {
  return createAdminClient() as unknown as AdminDb;
}

function errorCode(error: unknown) {
  if (!error || typeof error !== "object" || !("code" in error))
    return "unknown";
  const code = error.code;
  return typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)
    ? code
    : "unknown";
}

function readAmount(value: unknown) {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) return null;
  if (value < 1 || value > 10_000_000) return null;
  return value;
}

function readProductName(value: unknown) {
  if (typeof value !== "string") return null;
  if (value !== value.trim() || !/\S/.test(value)) return null;
  if (Array.from(value).length > 100) return null;
  return value;
}

function readUuid(value: unknown) {
  if (typeof value !== "string") return null;
  const id = value.trim().toLowerCase();
  return uuidPattern.test(id) ? id : null;
}

function formRecord(form: FormData) {
  const raw: Record<string, unknown> = {};
  for (const key of formFields) {
    const values = form.getAll(key);
    if (values.length !== 1 || typeof values[0] !== "string") continue;
    raw[key] = values[0];
  }
  return raw;
}

function readRequestKey(form: FormData) {
  const values = form.getAll("requestKey");
  if (values.length !== 1) return null;
  return readUuid(values[0]);
}

function readExpectedAmount(form: FormData) {
  const values = form.getAll("expectedAmount");
  if (values.length !== 1 || typeof values[0] !== "string") return null;
  const amount = readAmount(Number(values[0]));
  return String(amount) === values[0] ? amount : null;
}

function readProduct(data: unknown) {
  if (data === null) return null;
  if (!data || typeof data !== "object" || Array.isArray(data))
    return "invalid";
  const row = data as Record<string, unknown>;
  const id = readUuid(row.id);
  const price = readAmount(row.price);
  const name = readProductName(row.name);
  const slug = typeof row.slug === "string" ? row.slug : "";
  if (!id || price === null || !name || !slugPattern.test(slug))
    return "invalid";
  return { id, slug, name, price } satisfies ProductRow;
}

function readSavedOrder(data: unknown, requestKey: string) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const row = data as Record<string, unknown>;
  const id = readUuid(row.id);
  const orderName = readProductName(row.product_name);
  const request = readUuid(row.request_key);
  if (
    !id ||
    !orderName ||
    request !== requestKey ||
    typeof row.order_no !== "string" ||
    !orderNoPattern.test(row.order_no)
  ) {
    return null;
  }
  const payment = readPaymentOrder(row, id);
  if (!payment || payment === "missing") return null;

  const order = {
    id,
    orderNo: row.order_no,
    amount: payment.amount,
    orderName,
    paymentStatus: payment.paymentStatus,
  };
  if (isKcpPaymentMethod(payment.paymentMethod)) {
    if (row.payment_id !== kcpOrderNo(id)) return null;
    return {
      ...order,
      paymentMethod: payment.paymentMethod,
      paymentId: row.payment_id,
    } satisfies SavedOrder;
  }
  if (payment.paymentMethod === "portone_test") {
    return {
      ...order,
      paymentMethod: payment.paymentMethod,
    } satisfies SavedOrder;
  }
  const depositorName =
    row.depositor_name === null
      ? null
      : parseSajuDepositorName(row.depositor_name);
  const depositDueAt = row.deposit_due_at;
  if (
    depositorName?.ok === false ||
    (depositDueAt !== null &&
      (typeof depositDueAt !== "string" ||
        !Number.isFinite(Date.parse(depositDueAt))))
  ) {
    return null;
  }
  return {
    ...order,
    paymentMethod: payment.paymentMethod,
    depositorName: depositorName?.value ?? null,
    depositDueAt,
  } satisfies SavedOrder;
}

function checkoutResult(
  order: SavedOrder,
  expectedAmount: number,
  account: BankTransferConfig,
): SajuOrderState {
  if (order.amount !== expectedAmount) {
    return { ok: false, message: savedAmountMessage };
  }
  const checkout = {
    ok: true as const,
    orderId: order.id,
    orderNo: order.orderNo,
    amount: order.amount,
    orderName: order.orderName,
    paymentStatus: order.paymentStatus,
  };
  if (order.paymentMethod === "bank_transfer") {
    return {
      ...checkout,
      paymentMethod: order.paymentMethod,
      depositorName: order.depositorName,
      depositDueAt: order.depositDueAt,
      account,
    };
  }
  if (order.paymentMethod !== "portone_test") {
    return {
      ...checkout,
      paymentMethod: order.paymentMethod,
      paymentId: order.paymentId,
      orderNo: order.paymentId,
      productName: order.orderName,
    };
  }
  return {
    ...checkout,
    paymentMethod: order.paymentMethod,
    paymentId: sajuPaymentId(order.id),
  };
}

async function sessionUserId() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error?.name === "AuthSessionMissingError") return null;
  if (error) {
    console.error("saju-order-auth", "auth");
    return "unavailable" as const;
  }
  const userId = data.user?.id;
  if (!userId) return null;
  const id = readUuid(userId);
  if (!id) {
    console.error("saju-order-auth", "auth");
    return "unavailable" as const;
  }
  return id;
}

async function loadProduct(db: AdminDb, slug: SajuStartProductSlug) {
  const { data, error } = await db
    .from("saju_products")
    .select("id, slug, name, price")
    .eq("slug", slug)
    .eq("is_visible", true)
    .eq("character_key", SAJU_START_CHARACTERS[slug])
    .maybeSingle();
  if (error) return { status: "error" as const, error };
  const product = readProduct(data);
  if (product === "invalid") return { status: "error" as const, error: null };
  if (!product) return { status: "missing" as const };
  return { status: "ok" as const, product };
}

const savedOrderColumns =
  "id, order_no, amount, product_name, request_key, payment_method, payment_status, payment_id, depositor_name, deposit_due_at";

async function loadSavedOrder(db: AdminDb, requestKey: string) {
  const { data, error } = await db
    .from("saju_orders")
    .select(savedOrderColumns)
    .eq("request_key", requestKey)
    .maybeSingle();
  if (error) return { status: "error" as const, error };
  if (data === null) return { status: "missing" as const };
  const order = readSavedOrder(data, requestKey);
  if (!order) return { status: "error" as const, error: null };
  return { status: "ok" as const, order };
}

const paymentStatuses = new Set<PaymentOrder["paymentStatus"]>([
  "pending",
  "paid",
  "cancelled",
  "refunded",
]);
const paymentMethods = new Set<PaymentOrder["paymentMethod"]>([
  "portone_test",
  "bank_transfer",
  "kcp_test",
  "kcp_live",
]);

function readPaymentOrder(data: unknown, orderId: string) {
  if (data === null) return "missing";
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const row = data as Record<string, unknown>;
  if (readUuid(row.id) !== orderId) return null;
  const amount = readAmount(row.amount);
  if (
    amount === null ||
    typeof row.payment_status !== "string" ||
    typeof row.payment_method !== "string" ||
    !paymentStatuses.has(row.payment_status as PaymentOrder["paymentStatus"]) ||
    !paymentMethods.has(row.payment_method as PaymentOrder["paymentMethod"])
  ) {
    return null;
  }
  return {
    amount,
    paymentStatus: row.payment_status as PaymentOrder["paymentStatus"],
    paymentMethod: row.payment_method as PaymentOrder["paymentMethod"],
  } satisfies PaymentOrder;
}

async function loadPaymentOrder(db: AdminDb, orderId: string) {
  const { data, error } = await db
    .from("saju_orders")
    .select("id, amount, payment_status, payment_method")
    .eq("id", orderId)
    .maybeSingle();
  if (error) return { status: "error" as const, error };
  const order = readPaymentOrder(data, orderId);
  if (order === "missing") return { status: "missing" as const };
  if (!order) return { status: "error" as const, error: null };
  return { status: "ok" as const, order };
}

function readUpdatedId(data: unknown) {
  if (!Array.isArray(data) || data.length !== 1) return null;
  const row = data[0];
  if (!row || typeof row !== "object") return null;
  return readUuid("id" in row ? row.id : null);
}

function paymentMessage(
  reason: Extract<PortoneVerifyResult, { ok: false }>["reason"],
) {
  if (reason === "not_paid") return notPaidMessage;
  if (reason === "amount_mismatch" || reason === "currency_mismatch") {
    return amountMessage;
  }
  return slowMessage;
}

function readPaidAt(paidAt: string | null) {
  if (typeof paidAt !== "string" || paidAt.trim() === "") return null;
  const parsed = new Date(paidAt);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

/**
 * 사주 결과지 주문을 만든다.
 * 같은 요청의 주문이 있으면 저장된 결제 수단과 상태를 돌려준다.
 */
export async function createSajuOrder(
  _prev: SajuOrderState | null,
  form: FormData,
  paymentMethod: NewPaymentMethod = PAYMENT_METHOD_DEFAULT,
): Promise<SajuOrderState> {
  if (!(form instanceof FormData))
    return { ok: false, message: requestMessage };
  if (
    paymentMethod !== PAYMENT_METHOD_DEFAULT &&
    (!isKcpPaymentMethod(paymentMethod) ||
      paymentMethod !== `kcp_${process.env.KCP_ENV}`)
  ) {
    return { ok: false, message: methodMessage };
  }
  const requestKey = readRequestKey(form);
  const expectedAmount = readExpectedAmount(form);
  if (!requestKey || expectedAmount === null)
    return { ok: false, message: requestMessage };

  const parsed = parseSajuOrderForm(formRecord(form));
  if (!parsed.ok) {
    return { ok: false, message: inputMessage, errors: parsed.errors };
  }
  const { productSlug } = parsed.value;
  if (!isSajuStartProductSlug(productSlug)) {
    return { ok: false, message: productMessage };
  }

  try {
    const db = adminDb();
    const account = readBankTransferAccount();
    const existing = await loadSavedOrder(db, requestKey);
    if (existing.status === "ok") {
      return checkoutResult(existing.order, expectedAmount, account);
    }
    if (existing.status === "error") {
      console.error("saju-order-read", errorCode(existing.error));
      return { ok: false, message: failureMessage };
    }

    let depositorName: string | null = null;
    if (paymentMethod === "bank_transfer") {
      const depositorNames = form.getAll("depositorName");
      const parsedName = parseSajuDepositorName(
        depositorNames.length === 0
          ? parsed.value.customerName
          : form.get("depositorName"),
      );
      if (!parsedName.ok || depositorNames.length > 1) {
        return {
          ok: false,
          message: inputMessage,
          errors: {
            depositorName: parsedName.ok
              ? "입금자명을 하나만 입력해 주세요."
              : parsedName.message,
          },
        };
      }
      depositorName = parsedName.value;
    }

    const product = await loadProduct(db, productSlug);
    if (product.status === "missing")
      return { ok: false, message: productMessage };
    if (product.status === "error") {
      console.error("saju-order-product", errorCode(product.error));
      return { ok: false, message: failureMessage };
    }
    if (product.product.price !== expectedAmount) {
      return {
        ok: false,
        code: "price_changed",
        currentAmount: product.product.price,
        message: priceChangedMessage,
      };
    }
    if (paymentMethod === "bank_transfer" && account.status !== "confirmed") {
      return { ok: false, message: bankAccountMessage };
    }

    const userId = await sessionUserId();
    if (userId === "unavailable") return { ok: false, message: loginMessage };

    const version = parsed.value.chart.version;
    if (
      typeof version !== "string" ||
      version.length < 1 ||
      version.length > 40
    ) {
      console.error("saju-order-insert", "unknown");
      return { ok: false, message: failureMessage };
    }

    const now = new Date();
    const kcpOrderId = isKcpPaymentMethod(paymentMethod) ? randomUUID() : null;
    const { data, error } = await db
      .from("saju_orders")
      .insert({
        ...(kcpOrderId
          ? { id: kcpOrderId, payment_id: kcpOrderNo(kcpOrderId) }
          : {}),
        request_key: requestKey,
        product_id: product.product.id,
        product_name: product.product.name,
        amount: product.product.price,
        target_year: targetYearFor(product.product.slug, now),
        user_id: userId,
        customer_name: parsed.value.customerName,
        customer_phone: parsed.value.customerPhone,
        gender: parsed.value.gender,
        birth_input: parsed.value.birthInput,
        chart: parsed.value.chart,
        chart_version: version,
        payment_method: paymentMethod,
        depositor_name: depositorName,
        deposit_due_at:
          paymentMethod === "bank_transfer" ? depositDueAtFrom(now) : null,
        created_at: now.toISOString(),
        consent_at: now.toISOString(),
        consent_version: parsed.value.consentVersion,
      })
      .select(savedOrderColumns)
      .single();

    if (errorCode(error) === "23505") {
      console.error("saju-order-insert", "23505");
      const duplicate = await loadSavedOrder(db, requestKey);
      if (duplicate.status !== "ok") {
        console.error(
          "saju-order-insert",
          duplicate.status === "error" ? errorCode(duplicate.error) : "unknown",
        );
        return { ok: false, message: failureMessage };
      }
      return checkoutResult(duplicate.order, expectedAmount, account);
    }
    if (error) {
      console.error("saju-order-insert", errorCode(error));
      return { ok: false, message: failureMessage };
    }
    const saved = readSavedOrder(data, requestKey);
    if (!saved) {
      console.error("saju-order-insert", "unknown");
      return { ok: false, message: failureMessage };
    }
    return checkoutResult(saved, expectedAmount, account);
  } catch {
    console.error("saju-order", "unknown");
    return { ok: false, message: failureMessage };
  }
}

/**
 * 포트원 테스트 결제가 주문 금액과 맞으면 주문을 결제 완료로 바꾼다.
 * 결과지는 만들지 않는다. 호출하는 쪽이 ok인 뒤에 결과지 생성을 이어 간다.
 */
export async function confirmSajuPayment(
  orderId: string,
): Promise<SajuPaymentState> {
  const id = readUuid(orderId);
  if (!id) return { ok: false, message: orderInvalidMessage };

  try {
    const db = adminDb();
    const loaded = await loadPaymentOrder(db, id);
    if (loaded.status === "missing") {
      return { ok: false, message: orderMissingMessage };
    }
    if (loaded.status === "error") {
      console.error("saju-payment-read", errorCode(loaded.error));
      return { ok: false, message: slowMessage };
    }
    if (isKcpPaymentMethod(loaded.order.paymentMethod)) {
      return { ok: false, message: methodMessage, code: "kcp" };
    }
    if (loaded.order.paymentMethod !== "portone_test") {
      return { ok: false, message: methodMessage };
    }
    if (loaded.order.paymentStatus === "paid") {
      return { ok: true, alreadyPaid: true };
    }
    if (loaded.order.paymentStatus !== "pending") {
      return { ok: false, message: methodMessage };
    }

    const verified = await verifyPortonePaid(
      sajuPaymentId(id),
      loaded.order.amount,
    );
    if (!verified.ok) {
      console.error("saju-payment-verify", verified.reason);
      return { ok: false, message: paymentMessage(verified.reason) };
    }

    const paidAt = readPaidAt(verified.paidAt) ?? new Date().toISOString();
    const updated = await db
      .from("saju_orders")
      .update({
        payment_status: "paid",
        paid_at: paidAt,
        expires_at: expiresAtFrom(paidAt),
        payment_id: sajuPaymentId(id),
      })
      .eq("id", id)
      .eq("payment_status", "pending")
      .eq("payment_method", "portone_test")
      .select("id");
    if (updated.error) {
      console.error("saju-payment-update", errorCode(updated.error));
      return { ok: false, message: slowMessage };
    }
    if (readUpdatedId(updated.data) === id) {
      return { ok: true, alreadyPaid: false };
    }

    const again = await loadPaymentOrder(db, id);
    if (
      again.status === "ok" &&
      again.order.paymentMethod === "portone_test" &&
      again.order.paymentStatus === "paid"
    ) {
      return { ok: true, alreadyPaid: true };
    }
    console.error(
      "saju-payment-update",
      again.status === "error" ? errorCode(again.error) : "unknown",
    );
    return { ok: false, message: slowMessage };
  } catch {
    console.error("saju-payment", "unknown");
    return { ok: false, message: slowMessage };
  }
}

async function loadKcpPaymentOrder(db: AdminDb, orderNo: string) {
  const { data, error } = await db
    .from("saju_orders")
    .select("id, amount, payment_status, payment_method, kcp_tno")
    .eq("payment_id", orderNo)
    .maybeSingle();
  if (error) {
    console.error("saju-kcp-payment-read", errorCode(error));
    return "failed";
  }
  if (data === null) return "not_found";
  if (!data || typeof data !== "object" || Array.isArray(data)) return "failed";
  const row = data as Record<string, unknown>;
  if (!isKcpPaymentMethod(row.payment_method)) return "not_found";
  const id = readUuid(row.id);
  if (!id || kcpOrderNo(id) !== orderNo) return "failed";
  const order = readPaymentOrder(row, id);
  if (!order || order === "missing") return "failed";
  return { ...order, id, tno: row.kcp_tno };
}

function kcpPaymentState(
  order: Awaited<ReturnType<typeof loadKcpPaymentOrder>>,
  tno: string,
  amount: number,
): SajuKcpPaymentState | null {
  if (typeof order === "string") return { ok: false, reason: order };
  if (order.amount !== amount) return { ok: false, reason: "amount_mismatch" };
  if (order.paymentStatus === "paid") {
    return order.tno === tno
      ? { ok: true, orderId: order.id }
      : { ok: false, reason: "already_paid_other" };
  }
  return order.paymentStatus === "pending"
    ? null
    : { ok: false, reason: "failed" };
}

export async function confirmSajuKcpPayment(input: {
  orderNo: string;
  tno: string;
  amount: number;
}): Promise<SajuKcpPaymentState> {
  // 이 모듈의 브라우저 액션으로는 승인 결과를 제출할 수 없다.
  if (actionAsyncStorage.getStore()?.isAppRoute !== true || !input) {
    return { ok: false, reason: "failed" };
  }
  const { orderNo, tno, amount } = input;
  if (typeof orderNo !== "string" || !kcpOrderNoPattern.test(orderNo)) {
    return { ok: false, reason: "not_found" };
  }
  if (
    typeof tno !== "string" ||
    !kcpTransactionNoPattern.test(tno) ||
    readAmount(amount) === null
  ) {
    return { ok: false, reason: "failed" };
  }

  try {
    const db = adminDb();
    const order = await loadKcpPaymentOrder(db, orderNo);
    if (typeof order === "string") return { ok: false, reason: order };
    const state = kcpPaymentState(order, tno, amount);
    if (state) return state;

    const paidAt = new Date().toISOString();
    const updated = await db
      .from("saju_orders")
      .update({
        payment_status: "paid",
        paid_at: paidAt,
        expires_at: expiresAtFrom(paidAt),
        kcp_tno: tno,
      })
      .eq("id", order.id)
      .eq("payment_id", orderNo)
      .eq("payment_method", order.paymentMethod)
      .eq("payment_status", "pending")
      .eq("amount", amount)
      .select("id");
    if (!updated.error && readUpdatedId(updated.data) === order.id) {
      return { ok: true, orderId: order.id };
    }
    if (updated.error) {
      console.error("saju-kcp-payment-update", errorCode(updated.error));
    }
    // 동시 승인이나 응답 오류 뒤에도 DB에 기록된 거래번호로 판정한다.
    const again = await loadKcpPaymentOrder(db, orderNo);
    return (
      kcpPaymentState(again, tno, amount) ?? { ok: false, reason: "failed" }
    );
  } catch {
    console.error("saju-kcp-payment", "unknown");
    return { ok: false, reason: "failed" };
  }
}
