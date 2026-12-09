"use server";

import { revalidatePath } from "next/cache";
import { generateSajuReport } from "@/lib/ai-saju/report";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { requireAdmin } from "./auth";
import {
  isSajuOrderId,
  sajuOrderConflictMessage,
  sajuOrderTransition,
  sajuReportRetryMessage,
  type SajuTransitionRow,
} from "./saju-order-rules";

export type SajuOrderActionResult = { success: boolean; message: string };

const successMessages = {
  confirm: "입금을 확인했습니다. 결과지 만들기를 시작합니다.",
  cancel: "주문을 취소했습니다.",
  refund:
    "환불 완료로 표시했습니다. 실제 환불은 이 화면에서 처리하지 않습니다.",
};

type SajuDepositConfirmation = {
  order_id: string;
  payment_status: string;
  newly_paid: boolean;
};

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
    const { data: row, error } = await db
      .from("saju_orders")
      .select("payment_status,payment_method,updated_at")
      .eq("id", id)
      .returns<(SajuTransitionRow & { updated_at: string })[]>()
      .maybeSingle();
    if (error)
      return {
        success: false,
        message: "주문을 확인하지 못했습니다. 다시 시도해 주세요.",
      };
    if (!row) return { success: false, message: "주문을 찾을 수 없습니다." };
    if (
      row.updated_at !== version &&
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
    } else {
      const change = sajuOrderTransition(row, action);
      if (!change.ok) return { success: false, message: change.error };
      const { data, error: updateError } = await db
        .from("saju_orders")
        .update(change.patch)
        .eq("id", id)
        .eq("payment_status", change.expectStatus)
        .eq("updated_at", row.updated_at)
        .select("id");
      if (updateError)
        return {
          success: false,
          message: "주문 상태를 변경하지 못했습니다. 다시 확인해 주세요.",
        };
      if (!data?.length)
        return { success: false, message: sajuOrderConflictMessage };
    }
  } catch {
    return {
      success: false,
      message:
        "처리 중 연결 오류가 발생했습니다. 새로고침하여 주문 상태를 확인해 주세요.",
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
