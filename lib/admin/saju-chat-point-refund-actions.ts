"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "./auth";
import { readSajuChatRefundReceivedAt } from "./saju-chat-refund-input";
import { isSajuOrderId } from "./saju-order-rules";

export type PointRefundState = {
  success: boolean;
  message: string;
  voided?: boolean;
};

const adminRequired = "관리자 권한이 필요합니다.";
const invalidRefund =
  "포인트 환불 상태가 바뀌었습니다. 주문을 다시 열어 주세요.";
const notPoints = "포인트로 결제한 상담권 주문만 환불할 수 있습니다.";
const refundError =
  "포인트 환불을 확인하지 못했습니다. 잠시 후 같은 요청으로 다시 시도해 주세요.";

function failure(message: string): PointRefundState {
  return { success: false, message };
}

function readId(data: FormData, name: string) {
  const value = data.get(name);
  return typeof value === "string" && isSajuOrderId(value) ? value : null;
}

function rpcFailure(error: { code: string; message: string }) {
  if (error.code === "55P03")
    return failure("다른 처리가 진행 중입니다. 잠시 후 다시 시도해 주세요.");
  switch (error.message) {
    case "POINT_REFUND_INVALID_ADMIN":
      return failure(adminRequired);
    case "POINT_REFUND_INVALID_STATE":
    case "PARTIAL_REFUND_INVALID_STATE":
      return failure(invalidRefund);
    case "POINT_SPEND_NOT_FOUND":
      return failure("이 주문의 포인트 사용 기록을 찾지 못했습니다.");
    default:
      return failure(refundError);
  }
}

export async function prepareSajuChatPointRefund(
  _previous: PointRefundState,
  data: FormData,
): Promise<PointRefundState> {
  const admin = await requireAdmin();
  if (!admin) return failure(adminRequired);

  const orderId = readId(data, "orderId");
  const refundId = readId(data, "refundId");
  const kind = data.get("refundKind");
  if (!orderId || !refundId || (kind !== "full" && kind !== "partial"))
    return failure(invalidRefund);

  try {
    const db = createAdminClient();
    const { data: order, error: orderError } = await db
      .from("saju_chat_orders")
      .select("payment_method")
      .eq("id", orderId)
      .maybeSingle();
    if (orderError) return failure(refundError);
    if (!order) return failure(invalidRefund);
    if (order.payment_method !== "points") return failure(notPoints);

    // 진행 중인 환불은 최초 접수 정보와 환불 ID로 다시 확인한다.
    const { data: saved, error: savedError } = await db
      .from("saju_chat_partial_refunds")
      .select("received_at,eligibility_basis")
      .eq("id", refundId)
      .eq("order_id", orderId)
      .eq("refund_kind", kind)
      .maybeSingle<{ received_at: string; eligibility_basis: string }>();
    if (savedError) return failure(refundError);

    const input = data.get("eligibilityBasis");
    const basis =
      saved?.eligibility_basis ??
      (typeof input === "string" ? input.trim() : "");
    const receivedAt =
      saved?.received_at ??
      readSajuChatRefundReceivedAt(data.get("receivedAt"));
    if (!receivedAt)
      return failure("실제 접수 시각을 한국 시간으로 입력해 주세요.");
    if (!basis || basis.length > 1000)
      return failure("환불 근거를 1,000자 이내로 입력해 주세요.");

    const { data: refund, error } = await db
      .rpc(
        kind === "full"
          ? "prepare_saju_chat_full_refund"
          : "prepare_saju_chat_partial_refund",
        {
          p_order_id: orderId,
          p_refund_id: refundId,
          p_admin_id: admin.userId,
          p_received_at: receivedAt,
          p_eligibility_basis: basis,
        },
      )
      .select("id,voided_at")
      .maybeSingle<{ id: string; voided_at: string | null }>();
    if (error) return rpcFailure(error);
    if (!refund?.id) return failure(refundError);

    revalidatePath("/admin/saju-chat");
    if (refund.voided_at) {
      return {
        success: false,
        message:
          "환불 준비가 종료됐습니다. 부분 환불에는 답변을 받은 질문과 남은 질문이 모두 필요합니다.",
        voided: true,
      };
    }
    return { success: true, message: "" };
  } catch {
    return failure(refundError);
  }
}

export async function applySajuChatPointRefund(
  _previous: PointRefundState,
  data: FormData,
): Promise<PointRefundState> {
  const admin = await requireAdmin();
  if (!admin) return failure(adminRequired);

  const refundId = readId(data, "refundId");
  if (!refundId) return failure(invalidRefund);

  try {
    const db = createAdminClient();
    const { data: saved, error: savedError } = await db
      .from("saju_chat_partial_refunds")
      .select("saju_chat_orders!inner(payment_method)")
      .eq("id", refundId)
      .maybeSingle<{ saju_chat_orders: { payment_method: string } }>();
    if (savedError) return failure(refundError);
    if (!saved) return failure(invalidRefund);
    if (saved.saju_chat_orders.payment_method !== "points")
      return failure(notPoints);

    // 반영된 환불 ID를 다시 보내면 DB가 같은 기록을 반환한다.
    const { data: refund, error } = await db
      .rpc("apply_saju_chat_point_refund", {
        p_refund_id: refundId,
        p_admin_id: admin.userId,
      })
      .select("applied_at")
      .maybeSingle<{ applied_at: string | null }>();
    if (error) return rpcFailure(error);
    if (!refund?.applied_at) return failure(refundError);

    revalidatePath("/admin/saju-chat");
    return { success: true, message: "포인트를 돌려줬습니다." };
  } catch {
    return failure(refundError);
  }
}
