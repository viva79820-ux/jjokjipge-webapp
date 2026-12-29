"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "./auth";
import { notifyReservationConfirmed } from "@/lib/email/notify-reservation";
import type { CounselorRelation } from "@/lib/email/reservation-confirmed-message";
import { cancelKcpPayment } from "@/lib/payments/kcp";
import { createClient } from "@/lib/supabase/server";
import {
  conflictMessage,
  isKcpReservation,
  isPointReservation,
  isUuid,
  kcpPartialClaim,
  kcpPartialNeedsReview,
  readCancellationReason,
  readPartialRefundAmount,
  transitionPatch,
  type TransitionRow,
} from "./reservation-rules";

type ConfirmationSource = TransitionRow & {
  updated_at: string;
  reservation_no: string;
  product_name: string;
  customer_email: string;
  counselors: CounselorRelation;
};

type RefundRow = {
  price: number;
  confirmed_at: string | null;
  kcp_tno: string | null;
  kcp_refunded_amount: number;
  kcp_cancel_receipt: string | null;
};

export type ActionResult = { success: boolean; message: string };

function failure(message: string): ActionResult {
  return { success: false, message };
}

function refreshReservation(id: string) {
  revalidatePath("/admin");
  revalidatePath("/admin/reservations");
  revalidatePath(`/admin/reservations/${id}`);
}

async function refundPointReservation(
  id: string,
  adminId: string,
  row: ConfirmationSource,
  version: string,
  reason: string,
): Promise<ActionResult> {
  if (!isPointReservation(row.payment_method))
    return failure("포인트로 결제한 예약만 포인트를 돌려줄 수 있습니다.");
  // 응답을 못 받아 다시 보낸 취소 요청은 DB에 기존 반환 여부를 확인한다.
  if (row.status !== "cancelled" && row.updated_at !== version)
    return failure(conflictMessage);
  if (row.status !== "confirmed" && row.status !== "cancelled")
    return failure("확정된 포인트 결제 예약만 취소할 수 있습니다.");
  const invalidReason = "취소 사유를 1~500자로 입력해 주세요.";
  const cancelReason = readCancellationReason(reason);
  if (!cancelReason) return failure(invalidReason);

  const { createAdminClient } = await import("@/lib/supabase/admin");
  const { data, error } = await createAdminClient()
    .rpc("cancel_point_reservation", {
      p_reservation_id: id,
      p_admin_id: adminId,
      p_cancel_reason: cancelReason,
    })
    .single<{
      reservation_id: string;
      restored_amount: number;
      replayed: boolean;
    }>();
  if (error?.message === "POINT_ADMIN_REQUIRED")
    return failure("관리자 권한이 필요합니다.");
  if (error?.message === "POINT_INVALID_INPUT") return failure(invalidReason);
  if (error?.message === "POINT_RESERVATION_INVALID_STATE")
    return failure(conflictMessage);
  if (error?.message === "POINT_SPEND_NOT_FOUND")
    return failure("포인트 결제 내역을 찾지 못해 예약을 취소하지 않았습니다.");
  if (error || !data)
    return failure(
      "포인트 반환을 확인하지 못했습니다. 새로고침 후 예약 상태를 확인해 주세요.",
    );

  refreshReservation(data.reservation_id);
  const points = data.restored_amount.toLocaleString("ko-KR");
  return {
    success: true,
    message: data.replayed
      ? "이미 취소하고 포인트를 돌려준 예약입니다."
      : `예약을 취소하고 ${points}포인트를 돌려드렸습니다.`,
  };
}

async function refundCardReservation(
  db: Awaited<ReturnType<typeof createClient>>,
  id: string,
  row: ConfirmationSource,
  action: "refund_full" | "refund_partial",
  version: string,
  form: FormData,
): Promise<ActionResult> {
  if (!isKcpReservation(row.payment_method))
    return failure("KCP 카드 예약만 카드 환불할 수 있습니다.");
  if (row.payment_method !== `kcp_${process.env.KCP_ENV}`)
    return failure("예약의 KCP 결제 환경과 서버 설정이 다릅니다.");
  if (
    row.status !== "confirmed" &&
    !(action === "refund_full" && row.status === "cancelled")
  )
    return failure("확정된 카드 예약만 환불할 수 있습니다.");

  const { data: payment, error } = await db
    .from("reservations")
    .select("price,confirmed_at,kcp_tno,kcp_refunded_amount,kcp_cancel_receipt")
    .eq("id", id)
    .eq("updated_at", row.updated_at)
    .maybeSingle<RefundRow>();
  if (error) return failure("카드 결제 정보를 확인하지 못했습니다.");
  if (!payment) return failure(conflictMessage);
  const {
    price,
    confirmed_at,
    kcp_tno: tno,
    kcp_refunded_amount: refunded,
  } = payment;
  if (!confirmed_at || !tno || refunded < 0 || price <= 0)
    return failure("확정된 카드 결제의 거래번호와 금액을 확인해 주세요.");
  if (row.status === "cancelled")
    return refunded === price
      ? { success: true, message: "이미 전액 환불된 예약입니다." }
      : failure("확정된 카드 예약만 환불할 수 있습니다.");
  if (row.cancel_reason === kcpPartialClaim)
    return failure(kcpPartialNeedsReview);
  if (row.updated_at !== version) return failure(conflictMessage);

  if (action === "refund_full") {
    const reason = form.get("reason");
    const cancelReason =
      typeof reason === "string" && readCancellationReason(reason);
    if (!cancelReason) return failure("취소 사유를 1~500자로 입력해 주세요.");

    const response = await cancelKcpPayment({
      tno,
      reason: "전화상담 예약 전액 환불",
    });
    // 8133: KCP에서 이미 취소된 신용카드 거래다.
    if (!response.ok && response.code !== "8133")
      return failure(
        "KCP 전액 취소를 확인하지 못했습니다. 카드 거래 상태를 확인해 주세요.",
      );

    const { data, error: saveError } = await db
      .from("reservations")
      .update({
        status: "cancelled",
        cancelled_at: new Date().toISOString(),
        cancel_reason: cancelReason,
        kcp_refunded_amount: price,
        kcp_cancel_receipt: null,
      })
      .eq("id", id)
      .eq("payment_method", row.payment_method)
      .eq("kcp_tno", tno)
      .eq("price", price)
      // 외부 취소에 성공했다면, 그 사이 상담 완료를 처리했어도 환불은 반영한다.
      .in("status", ["confirmed", "completed"])
      .select("id");
    if (saveError || !data?.length)
      return failure(
        "KCP 취소는 확인됐지만 예약에 반영하지 못했습니다. 새로고침 후 상태를 확인해 주세요.",
      );
    refreshReservation(id);
    return { success: true, message: "전액 환불하고 예약을 취소했습니다." };
  }

  const amount = readPartialRefundAmount(form.get("refundAmount"));
  const remainingAmount = price - refunded;
  if (amount === null || amount >= remainingAmount)
    return failure(
      "부분 환불 금액은 1원 이상, 남은 결제 금액 미만이어야 합니다. 남은 금액 전체는 전액 환불을 이용해 주세요.",
    );

  // 확정 예약의 비어 있는 취소 사유 칸을 선점해 서버가 달라도 중복 호출을 막는다.
  const claim = await db
    .from("reservations")
    .update({ cancel_reason: kcpPartialClaim })
    .eq("id", id)
    .eq("status", "confirmed")
    .eq("updated_at", version)
    .eq("kcp_refunded_amount", refunded)
    .is("cancel_reason", null)
    .select("id");
  if (claim.error || !claim.data?.length) return failure(conflictMessage);

  try {
    const response = await cancelKcpPayment({
      tno,
      reason: "전화상담 예약 부분 환불",
      partial: { amount, remainingAmount },
    });
    // 응답 유실·영수증 누락·저장 실패 때는 재호출하지 않도록 선점을 남긴다.
    if (!response.ok) {
      if (
        !/^(?:[A-Z0-9]{4}|config|invalid_input)$/.test(response.code) ||
        response.code === "8133"
      )
        return failure(kcpPartialNeedsReview);
      const { error: releaseError } = await db
        .from("reservations")
        .update({ cancel_reason: null })
        .eq("id", id)
        .eq("status", "confirmed")
        .eq("cancel_reason", kcpPartialClaim);
      return failure(
        releaseError
          ? kcpPartialNeedsReview
          : "KCP 부분 취소가 거절되었습니다. 새로고침 후 거래 상태를 확인해 주세요.",
      );
    }

    const receipt = response.cancelSeq;
    if (
      typeof receipt !== "string" ||
      !receipt.trim() ||
      receipt === payment.kcp_cancel_receipt ||
      response.tno !== tno ||
      response.canceledAmount !== amount ||
      response.remainingAmount !== remainingAmount - amount
    )
      return failure(kcpPartialNeedsReview);

    const { data, error: saveError } = await db
      .from("reservations")
      .update({
        kcp_refunded_amount: refunded + amount,
        kcp_cancel_receipt: receipt,
        cancel_reason: null,
      })
      .eq("id", id)
      .eq("status", "confirmed")
      .eq("kcp_tno", tno)
      .eq("kcp_refunded_amount", refunded)
      .eq("cancel_reason", kcpPartialClaim)
      .select("id");
    if (saveError || !data?.length) return failure(kcpPartialNeedsReview);
  } catch {
    return failure(kcpPartialNeedsReview);
  }
  refreshReservation(id);
  return { success: true, message: "부분 환불을 반영했습니다." };
}

export async function changeReservation(
  _previous: ActionResult,
  form: FormData,
): Promise<ActionResult> {
  const admin = await requireAdmin();
  if (!admin) return { success: false, message: "관리자 권한이 필요합니다." };
  const id = form.get("id"),
    action = form.get("action"),
    version = form.get("version"),
    reason = form.get("reason");
  if (
    typeof id !== "string" ||
    !isUuid(id) ||
    typeof action !== "string" ||
    ![
      "confirm",
      "complete",
      "cancel",
      "refund_full",
      "refund_partial",
      "refund_points",
    ].includes(action) ||
    typeof version !== "string" ||
    version.length > 50 ||
    !Number.isFinite(Date.parse(version)) ||
    (reason !== null && typeof reason !== "string")
  )
    return { success: false, message: "요청 내용을 다시 확인해 주세요." };
  let result: ActionResult;
  let confirmation: {
    id: string;
    reservationNo: string;
    counselors: CounselorRelation;
    productName: string;
    startsAt: string;
    confirmedAt: string;
    email: string;
  } | null = null;
  try {
    const db = await createClient();
    const { data: row, error } = await db
      .from("reservations")
      .select(
        "status,payment_method,starts_at,ends_at,updated_at,cancel_reason,reservation_no,product_name,customer_email,counselors(name)",
      )
      .eq("id", id)
      .returns<ConfirmationSource[]>()
      .maybeSingle();
    if (error)
      return {
        success: false,
        message: "예약을 확인하지 못했습니다. 다시 시도해 주세요.",
      };
    if (!row) return { success: false, message: "예약을 찾을 수 없습니다." };
    if (action === "refund_points")
      return await refundPointReservation(
        id,
        admin.userId,
        row,
        version,
        typeof reason === "string" ? reason : "",
      );
    if (action === "refund_full" || action === "refund_partial")
      return await refundCardReservation(db, id, row, action, version, form);
    if (row.updated_at !== version)
      return { success: false, message: conflictMessage };
    const change = transitionPatch(
      row,
      action,
      typeof reason === "string" ? reason : "",
      new Date(),
    );
    if (!change.patch) return { success: false, message: change.error };
    const { data, error: updateError } = await db
      .from("reservations")
      .update(change.patch)
      .eq("id", id)
      .eq("status", row.status)
      .eq("updated_at", row.updated_at)
      .select("id");
    if (updateError)
      return {
        success: false,
        message: "예약 상태를 변경하지 못했습니다. 다시 확인해 주세요.",
      };
    if (!data?.length) return { success: false, message: conflictMessage };
    result = { success: true, message: "예약 상태를 변경했습니다." };
    if (
      action === "confirm" &&
      "confirmed_at" in change.patch &&
      typeof change.patch.confirmed_at === "string"
    )
      confirmation = {
        id,
        reservationNo: row.reservation_no,
        counselors: row.counselors,
        productName: row.product_name,
        startsAt: row.starts_at,
        confirmedAt: change.patch.confirmed_at,
        email: row.customer_email,
      };
  } catch {
    return {
      success: false,
      message:
        "처리 중 연결 오류가 발생했습니다. 새로고침하여 예약 상태를 확인해 주세요.",
    };
  }
  if (confirmation) {
    let outcome: "sent" | "failed" | "skipped" = "failed";
    try {
      outcome = await notifyReservationConfirmed(confirmation);
    } catch {
      outcome = "failed";
    }
    if (outcome === "sent")
      result = {
        success: true,
        message: "예약 상태를 변경했습니다. 확정 메일을 보냈습니다.",
      };
    else if (outcome === "failed")
      result = {
        success: true,
        message: "예약 상태를 변경했습니다. 확정 메일은 보내지 못했습니다.",
      };
  }
  refreshReservation(id);
  return result;
}
