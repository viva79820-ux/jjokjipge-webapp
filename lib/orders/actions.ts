"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { createPublicClient } from "@/lib/supabase/public";
import { createClient } from "@/lib/supabase/server";
import { orderConfig } from "@/lib/order-config";
import { scheduleAdminNotice } from "@/lib/email/notify-admin";
import { readBankTransferAccount } from "@/lib/payments/bank-account";
import {
  mixedShippingMessage,
  productShippingMode,
} from "@/lib/products/rules";
import {
  isOrderNumber,
  orderInputMessage,
  parseOrderAddress,
  parseOrderConsult,
  parseOrderForm,
  staleOrderMessage,
} from "./rules";
import type { OrderField, OrderState, OrderStatus } from "./types";

const failureMessage = "주문을 접수하지 못했어요. 잠시 후 다시 시도해 주세요.";
const soldOutMessage = "품절된 상품이 있어요. 장바구니를 다시 확인해 주세요.";
const unavailableMessage =
  "판매가 중지되었거나 찾을 수 없는 상품이 있어요. 장바구니를 다시 확인해 주세요.";
const statuses = new Set<OrderStatus>([
  "pending_payment",
  "payment_confirmed",
  "shipping",
  "completed",
  "cancelled",
]);
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function storedAmount(value: unknown, minimum: number, maximum: number) {
  const text =
    typeof value === "number"
      ? String(value)
      : typeof value === "string"
        ? value.trim()
        : "";
  const matched = /^(0|[1-9]\d*)(?:\.0+)?$/.exec(text);
  if (!matched) return null;
  const amount = Number(matched[1]);
  return Number.isSafeInteger(amount) && amount >= minimum && amount <= maximum
    ? amount
    : null;
}

const inputFields: OrderField[] = [
  "name",
  "phone",
  "email",
  "postalCode",
  "addressLine1",
  "addressLine2",
  "privacyConsent",
];

function hasOrderInputError(errors: OrderState["errors"]) {
  return inputFields.some((field) => Boolean(errors?.[field]));
}

function resultRow(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const subtotal = storedAmount(row.subtotal_amount, 1, 6378026431590);
  const shippingFee = storedAmount(row.shipping_fee_amount, 0, 2147483647);
  const total = storedAmount(row.total_amount, 1, 6380173915237);
  if (
    !isOrderNumber(row.order_number) ||
    subtotal === null ||
    shippingFee === null ||
    total === null ||
    total !== subtotal + shippingFee ||
    typeof row.order_status !== "string" ||
    !statuses.has(row.order_status as OrderStatus) ||
    typeof row.replayed !== "boolean"
  )
    return null;
  return {
    orderNo: row.order_number,
    subtotal,
    shippingFee,
    total,
    status: row.order_status as OrderStatus,
    replayed: row.replayed,
  };
}

function safeOrderError(error: { code?: string; message?: string } | null) {
  if (error?.code !== "P0001") return null;
  if (error.message?.includes("SHOP_CONSULT_REQUIRES_NO_SHIPPING"))
    return staleOrderMessage;
  if (error.message?.includes("ORDER_CONSULT_INVALID"))
    return "입력한 상담 정보를 다시 확인해 주세요.";
  if (error.message?.includes("SHOP_ORDER_MIXED_SHIPPING"))
    return mixedShippingMessage;
  if (error.message?.includes("ORDER_INPUT_INVALID")) return staleOrderMessage;
  if (error.message?.includes("ORDER_PRODUCT_SOLD_OUT")) return soldOutMessage;
  if (error.message?.includes("ORDER_PRODUCT_UNAVAILABLE"))
    return unavailableMessage;
  if (error.message?.includes("ORDER_IDEMPOTENCY_CONFLICT"))
    return "이미 처리한 주문과 내용이 달라요. 주문서를 새로고침해 주세요.";
  return null;
}

export async function createOrder(
  _previous: OrderState,
  formData: FormData,
): Promise<OrderState> {
  const parsed = parseOrderForm(formData, false);
  if (parsed.stale) return { message: staleOrderMessage };
  if (!parsed.values)
    return hasOrderInputError(parsed.errors)
      ? { errors: parsed.errors, message: orderInputMessage }
      : { errors: parsed.errors };

  const displayedMode = formData.get("shippingMode");
  const displayedConsult =
    displayedMode === "no-shipping" ? await parseOrderConsult(formData) : null;
  if (displayedConsult && !displayedConsult.values)
    return { errors: displayedConsult.errors, message: orderInputMessage };

  try {
    const db = createAdminClient();
    const values = parsed.values;
    // 이미 접수된 요청은 상품 설정이 바뀌어도 주문 당시 배송 여부로 재시도한다.
    const existing = await db
      .from("orders")
      .select("requires_shipping")
      .eq("request_key", values.requestKey)
      .maybeSingle();
    if (existing.error) return { message: failureMessage };
    let requiresShipping = existing.data?.requires_shipping !== false;
    if (!existing.data) {
      const products = await createPublicClient()
        .from("products")
        .select("requires_shipping,is_sold_out")
        .eq("is_published", true)
        .in(
          "id",
          values.lines.map((line) => line.productId),
        );
      if (products.error || !products.data) return { message: failureMessage };
      if (products.data.length !== values.lines.length)
        return { message: unavailableMessage };
      if (products.data.some((product) => product.is_sold_out))
        return { message: soldOutMessage };
      const mode = productShippingMode(products.data);
      if (mode === "mixed") return { message: mixedShippingMessage };
      requiresShipping = mode === "shipping";
    }
    if (
      !existing.data &&
      displayedMode !== null &&
      displayedMode !== (requiresShipping ? "shipping" : "no-shipping")
    )
      return { message: staleOrderMessage };

    const consult = requiresShipping
      ? null
      : (displayedConsult ?? (await parseOrderConsult(formData)));
    if (consult && !consult.values)
      return { errors: consult.errors, message: orderInputMessage };

    const errors: NonNullable<OrderState["errors"]> = {};
    const address = requiresShipping
      ? parseOrderAddress(formData, errors)
      : values;
    if (Object.keys(errors).length)
      return { errors, message: orderInputMessage };

    const auth = await createClient();
    const { data: claims, error: authError } = await auth.auth.getClaims();
    if (authError && authError.name !== "AuthSessionMissingError")
      throw authError;
    const subject = claims?.claims?.sub;
    const userId =
      typeof subject === "string" && uuidPattern.test(subject.toLowerCase())
        ? subject.toLowerCase()
        : null;
    const orderArgs = {
      p_request_key: values.requestKey,
      p_user_id: userId,
      p_customer_name: values.name,
      p_customer_phone: values.phone,
      p_customer_email: values.email,
      p_postal_code: address.postalCode,
      p_address_line1: address.addressLine1,
      p_address_line2: address.addressLine2,
      p_shipping_fee: requiresShipping ? orderConfig.shippingFee : 0,
      p_items: values.lines.map((line) => ({
        product_id: line.productId,
        quantity: line.quantity,
      })),
    };
    const { data, error } = consult?.values
      ? await db.rpc("create_shop_consult_order", {
          ...orderArgs,
          p_birth_date: consult.values.birthDate,
          p_calendar: consult.values.calendar,
          p_birth_time: consult.values.birthTime,
          p_gender: consult.values.gender,
          p_question: consult.values.question,
        })
      : await db.rpc("create_shop_order", orderArgs);
    if (error)
      return {
        message: safeOrderError(error) ?? failureMessage,
      };
    if (!Array.isArray(data) || data.length !== 1) throw Error("ORDER_RESULT");
    const row = resultRow(data[0]);
    if (!row || (!requiresShipping && row.shippingFee !== 0))
      throw Error("ORDER_RESULT");
    const success = { ...row, requiresShipping };
    if (success.status !== "pending_payment") return { success };
    if (!row.replayed) {
      const { orderNo } = row;
      scheduleAdminNotice({
        kind: "shop",
        number: orderNo,
        amount: row.total,
        async loadDetails() {
          const { data, error } = await db
            .from("orders")
            .select("created_at,order_items(product_name,quantity)")
            .eq("order_no", orderNo)
            .order("line_no", { referencedTable: "order_items" })
            .maybeSingle();
          if (error || !data?.order_items.length) return null;
          return {
            receivedAt: data.created_at,
            productName: data.order_items
              .map((item) => `${item.product_name} × ${item.quantity}`)
              .join(", "),
          };
        },
      });
    }
    return { success: { ...success, bank: readBankTransferAccount() } };
  } catch {
    return { message: failureMessage };
  }
}
