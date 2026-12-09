"use server";

import { revalidatePath } from "next/cache";
import { verifySajuChatFullRefund } from "@/lib/payments/portone";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "./auth";
import { isSajuOrderId } from "./saju-order-rules";

export type SajuChatRefundState = { success: boolean; message: string };

export async function reflectSajuChatFullRefund(
  _previous: SajuChatRefundState,
  formData: FormData,
): Promise<SajuChatRefundState> {
  if (!(await requireAdmin()))
    return { success: false, message: "관리자 권한이 필요합니다." };

  const orderId = formData.get("orderId");
  if (typeof orderId !== "string" || !isSajuOrderId(orderId))
    return { success: false, message: "상담권 주문 UUID를 확인해 주세요." };

  try {
    const db = createAdminClient();
    const { data: order, error: readError } = await db
      .from("saju_chat_orders")
      .select("payment_id,payment_method,payment_status,amount,currency")
      .eq("id", orderId)
      .maybeSingle();
    if (readError)
      return {
        success: false,
        message: "상담권 주문을 불러오지 못했습니다. 다시 시도해 주세요.",
      };
    if (!order)
      return { success: false, message: "상담권 주문을 찾을 수 없습니다." };
    if (order.payment_method !== "portone_test")
      return {
        success: false,
        message: "포트원으로 결제한 주문을 확인해 주세요.",
      };

    if (order.payment_status !== "refunded") {
      if (order.payment_status !== "paid")
        return {
          success: false,
          message: "결제 완료된 주문만 환불을 반영할 수 있습니다.",
        };

      // 기존 포트원 검증 함수는 9,900원(KRW) 전액 취소만 확인한다.
      if (order.amount !== 9_900 || order.currency !== "KRW")
        return {
          success: false,
          message: "저장된 주문 금액 또는 통화가 상담권 결제 조건과 다릅니다.",
        };

      const refund = await verifySajuChatFullRefund(order.payment_id);
      if (!refund.ok)
        return {
          success: false,
          message:
            refund.reason === "not_full_refund"
              ? "포트원에서 주문 금액 전액이 취소됐는지 확인해 주세요."
              : "포트원 결제 정보를 확인하지 못했습니다. 다시 시도해 주세요.",
        };

      const { error } = await db.rpc("apply_saju_chat_full_refund", {
        p_order_id: orderId,
        p_payment_id: order.payment_id,
        p_refunded_amount: order.amount,
      });
      if (error)
        return {
          success: false,
          message:
            error.code === "55P03"
              ? "다른 작업이 상담권을 처리 중입니다. 잠시 후 다시 시도해 주세요."
              : "환불을 반영하지 못했습니다. 주문 상태를 확인해 주세요.",
        };
    }
  } catch {
    return {
      success: false,
      message:
        "환불 반영에 실패했습니다. 주문 상태를 확인한 뒤 다시 시도해 주세요.",
    };
  }

  revalidatePath("/admin/saju-chat");
  return { success: true, message: "전액 환불을 반영했습니다." };
}
