"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "./auth";
import { readSajuChatRefundReceivedAt } from "./saju-chat-refund-input";
import { isSajuOrderId } from "./saju-order-rules";

type BankActionState = {
  success: boolean;
  message: string;
};

type PrepareState = BankActionState & { voided?: boolean };

const adminRequired = "관리자 권한이 필요합니다.";
const invalidRefund = "환불 상태가 바뀌었습니다. 주문을 다시 열어 주세요.";
const refundError = "환불을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.";

function failure(message: string): BankActionState {
  return { success: false, message };
}

function readId(data: FormData, name: string) {
  const value = data.get(name);
  return typeof value === "string" && isSajuOrderId(value) ? value : null;
}

function readKind(data: FormData) {
  const value = data.get("refundKind");
  return value === "full" || value === "partial" ? value : null;
}

export async function confirmSajuChatDeposit(
  _previous: BankActionState,
  data: FormData,
): Promise<BankActionState> {
  const admin = await requireAdmin();
  if (!admin) return failure(adminRequired);
  const id = readId(data, "orderId");
  if (!id) return failure("상담권 주문 번호를 확인해 주세요.");

  const { data: pass, error } = await createAdminClient()
    .rpc("confirm_saju_chat_order_deposit", {
      p_order_id: id,
      p_admin_id: admin.userId,
    })
    .maybeSingle<{ id: string }>();
  if (error?.message === "SAJU_CHAT_ORDER_NOT_PENDING") {
    return failure(
      "취소됐거나 입금 대기 상태가 바뀐 주문입니다. 주문을 다시 확인해 주세요.",
    );
  }
  if (error || !pass?.id) {
    return failure(
      "입금을 확인하지 못했습니다. 주문을 확인하고 다시 시도해 주세요.",
    );
  }

  revalidatePath("/admin/saju-chat");
  redirect(`/admin/saju-chat?order=${id}`);
}

export async function prepareSajuChatBankRefund(
  _previous: PrepareState,
  data: FormData,
): Promise<PrepareState> {
  const admin = await requireAdmin();
  if (!admin) return failure(adminRequired);
  const orderId = readId(data, "orderId");
  const refundId = readId(data, "refundId");
  const kind = readKind(data);
  if (!orderId || !refundId || !kind) return failure(invalidRefund);

  const db = createAdminClient();
  const [order, saved] = await Promise.all([
    db
      .from("saju_chat_orders")
      .select("payment_method")
      .eq("id", orderId)
      .maybeSingle(),
    db
      .from("saju_chat_partial_refunds")
      .select("received_at,eligibility_basis")
      .eq("id", refundId)
      .eq("order_id", orderId)
      .eq("refund_kind", kind)
      .maybeSingle<{ received_at: string; eligibility_basis: string }>(),
  ]);
  if (order.error || saved.error) return failure(refundError);
  if (order.data?.payment_method !== "bank_transfer")
    return failure(invalidRefund);

  const input = data.get("eligibilityBasis");
  const basis =
    saved.data?.eligibility_basis ??
    (typeof input === "string" ? input.trim() : "");
  const receivedAt =
    saved.data?.received_at ??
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
    .maybeSingle<{ id: string; voided_at: string | null }>();
  if (error?.message === "PARTIAL_REFUND_INVALID_STATE")
    return failure(invalidRefund);
  if (error || !refund?.id) return failure(refundError);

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
}

export async function applySajuChatBankRefund(
  _previous: BankActionState,
  data: FormData,
): Promise<BankActionState> {
  const admin = await requireAdmin();
  if (!admin) return failure(adminRequired);
  const refundId = readId(data, "refundId");
  const kind = readKind(data);
  if (!refundId || !kind) return failure(invalidRefund);

  const evidence = data.get("bankReference");
  const reference = typeof evidence === "string" ? evidence.trim() : "";
  const input = data.get("bankAmount");
  const amount =
    typeof input === "string" && /^[1-9]\d{0,9}$/.test(input)
      ? Number(input)
      : 0;
  if (!reference || reference.length > 120 || /[\r\n]/.test(reference))
    return failure("은행 거래번호 등 송금 증빙을 120자 이내로 입력해 주세요.");
  if (!amount || amount > 2_147_483_647)
    return failure("실제로 송금한 금액을 원 단위 숫자로 입력해 주세요.");

  const { data: refund, error } = await createAdminClient()
    .rpc(
      kind === "full"
        ? "apply_saju_chat_bank_full_refund"
        : "apply_saju_chat_bank_partial_refund",
      {
        p_refund_id: refundId,
        p_bank_refund_reference: reference,
        p_refunded_amount: amount,
        p_admin_id: admin.userId,
      },
    )
    .maybeSingle<{ applied_at: string | null }>();
  if (error?.message === "BANK_REFUND_PAYMENT_MISMATCH")
    return failure(
      "확정 금액이나 송금 증빙이 기록과 다르거나 이미 사용한 증빙입니다. 다시 확인해 주세요.",
    );
  if (error?.message === "BANK_REFUND_INVALID_STATE")
    return failure(invalidRefund);
  if (error || !refund?.applied_at) return failure(refundError);

  revalidatePath("/admin/saju-chat");
  return { success: true, message: "송금 환불을 기록했습니다." };
}
