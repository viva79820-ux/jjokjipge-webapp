"use server";

import {
  PaymentClient,
  type Payment,
  type PaymentCancellation,
} from "@portone/server-sdk/payment";
import { revalidatePath } from "next/cache";
import { cancelKcpPayment } from "@/lib/payments/kcp";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "./auth";
import { readSajuChatRefundReceivedAt } from "./saju-chat-refund-input";
import { isSajuKcpPaymentMethod, isSajuOrderId } from "./saju-order-rules";

export type SajuChatPartialRefundState = { success: boolean; message: string };

const adminRequired = "관리자 권한이 필요합니다.";
const invalidState = "부분 환불 상태가 바뀌었습니다. 주문을 다시 열어 주세요.";
const dbError = "부분 환불을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.";
const kcpNeedsReview =
  "KCP 부분 환불이 처리 중이거나 반영 여부를 확인해야 합니다. 다시 취소하지 말고 KCP 거래 내역을 확인해 주세요.";

function failure(message: string): SajuChatPartialRefundState {
  return { success: false, message };
}

function success(message = ""): SajuChatPartialRefundState {
  revalidatePath("/admin/saju-chat");
  return { success: true, message };
}

function refundError(error: { message: string }) {
  switch (error.message) {
    case "PARTIAL_REFUND_NOT_ELIGIBLE":
      return failure(
        "부분 환불 대상이 아닙니다. 접수 시각과 상담권 상태를 확인해 주세요.",
      );
    case "PARTIAL_REFUND_PAYMENT_MISMATCH":
      return failure(
        "저장된 주문 정보 또는 환불 금액이 포트원 결과와 다릅니다.",
      );
    case "PARTIAL_REFUND_INVALID_STATE":
      return failure(invalidState);
    default:
      return failure(dbError);
  }
}

export async function prepareSajuChatPartialRefund(
  _previous: SajuChatPartialRefundState,
  formData: FormData,
): Promise<SajuChatPartialRefundState> {
  const admin = await requireAdmin();
  if (!admin) return failure(adminRequired);

  const orderId = formData.get("orderId");
  if (typeof orderId !== "string" || !isSajuOrderId(orderId)) {
    return failure("상담권 주문 UUID를 확인해 주세요.");
  }

  const refundId = formData.get("refundId");
  if (
    refundId !== null &&
    (typeof refundId !== "string" || !isSajuOrderId(refundId))
  ) {
    return failure(invalidState);
  }

  try {
    const db = createAdminClient();
    const { data: order, error: orderError } = await db
      .from("saju_chat_orders")
      .select("payment_method")
      .eq("id", orderId)
      .maybeSingle();
    if (orderError) return failure(dbError);
    if (
      order?.payment_method !== "portone_test" &&
      !isSajuKcpPaymentMethod(order?.payment_method)
    )
      return failure(invalidState);
    let receivedAt: string | null;
    let basis: string;
    if (refundId) {
      const { data, error } = await db
        .from("saju_chat_partial_refunds")
        .select("received_at,eligibility_basis")
        .eq("id", refundId)
        .eq("order_id", orderId)
        .is("applied_at", null)
        .is("voided_at", null)
        .maybeSingle<{ received_at: string; eligibility_basis: string }>();
      if (error) return failure(dbError);
      if (!data) return failure(invalidState);
      receivedAt = data.received_at;
      basis = data.eligibility_basis;
    } else {
      receivedAt = readSajuChatRefundReceivedAt(formData.get("receivedAt"));
      const input = formData.get("eligibilityBasis");
      basis = typeof input === "string" ? input.trim() : "";
      if (!receivedAt)
        return failure(
          "현재까지의 실제 접수 시각을 한국 시간으로 입력해 주세요.",
        );
      if (!basis)
        return failure(
          "청약철회 기간 안에 해당한다고 판단한 근거를 입력해 주세요.",
        );
    }

    const { data, error } = await db
      .rpc("prepare_saju_chat_partial_refund", {
        p_order_id: orderId,
        p_refund_id: refundId ?? crypto.randomUUID(),
        p_admin_id: admin.userId,
        p_received_at: receivedAt,
        p_eligibility_basis: basis,
      })
      .maybeSingle<{ voided_at: string | null }>();
    if (error) return refundError(error);
    if (!data) return failure(dbError);
    if (data.voided_at) {
      revalidatePath("/admin/saju-chat");
      return failure(
        "부분 환불을 준비하려면 답변 완료 질문과 남은 질문이 모두 있어야 합니다.",
      );
    }
  } catch {
    return failure(dbError);
  }

  return success();
}

type RefundOrder = {
  payment_id: string;
  kcp_tno: string | null;
  payment_method: string;
  payment_status: string;
  amount: number;
  currency: string;
  saju_chat_passes: {
    payment_id: string | null;
    payment_status: string;
    amount: number;
  } | null;
};

type VerifiedCancellation = {
  cancellationId: string;
  amount: number;
  total: number;
};

function verifyCancellation(
  payment: Payment,
  order: RefundOrder,
  expectedAmount: number,
): VerifiedCancellation | SajuChatPartialRefundState {
  if (
    !payment ||
    typeof payment !== "object" ||
    !("id" in payment) ||
    payment.id !== order.payment_id
  )
    return failure("포트원 결제 ID가 주문과 다릅니다.");
  if (payment.status !== "PARTIAL_CANCELLED")
    return failure("포트원 결제 상태가 부분 취소 완료가 아닙니다.");
  if (payment.currency !== "KRW")
    return failure("포트원 결제 통화가 원화(KRW)가 아닙니다.");
  if (payment.amount?.total !== order.amount)
    return failure("포트원 원결제액이 주문 금액과 다릅니다.");

  // 포트원 취소 내역의 배열 순서에 의존하지 않고 마지막 요청을 찾는다.
  const entries = payment.cancellations;
  if (!Array.isArray(entries) || !entries.length) {
    return failure("포트원 취소 내역을 찾을 수 없습니다.");
  }
  let last: PaymentCancellation | null = null;
  let lastTime = -Infinity;
  for (const entry of entries) {
    const time =
      entry &&
      typeof entry === "object" &&
      "requestedAt" in entry &&
      typeof entry.requestedAt === "string"
        ? Date.parse(entry.requestedAt)
        : Number.NaN;
    if (!Number.isFinite(time))
      return failure("포트원 취소 요청 시각을 확인할 수 없습니다.");
    if (time < lastTime) continue;
    last = time === lastTime ? null : entry;
    lastTime = time;
  }

  if (
    last?.status !== "SUCCEEDED" ||
    typeof last.id !== "string" ||
    !last.id.trim()
  ) {
    return failure(
      "마지막 포트원 취소 건이 성공했는지와 취소 ID를 확인해 주세요.",
    );
  }
  if (last.totalAmount !== expectedAmount)
    return failure("마지막 포트원 취소 금액이 확정 금액과 다릅니다.");
  if (payment.amount.cancelled !== expectedAmount)
    return failure("포트원 누적 취소액이 확정 금액과 다릅니다.");
  return {
    cancellationId: last.id,
    amount: last.totalAmount,
    total: payment.amount.cancelled,
  };
}

type AdminDb = ReturnType<typeof createAdminClient>;

function claimKcpRefund(db: AdminDb, refundId: string, adminId: string) {
  // 상담권 주문마다 활성 환불은 하나다. 기존 반영 담당자 칸으로 분산 요청을 선점한다.
  return db
    .from("saju_chat_partial_refunds")
    .update({ applied_by: adminId })
    .eq("id", refundId)
    .eq("refund_kind", "partial")
    .is("applied_at", null)
    .is("voided_at", null)
    .is("applied_by", null)
    .select("id")
    .maybeSingle();
}

function releaseKcpRefund(db: AdminDb, refundId: string, adminId: string) {
  return db
    .from("saju_chat_partial_refunds")
    .update({ applied_by: null })
    .eq("id", refundId)
    .eq("applied_by", adminId)
    .is("applied_at", null);
}

async function applyKcpPartialRefund(
  db: AdminDb,
  order: RefundOrder,
  refundId: string,
  expectedAmount: number,
  adminId: string,
): Promise<SajuChatPartialRefundState> {
  const { kcp_tno: tno, saju_chat_passes: pass } = order;
  if (
    !tno ||
    order.payment_status !== "paid" ||
    pass?.payment_status !== "refund_pending" ||
    pass.payment_id !== order.payment_id ||
    pass.amount !== order.amount
  )
    return failure(invalidState);
  if (order.payment_method !== `kcp_${process.env.KCP_ENV}`)
    return failure("주문의 KCP 결제 환경과 서버 설정이 다릅니다.");

  const claim = await claimKcpRefund(db, refundId, adminId);
  if (claim.error) return failure(dbError);
  if (!claim.data) return failure(kcpNeedsReview);

  try {
    const cancellation = await cancelKcpPayment({
      tno,
      reason: "AI 사주 상담권 부분 환불",
      partial: { amount: expectedAmount, remainingAmount: order.amount },
    });
    if (!cancellation.ok) {
      // 연결·응답 오류는 실제 취소 여부가 불명확하므로 선점을 해제하지 않는다.
      if (!/^(?:[A-Z0-9]{4}|config|invalid_input)$/.test(cancellation.code))
        return failure(kcpNeedsReview);
      const { error } = await releaseKcpRefund(db, refundId, adminId);
      return failure(
        error ? kcpNeedsReview : "KCP 부분 취소가 거절되었습니다.",
      );
    }

    const { cancelSeq, canceledAmount, remainingAmount } = cancellation;
    // 문서상 초 단위 취소 시각은 고유하지 않다. 고유번호가 없으면 재취소하지 않는다.
    if (
      !cancelSeq ||
      cancellation.tno !== tno ||
      canceledAmount !== expectedAmount ||
      remainingAmount !== order.amount - expectedAmount
    )
      return failure(kcpNeedsReview);

    // 증빙과 반영 시각은 DB 제약에 따라 이 RPC에서 함께 저장한다.
    const { error } = await db.rpc("apply_saju_chat_partial_refund", {
      p_refund_id: refundId,
      p_payment_id: order.payment_id,
      p_cancellation_id: cancelSeq,
      p_cancelled_amount: canceledAmount,
      p_cancelled_total: order.amount - remainingAmount,
    });
    if (error) return failure(kcpNeedsReview);
  } catch {
    return failure(kcpNeedsReview);
  }
  return success("부분 환불을 반영했습니다.");
}

export async function applySajuChatPartialRefund(
  _previous: SajuChatPartialRefundState,
  formData: FormData,
): Promise<SajuChatPartialRefundState> {
  const admin = await requireAdmin();
  if (!admin) return failure(adminRequired);

  const refundId = formData.get("refundId");
  if (typeof refundId !== "string" || !isSajuOrderId(refundId))
    return failure(invalidState);

  try {
    const db = createAdminClient();
    const { data: refund, error: readError } = await db
      .from("saju_chat_partial_refunds")
      .select("order_id,expected_amount,applied_at")
      .eq("id", refundId)
      .is("voided_at", null)
      .maybeSingle<{
        order_id: string;
        expected_amount: number | null;
        applied_at: string | null;
      }>();
    if (readError) return failure(dbError);
    if (!refund) return failure(invalidState);
    if (refund.applied_at) return success("부분 환불을 반영했습니다.");

    const expectedAmount = refund.expected_amount;
    if (expectedAmount === null)
      return failure("부분 환불 금액을 먼저 확정해 주세요.");
    const { data: order, error: orderError } = await db
      .from("saju_chat_orders")
      .select(
        "payment_id,kcp_tno,payment_method,payment_status,amount,currency,saju_chat_passes(payment_id,payment_status,amount)",
      )
      .eq("id", refund.order_id)
      .maybeSingle<RefundOrder>();
    if (orderError) return failure(dbError);
    if (
      !order?.payment_id ||
      (order.payment_method !== "portone_test" &&
        !isSajuKcpPaymentMethod(order.payment_method)) ||
      order.currency !== "KRW" ||
      !Number.isSafeInteger(order.amount) ||
      !Number.isSafeInteger(expectedAmount) ||
      expectedAmount <= 0 ||
      expectedAmount >= order.amount
    ) {
      return failure("저장된 주문 정보 또는 확정 금액을 확인해 주세요.");
    }

    if (isSajuKcpPaymentMethod(order.payment_method))
      return await applyKcpPartialRefund(
        db,
        order,
        refundId,
        expectedAmount,
        admin.userId,
      );

    let payment: Payment;
    try {
      const secret = process.env.PORTONE_API_SECRET?.trim();
      if (!secret) return failure("포트원 결제 조회 설정을 확인해 주세요.");
      payment = await PaymentClient({ secret }).getPayment({
        paymentId: order.payment_id,
      });
    } catch {
      return failure(
        "포트원 결제를 조회하지 못했습니다. 잠시 후 다시 시도해 주세요.",
      );
    }
    const verified = verifyCancellation(payment, order, expectedAmount);
    if ("message" in verified) return verified;

    const { error } = await db.rpc("apply_saju_chat_partial_refund", {
      p_refund_id: refundId,
      p_payment_id: order.payment_id,
      p_cancellation_id: verified.cancellationId,
      p_cancelled_amount: verified.amount,
      p_cancelled_total: verified.total,
    });
    if (error) return refundError(error);
  } catch {
    return failure(dbError);
  }

  return success("부분 환불을 반영했습니다.");
}

export async function voidSajuChatPartialRefund(
  _previous: SajuChatPartialRefundState,
  formData: FormData,
): Promise<SajuChatPartialRefundState> {
  const admin = await requireAdmin();
  if (!admin) return failure(adminRequired);

  const refundId = formData.get("refundId");
  if (typeof refundId !== "string" || !isSajuOrderId(refundId))
    return failure(invalidState);

  try {
    const db = createAdminClient();
    const { data: refund, error: readError } = await db
      .from("saju_chat_partial_refunds")
      .select("expected_amount,saju_chat_orders!inner(payment_method)")
      .eq("id", refundId)
      .maybeSingle<{
        expected_amount: number | null;
        saju_chat_orders: { payment_method: string };
      }>();
    if (readError) return failure(dbError);
    if (!refund) return failure(invalidState);
    if (
      refund.saju_chat_orders.payment_method === "bank_transfer" &&
      refund.expected_amount !== null
    )
      return failure(
        "금액이 확정된 무통장 환불입니다. 주문을 다시 열어 주세요.",
      );

    const isKcp = isSajuKcpPaymentMethod(
      refund.saju_chat_orders.payment_method,
    );
    if (isKcp) {
      const claim = await claimKcpRefund(db, refundId, admin.userId);
      if (claim.error) return failure(dbError);
      if (!claim.data) return failure(kcpNeedsReview);
    }

    const { error } = await db.rpc("void_saju_chat_partial_refund", {
      p_refund_id: refundId,
    });
    if (isKcp) {
      if (error && !error.code) return failure(kcpNeedsReview);
      const released = await releaseKcpRefund(db, refundId, admin.userId);
      if (released.error) return failure(kcpNeedsReview);
    }
    if (error) return refundError(error);
  } catch {
    return failure(dbError);
  }

  return success("환불 준비를 취소했습니다.");
}
