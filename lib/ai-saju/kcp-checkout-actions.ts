"use server";

import { cookies } from "next/headers";
import { registerKcpLitePay } from "@/lib/payments/kcp";
import { productionOrigin, publicAbsoluteOrigin } from "@/lib/site-origin";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasSajuAccess } from "./access";
import { isAiSajuEnabled } from "./feature";
import { createSajuOrder, type SajuOrderState } from "./order-actions";
import {
  canAccessSajuOrder,
  getSajuSessionUserId,
  readSajuReportPayment,
} from "./report-view";

type KcpMethod = "kcp_test" | "kcp_live";
type CheckoutResult =
  | { ok: true; payUrl: string; fields: Record<string, string> }
  | { ok: false; message: string };

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const unavailable = "카드 결제가 아직 준비되지 않았어요.";
const invalidOrder = "카드 결제를 진행할 수 있는 주문을 찾지 못했어요.";
const registrationFailed =
  "카드 결제창을 열지 못했어요. 잠시 뒤 다시 시도해 주세요.";

function isUuid(value: unknown): value is string {
  return typeof value === "string" && uuidPattern.test(value);
}

function checkoutCookie(orderId: string) {
  return `saju_kcp_checkout_${orderId}`;
}

export async function getSajuKcpCheckoutMethod(): Promise<KcpMethod | null> {
  if (!isAiSajuEnabled()) return null;
  switch (process.env.KCP_ENV) {
    case "test":
      return "kcp_test";
    case "live":
      return "kcp_live";
    default:
      return null;
  }
}

export async function createSajuKcpOrder(
  form: FormData,
): Promise<SajuOrderState> {
  const method = await getSajuKcpCheckoutMethod();
  if (!method) return { ok: false, message: unavailable };
  const requestKey = form instanceof FormData ? form.get("requestKey") : null;
  if (!isUuid(requestKey)) return { ok: false, message: invalidOrder };

  const created = await createSajuOrder(null, form, method);
  if (
    created.ok &&
    created.paymentMethod === method &&
    created.paymentStatus === "pending"
  ) {
    // 상점 주문번호에 드러나는 주문 UUID 대신 주문 생성 요청 키로 브라우저를 확인한다.
    (await cookies()).set(checkoutCookie(created.orderId), requestKey, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/ai-saju",
      maxAge: 15 * 60,
    });
  }
  return created;
}

export async function startSajuKcpCheckout(input: {
  orderId: string;
  device: "web" | "mobile";
}): Promise<CheckoutResult> {
  const { orderId, device } = input ?? {};
  if (!isUuid(orderId) || (device !== "web" && device !== "mobile")) {
    return { ok: false, message: invalidOrder };
  }

  const method = await getSajuKcpCheckoutMethod();
  if (!method) return { ok: false, message: unavailable };
  try {
    const requestKey = (await cookies()).get(checkoutCookie(orderId))?.value;
    if (!isUuid(requestKey)) return { ok: false, message: invalidOrder };

    const { data: order, error } = await createAdminClient()
      .from("saju_orders")
      .select(
        "payment_method, payment_status, payment_id, amount, product_name, user_id",
      )
      .eq("id", orderId)
      .eq("request_key", requestKey)
      .maybeSingle();
    if (error) return { ok: false, message: registrationFailed };
    if (
      !order ||
      order.payment_method !== method ||
      order.payment_status !== "pending" ||
      order.payment_id !== `r${orderId.replaceAll("-", "")}` ||
      !Number.isSafeInteger(order.amount) ||
      order.amount <= 0 ||
      typeof order.product_name !== "string"
    ) {
      return { ok: false, message: invalidOrder };
    }
    if (
      order.user_id !== null &&
      order.user_id !== (await getSajuSessionUserId())
    ) {
      return { ok: false, message: invalidOrder };
    }

    const origin = publicAbsoluteOrigin() ?? productionOrigin;
    const failUrl = new URL("/ai-saju/pay/return", origin);
    failUrl.search = new URLSearchParams({
      order: orderId,
      result: "failed",
      code: "approve_failed",
    }).toString();
    const registration = await registerKcpLitePay({
      orderNo: order.payment_id,
      amount: order.amount,
      productName: order.product_name,
      payMethod: "CARD",
      regType: device,
      returnUrl: `${origin}/api/kcp/return`,
      failUrl: failUrl.href,
    });
    if (!registration.ok) return { ok: false, message: registrationFailed };
    return {
      ok: true,
      payUrl: registration.payUrl,
      fields: {
        approval_key: registration.approvalKey,
        ordr_idxx: order.payment_id,
        shop_user_id: order.user_id ?? order.payment_id,
      },
    };
  } catch {
    return { ok: false, message: registrationFailed };
  }
}

// 복귀 URL의 result는 표시 분기일 뿐, 결제 상태나 열람 권한을 만들지 않는다.
export async function readSajuKcpPaidMethod(
  orderId: string,
): Promise<KcpMethod | null> {
  if (!isUuid(orderId) || !isAiSajuEnabled()) return null;
  try {
    const [cookieAccess, userId] = await Promise.all([
      hasSajuAccess(orderId),
      getSajuSessionUserId().catch(() => null),
    ]);
    if (!cookieAccess && !userId) return null;
    const { data: order, error } = await createAdminClient()
      .from("saju_orders")
      .select(
        "payment_method, payment_status, paid_at, expires_at, personal_purged_at, user_id",
      )
      .eq("id", orderId)
      .maybeSingle();
    if (error || !order || !canAccessSajuOrder(order, userId, cookieAccess)) {
      return null;
    }
    const payment = readSajuReportPayment(order, Date.now());
    if (!payment.ok) return null;
    return payment.paymentMethod === "kcp_test" ||
      payment.paymentMethod === "kcp_live"
      ? payment.paymentMethod
      : null;
  } catch {
    return null;
  }
}
