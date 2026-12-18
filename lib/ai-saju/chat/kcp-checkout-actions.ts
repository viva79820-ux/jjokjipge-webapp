"use server";

import { registerKcpLitePay } from "@/lib/payments/kcp";
import { productionOrigin, publicAbsoluteOrigin } from "@/lib/site-origin";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

type KcpMethod = "kcp_test" | "kcp_live";
type CheckoutResult =
  | { ok: true; payUrl: string; fields: Record<string, string> }
  | { ok: false; message: string };

const productName = "AI 사주 대화 상담권";
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const loginRequired = "로그인 상태를 확인한 뒤 다시 시도해 주세요.";
const unavailable = "카드 결제가 아직 준비되지 않았어요.";
const invalidOrder = "카드 결제를 진행할 수 있는 주문을 찾지 못했어요.";
const registrationFailed =
  "카드 결제창을 열지 못했어요. 잠시 뒤 다시 시도해 주세요.";

function isUuid(value: unknown): value is string {
  return typeof value === "string" && uuidPattern.test(value);
}

export async function getSajuChatKcpCheckoutMethod(): Promise<KcpMethod | null> {
  switch (process.env.KCP_ENV) {
    case "test":
      return "kcp_test";
    case "live":
      return "kcp_live";
    default:
      return null;
  }
}

export async function startSajuChatKcpCheckout(input: {
  orderId: string;
  device: "web" | "mobile";
}): Promise<CheckoutResult> {
  const { orderId, device } = input ?? {};
  if (!isUuid(orderId) || (device !== "web" && device !== "mobile")) {
    return { ok: false, message: invalidOrder };
  }
  const method = await getSajuChatKcpCheckoutMethod();
  if (!method) return { ok: false, message: unavailable };

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user?.id || user.is_anonymous) {
      return { ok: false, message: loginRequired };
    }

    const id = orderId.toLowerCase();
    const { data: order, error } = await createAdminClient()
      .from("saju_chat_orders")
      .select(
        "payment_method, payment_status, payment_id, amount, currency, user_id",
      )
      .eq("id", id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (error) return { ok: false, message: registrationFailed };
    if (
      !order ||
      order.user_id !== user.id ||
      order.payment_method !== method ||
      order.payment_status !== "pending" ||
      order.currency !== "KRW" ||
      order.payment_id !== `c${id.replaceAll("-", "")}` ||
      !Number.isSafeInteger(order.amount) ||
      order.amount <= 0
    ) {
      return { ok: false, message: invalidOrder };
    }

    const origin = publicAbsoluteOrigin() ?? productionOrigin;
    const failUrl = new URL("/ai-saju/chat/pay/return", origin);
    failUrl.search = new URLSearchParams({
      order: id,
      result: "failed",
      code: "approve_failed",
    }).toString();
    const registration = await registerKcpLitePay({
      orderNo: order.payment_id,
      amount: order.amount,
      productName,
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
        shop_user_id: user.id,
      },
    };
  } catch {
    return { ok: false, message: registrationFailed };
  }
}
