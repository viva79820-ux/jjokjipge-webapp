"use server";

import { revalidatePath } from "next/cache";
import { generateSajuReport } from "@/lib/ai-saju/report";
import { cancelKcpPayment } from "@/lib/payments/kcp";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { requireAdmin } from "./auth";
import {
  isSajuKcpPaymentMethod,
  isSajuOrderId,
  sajuKcpApprovalStartedMessage,
  sajuOrderConflictMessage,
  sajuOrderTransition,
  sajuPointRefundReplayedMessage,
  sajuPointRefundRetryMessage,
  sajuReportRetryMessage,
  type SajuTransitionRow,
} from "./saju-order-rules";

export type SajuOrderActionResult = { success: boolean; message: string };

const successMessages = {
  confirm: "입금을 확인했습니다. 결과지 만들기를 시작합니다.",
  cancel: "주문을 취소했습니다.",
  refund:
    "환불 완료로 표시했습니다. 실제 환불은 이 화면에서 처리하지 않습니다.",
  refund_full: "카드 결제를 전액 취소하고 주문을 환불 처리했습니다.",
  refund_points: "환불하고 포인트를 돌려줬습니다.",
};

type SajuOrderActionRow = SajuTransitionRow & {
  updated_at: string;
  kcp_tno: string | null;
  kcp_approval_started_at: string | null;
};

type SajuDepositConfirmation = {
  order_id: string;
  payment_status: string;
  newly_paid: boolean;
};

type SajuPointRefund = {
  order_id: string;
  restored_amount: number;
  replayed: boolean;
};

function pointRefundErrorMessage(error?: string) {
  switch (error) {
    case "POINT_ADMIN_REQUIRED":
      return "관리자 권한이 필요합니다.";
    case "POINT_SAJU_ORDER_INVALID_STATE":
      return sajuOrderConflictMessage;
    case "POINT_SPEND_NOT_FOUND":
      return "사용한 포인트 내역을 찾지 못했습니다. 포인트 내역을 확인해 주세요.";
    default:
      return sajuPointRefundRetryMessage;
  }
}

function isSajuOrderAction(
  value: string,
): value is keyof typeof successMessages {
  return Object.hasOwn(successMessages, value);
}

export async function changeSajuOrder(
  _previous: SajuOrderActionResult,
  form: FormData,
): Promise<SajuOrderActionResult> {
  const admin = await requireAdmin();
  if (!admin) return { success: false, message: "관리자 권한이 필요합니다." };
  if (!(form instanceof FormData))
    return { success: false, message: "요청 내용을 다시 확인해 주세요." };
  const id = form.get("id");
  const action = form.get("action");
  const version = form.get("version");
  if (
    typeof id !== "string" ||
    !isSajuOrderId(id) ||
    typeof action !== "string" ||
    !isSajuOrderAction(action) ||
    typeof version !== "string" ||
    version.length > 50 ||
    !Number.isFinite(Date.parse(version))
  )
    return { success: false, message: "요청 내용을 다시 확인해 주세요." };

  let message = successMessages[action];
  try {
    const db = await createClient();
    const readOrder = () =>
      db
        .from("saju_orders")
        .select(
          "payment_status,payment_method,updated_at,kcp_tno,kcp_approval_started_at",
        )
        .eq("id", id)
        .maybeSingle<SajuOrderActionRow>();
    const { data: row, error } = await readOrder();
    if (error)
      return {
        success: false,
        message: "주문을 확인하지 못했습니다. 다시 시도해 주세요.",
      };
    if (!row) return { success: false, message: "주문을 찾을 수 없습니다." };
    if (action === "refund" && row.payment_method === "points")
      return {
        success: false,
        message: "포인트 주문은 ‘환불하고 포인트 돌려주기’로 처리해 주세요.",
      };
    const alreadyRefundedPoints =
      action === "refund_points" &&
      row.payment_method === "points" &&
      row.payment_status === "refunded";
    const cancelPendingCard =
      action === "cancel" &&
      row.payment_status === "pending" &&
      isSajuKcpPaymentMethod(row.payment_method);
    if (cancelPendingCard && row.kcp_approval_started_at !== null)
      return { success: false, message: sajuKcpApprovalStartedMessage };
    if (
      row.updated_at !== version &&
      !alreadyRefundedPoints &&
      !(action === "confirm" && row.payment_status === "paid")
    )
      return { success: false, message: sajuOrderConflictMessage };

    if (action === "confirm") {
      if (row.payment_method !== "bank_transfer")
        return {
          success: false,
          message: "무통장입금 주문만 입금을 확인할 수 있습니다.",
        };
      const { after } = await import("next/server");
      const { data, error: confirmError } = await createAdminClient()
        .rpc("confirm_saju_order_deposit", {
          p_order_id: id,
          p_admin_id: admin.userId,
        })
        .returns<SajuDepositConfirmation[]>()
        .single();
      if (confirmError || data?.payment_status !== "paid")
        return {
          success: false,
          message:
            "입금을 확인하지 못했습니다. 주문 상태를 다시 확인해 주세요.",
        };

      if (data.newly_paid === true) {
        after(async () => {
          try {
            const result = await generateSajuReport(data.order_id);
            if (!result.ok) console.error("saju-deposit-report", result.error);
          } catch {
            console.error("saju-deposit-report", "generate_failed");
          }
        });
      } else {
        message = "이미 입금이 확인된 주문입니다.";
      }
    } else if (action === "refund_points") {
      if (alreadyRefundedPoints) {
        message = sajuPointRefundReplayedMessage;
      } else {
        if (row.payment_method !== "points" || row.payment_status !== "paid")
          return {
            success: false,
            message: "결제 완료된 포인트 주문만 환불할 수 있습니다.",
          };
        const { data, error: refundError } = await createAdminClient()
          .rpc("refund_point_saju_order", {
            p_order_id: id,
            p_admin_id: admin.userId,
          })
          .returns<SajuPointRefund[]>()
          .single();
        if (refundError || !data)
          return {
            success: false,
            message: pointRefundErrorMessage(refundError?.message),
          };
        if (data.replayed) message = sajuPointRefundReplayedMessage;
      }
    } else if (action === "refund_full") {
      const {
        payment_method: method,
        payment_status: status,
        kcp_tno: tno,
      } = row;
      if (!isSajuKcpPaymentMethod(method) || status !== "paid" || !tno)
        return {
          success: false,
          message:
            "거래번호가 있는 결제 완료 카드 주문만 전액 취소할 수 있습니다.",
        };
      if (method !== `kcp_${process.env.KCP_ENV}`)
        return {
          success: false,
          message: "주문의 KCP 결제 환경과 서버 설정이 다릅니다.",
        };

      const cancellation = await cancelKcpPayment({
        tno,
        reason: "AI 사주 결과지 전액 환불",
      }).catch(() => null);
      // 8133: 이미 취소된 신용카드 거래이므로 주문 상태만 반영한다.
      if (!cancellation || (!cancellation.ok && cancellation.code !== "8133"))
        return {
          success: false,
          message:
            "KCP 전액 취소를 확인하지 못했습니다. 카드 거래 상태를 확인해 주세요.",
        };

      let saved = false;
      try {
        const { data, error: saveError } = await db
          .from("saju_orders")
          .update({ payment_status: "refunded" })
          .eq("id", id)
          .eq("payment_status", "paid")
          .eq("updated_at", row.updated_at)
          .eq("payment_method", method)
          .eq("kcp_tno", tno)
          .select("id");
        saved = !saveError && Boolean(data?.length);
      } catch {
        // KCP 취소 뒤의 연결 오류도 같은 버튼에서 다시 반영한다.
      }
      if (!saved) {
        console.error("saju-order-kcp-refund-save-failed", { id, tno });
        return {
          success: false,
          message:
            "카드 결제는 취소됐지만 주문 상태를 저장하지 못했습니다. 새로고침 후 같은 버튼을 다시 눌러 주세요.",
        };
      }
    } else {
      const change = sajuOrderTransition(row, action);
      if (!change.ok) return { success: false, message: change.error };
      const update = db
        .from("saju_orders")
        .update(change.patch)
        .eq("id", id)
        .eq("payment_status", change.expectStatus)
        .eq("updated_at", row.updated_at);
      if (cancelPendingCard) update.is("kcp_approval_started_at", null);
      const { data, error: updateError } = await update.select("id");
      if (updateError)
        return {
          success: false,
          message: "주문 상태를 변경하지 못했습니다. 다시 확인해 주세요.",
        };
      if (!data?.length) {
        if (cancelPendingCard) {
          const { data: latest } = await readOrder();
          if (
            latest?.payment_status === "pending" &&
            latest.kcp_approval_started_at !== null
          )
            return { success: false, message: sajuKcpApprovalStartedMessage };
        }
        return { success: false, message: sajuOrderConflictMessage };
      }
    }
  } catch {
    return {
      success: false,
      message:
        action === "refund_points"
          ? sajuPointRefundRetryMessage
          : "처리 중 연결 오류가 발생했습니다. 새로고침하여 주문 상태를 확인해 주세요.",
    };
  }

  revalidatePath("/admin/saju-orders");
  revalidatePath(`/admin/saju-orders/${id}`);
  return { success: true, message };
}

export async function retrySajuReport(
  orderId: string,
): Promise<SajuOrderActionResult> {
  if (!(await requireAdmin()))
    return { success: false, message: "관리자 권한이 필요합니다." };
  if (!isSajuOrderId(orderId))
    return {
      success: false,
      message: sajuReportRetryMessage({ ok: false, error: "not_found" }),
    };
  try {
    const result = await generateSajuReport(orderId);
    revalidatePath("/admin/saju-orders");
    revalidatePath(`/admin/saju-orders/${orderId}`);
    if (!result.ok && result.error === "purged") {
      return {
        success: false,
        message: "개인정보 보관 기간이 끝나 결과지를 다시 만들 수 없어요.",
      };
    }
    return {
      success:
        result.ok &&
        (result.status === "ready" || result.status === "already_ready"),
      message: sajuReportRetryMessage(result),
    };
  } catch {
    return {
      success: false,
      message: sajuReportRetryMessage({ ok: false, error: "db_error" }),
    };
  }
}
