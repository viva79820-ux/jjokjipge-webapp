import "server-only";

import { orderConfig } from "@/lib/order-config";
import { mixedShippingMessage, uuid } from "@/lib/products/rules";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  isOrderNumber,
  orderInputMessage,
  parseOrderConsult,
  parseOrderForm,
  staleOrderMessage,
} from "./rules";
import type { OrderState, OrderStatus } from "./types";

export type ShopKcpPaymentMethod = "kcp_test" | "kcp_live";

export type ShopKcpOrderResult =
  | {
      ok: true;
      orderId: string;
      orderNo: string;
      kcpOrderNo: string;
      amount: number;
      paymentMethod: ShopKcpPaymentMethod;
      status: OrderStatus;
      replayed: boolean;
    }
  | { ok: false; message: string; errors?: OrderState["errors"] };

const failureMessage = "주문을 접수하지 못했어요. 잠시 후 다시 시도해 주세요.";
const statuses = new Set<OrderStatus>([
  "pending_payment",
  "payment_confirmed",
  "shipping",
  "completed",
  "cancelled",
]);

function orderError(error: { code?: string; message?: string }) {
  if (error.code !== "P0001") return failureMessage;
  switch (error.message) {
    case "SHOP_ORDER_MIXED_SHIPPING":
      return mixedShippingMessage;
    case "SHOP_CONSULT_REQUIRES_NO_SHIPPING":
    case "SHOP_KCP_ORDER_SHIPPING_MISMATCH":
    case "ORDER_INPUT_INVALID":
      return staleOrderMessage;
    case "ORDER_CONSULT_INVALID":
      return "입력한 상담 정보를 다시 확인해 주세요.";
    case "ORDER_PRODUCT_SOLD_OUT":
      return "품절된 상품이 있어요. 장바구니를 다시 확인해 주세요.";
    case "ORDER_PRODUCT_UNAVAILABLE":
      return "판매가 중지되었거나 찾을 수 없는 상품이 있어요. 장바구니를 다시 확인해 주세요.";
    case "ORDER_IDEMPOTENCY_CONFLICT":
      return "이미 처리한 주문과 내용이 달라요. 주문서를 새로고침해 주세요.";
    default:
      return failureMessage;
  }
}

function orderResult(
  data: unknown,
  paymentMethod: ShopKcpPaymentMethod,
): ShopKcpOrderResult {
  if (!Array.isArray(data) || data.length !== 1 || !data[0]) {
    return { ok: false, message: failureMessage };
  }
  const row: Record<string, unknown> = data[0];
  const storedAmount = row.total_amount;
  const amount =
    typeof storedAmount === "string" && /^\d+(?:\.0+)?$/.test(storedAmount)
      ? Number(storedAmount)
      : storedAmount;
  if (
    !uuid(row.order_id) ||
    !isOrderNumber(row.order_number) ||
    row.kcp_order_no !== `s${row.order_id.replaceAll("-", "")}` ||
    typeof amount !== "number" ||
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    typeof row.order_status !== "string" ||
    !statuses.has(row.order_status as OrderStatus) ||
    typeof row.replayed !== "boolean"
  ) {
    return { ok: false, message: failureMessage };
  }
  return {
    ok: true,
    orderId: row.order_id,
    orderNo: row.order_number,
    kcpOrderNo: row.kcp_order_no,
    amount,
    paymentMethod,
    status: row.order_status as OrderStatus,
    replayed: row.replayed,
  };
}

export async function createShopKcpOrder(
  form: FormData,
): Promise<ShopKcpOrderResult> {
  const env = process.env.KCP_ENV;
  if (env !== "test" && env !== "live") {
    return { ok: false, message: "카드 결제가 아직 준비되지 않았어요." };
  }
  const paymentMethod = `kcp_${env}` as const;
  const modes = form instanceof FormData ? form.getAll("shippingMode") : [];
  const mode = modes.length === 1 ? modes[0] : null;
  if (mode !== "shipping" && mode !== "no-shipping") {
    return { ok: false, message: staleOrderMessage };
  }

  const parsed = parseOrderForm(form, mode === "shipping");
  if (parsed.stale) return { ok: false, message: staleOrderMessage };
  if (!parsed.values) {
    return { ok: false, errors: parsed.errors, message: orderInputMessage };
  }

  try {
    const consult =
      mode === "no-shipping" ? await parseOrderConsult(form) : null;
    if (consult && !consult.values) {
      return { ok: false, errors: consult.errors, message: orderInputMessage };
    }

    const auth = await createClient();
    const { data: claims, error: authError } = await auth.auth.getClaims();
    if (authError && authError.name !== "AuthSessionMissingError") {
      return { ok: false, message: failureMessage };
    }
    const subject = claims?.claims?.sub;
    const {
      requestKey,
      name,
      phone,
      email,
      postalCode,
      addressLine1,
      addressLine2,
      lines,
    } = parsed.values;
    const args = {
      p_request_key: requestKey,
      p_user_id: uuid(subject) ? subject.toLowerCase() : null,
      p_customer_name: name,
      p_customer_phone: phone,
      p_customer_email: email,
      p_postal_code: postalCode,
      p_address_line1: addressLine1,
      p_address_line2: addressLine2,
      p_shipping_fee: mode === "shipping" ? orderConfig.shippingFee : 0,
      p_items: lines.map((line) => ({
        product_id: line.productId,
        quantity: line.quantity,
      })),
      p_payment_method: paymentMethod,
    };

    // 배송 모드는 RPC 선택에만 쓰고, 주문 가능 여부와 금액은 DB 트랜잭션에서 확정한다.
    const db = createAdminClient();
    const { data, error } = consult?.values
      ? await db.rpc("create_shop_kcp_consult_order", {
          ...args,
          p_birth_date: consult.values.birthDate,
          p_calendar: consult.values.calendar,
          p_birth_time: consult.values.birthTime,
          p_gender: consult.values.gender,
          p_question: consult.values.question,
        })
      : await db.rpc("create_shop_kcp_order", args);
    if (error) return { ok: false, message: orderError(error) };
    return orderResult(data, paymentMethod);
  } catch {
    return { ok: false, message: failureMessage };
  }
}
