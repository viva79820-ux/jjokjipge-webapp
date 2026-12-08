"use server";

import { isAiSajuCharacterKey } from "@/components/ai-saju/shell/characters";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { confirmSajuChatPassPayment } from "./pass-payment";

const paymentIdPattern =
  /^saju-chat-([0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})$/;

type ChatPassReturnResult =
  { status: "confirmed"; href: string } | { status: "unavailable" | "retry" };

export async function confirmSajuChatPassReturn(
  paymentId: unknown,
  character: unknown,
): Promise<ChatPassReturnResult> {
  if (typeof paymentId !== "string") return { status: "unavailable" };
  const orderId = paymentIdPattern.exec(paymentId)?.[1];
  if (!orderId) return { status: "unavailable" };

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError?.name === "AuthRetryableFetchError") {
      return { status: "retry" };
    }
    if (authError || !user || user.is_anonymous) {
      return { status: "unavailable" };
    }

    // 주문 테이블은 서버만 읽을 수 있다. 회원과 결제 ID를 함께 대조한다.
    const { data: order, error: orderError } = await createAdminClient()
      .from("saju_chat_orders")
      .select("id")
      .eq("id", orderId)
      .eq("user_id", user.id)
      .eq("payment_id", paymentId)
      .maybeSingle();
    if (orderError) return { status: "retry" };
    if (!order) return { status: "unavailable" };

    const result = await confirmSajuChatPassPayment(orderId);
    if (!result.ok) {
      switch (result.reason) {
        case "invalid_order_id":
        case "order_not_found":
        case "order_not_payable":
        case "invalid_order_payment":
        case "amount_mismatch":
        case "currency_mismatch":
          return { status: "unavailable" };
        default:
          return { status: "retry" };
      }
    }

    const href =
      typeof character === "string" && isAiSajuCharacterKey(character)
        ? `/ai-saju/chat/${character}`
        : "/ai-saju/chat";
    return { status: "confirmed", href };
  } catch {
    return { status: "retry" };
  }
}
