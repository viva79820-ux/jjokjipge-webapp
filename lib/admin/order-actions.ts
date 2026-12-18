"use server";

import { revalidatePath } from "next/cache";
import { cancelKcpPayment } from "@/lib/payments/kcp";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { requireAdmin } from "./auth";
import {
  isKcpOrder,
  isOrderUuid,
  isRefundableOrderStatus,
  orderConflictMessage,
  orderTransitionPatch,
  type OrderTransitionRow,
} from "./order-rules";

export type OrderActionResult = { success: boolean; message: string };

type OrderActionRow = OrderTransitionRow & {
  updated_at: string;
  kcp_order_no: string | null;
  kcp_tno: string | null;
  kcp_refunded_amount: number;
  total: number;
};

function refreshOrder(id: string) {
  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${id}`);
  revalidatePath("/shop/order/lookup");
}

async function refundCardOrder(
  id: string,
  row: OrderActionRow,
  version: string,
): Promise<OrderActionResult> {
  const {
    status,
    payment_method: method,
    kcp_order_no: orderNo,
    kcp_tno: tno,
    kcp_refunded_amount: refunded,
    total,
  } = row;
  if (!isKcpOrder(method))
    return { success: false, message: "KCP 카드 주문만 환불할 수 있습니다." };
  if (status === "cancelled" && tno && refunded === total) {
    refreshOrder(id);
    return { success: true, message: "이미 전액 환불된 주문입니다." };
  }
  if (!isRefundableOrderStatus(status))
    return {
      success: false,
      message: "결제 완료 또는 배송 중인 카드 주문만 환불할 수 있습니다.",
    };
  if (row.updated_at !== version)
    return { success: false, message: orderConflictMessage };
  if (method !== `kcp_${process.env.KCP_ENV}`)
    return {
      success: false,
      message: "주문의 KCP 결제 환경과 서버 설정이 다릅니다.",
    };
  if (
    !orderNo ||
    !tno ||
    !Number.isSafeInteger(total) ||
    !Number.isSafeInteger(refunded) ||
    refunded < 0 ||
    total <= refunded
  )
    return {
      success: false,
      message: "카드 거래번호와 환불 가능 금액을 확인해 주세요.",
    };

  const adminDb = createAdminClient();
  const response = await cancelKcpPayment({
    tno,
    reason: "천사샵 주문 전액 환불",
  });
  // 8133이면 KCP에서 이미 취소됐으므로 DB에 환불만 반영한다.
  if (!response.ok && response.code !== "8133")
    return {
      success: false,
      message:
        "KCP 전액 취소를 확인하지 못했습니다. 카드 거래 상태를 확인해 주세요.",
    };

  let recorded: boolean | null = null;
  try {
    const { data, error } = await adminDb.rpc("record_shop_kcp_refund", {
      p_order_no: orderNo,
      p_payment_method: method,
      p_tno: tno,
      p_expected_refunded_amount: refunded,
      p_refund_amount: total - refunded,
      p_cancel_receipt: null,
    });
    if (!error) recorded = data;
  } catch {
    // 연결 오류에도 거래 식별자만 남긴다.
  }
  if (recorded === true) {
    refreshOrder(id);
    return { success: true, message: "전액 환불하고 주문을 취소했습니다." };
  }
  if (recorded === false) {
    console.error("KCP 주문 환불 반영 충돌", { id, tno });
    return {
      success: false,
      message:
        "이미 처리됐거나 주문 상태가 바뀌었습니다. 새로고침 후 확인해 주세요.",
    };
  }
  console.error("KCP 주문 환불 반영 실패", { id, tno });
  return {
    success: false,
    message:
      "KCP 취소는 확인됐지만 주문에 반영하지 못했습니다. 주문 상태를 확인해 주세요.",
  };
}

export async function changeOrder(
  _previous: OrderActionResult,
  form: FormData,
): Promise<OrderActionResult> {
  if (!(await requireAdmin()))
    return { success: false, message: "관리자 권한이 필요합니다." };
  if (!(form instanceof FormData))
    return { success: false, message: "요청 내용을 다시 확인해 주세요." };
  const id = form.get("id");
  const action = form.get("action");
  const version = form.get("version");
  const trackingNumber = form.get("trackingNumber");
  if (
    typeof id !== "string" ||
    !isOrderUuid(id) ||
    typeof action !== "string" ||
    !["confirm", "ship", "complete", "cancel", "refund_full"].includes(
      action,
    ) ||
    typeof version !== "string" ||
    version.length > 50 ||
    !Number.isFinite(Date.parse(version)) ||
    (trackingNumber !== null && typeof trackingNumber !== "string")
  )
    return { success: false, message: "요청 내용을 다시 확인해 주세요." };

  try {
    const db = await createClient();
    const { data: row, error } = await db
      .from("orders")
      .select(
        "status,payment_method,tracking_number,updated_at,requires_shipping,total,kcp_order_no,kcp_tno,kcp_refunded_amount",
      )
      .eq("id", id)
      .returns<OrderActionRow[]>()
      .maybeSingle();
    if (error)
      return {
        success: false,
        message: "주문을 확인하지 못했습니다. 다시 시도해 주세요.",
      };
    if (!row) return { success: false, message: "주문을 찾을 수 없습니다." };
    if (action === "refund_full")
      return await refundCardOrder(id, row, version);
    if (row.updated_at !== version)
      return { success: false, message: orderConflictMessage };
    const change = orderTransitionPatch(
      row,
      action,
      typeof trackingNumber === "string" ? trackingNumber : "",
    );
    if (!change.patch) return { success: false, message: change.error };
    const { data, error: updateError } = await db
      .from("orders")
      .update(change.patch)
      .eq("id", id)
      .eq("status", row.status)
      .eq("updated_at", row.updated_at)
      .select("id");
    if (updateError)
      return {
        success: false,
        message: "주문 상태를 변경하지 못했습니다. 다시 확인해 주세요.",
      };
    if (!data?.length) return { success: false, message: orderConflictMessage };
  } catch {
    return {
      success: false,
      message:
        "처리 중 연결 오류가 발생했습니다. 새로고침하여 주문 상태를 확인해 주세요.",
    };
  }

  refreshOrder(id);
  return { success: true, message: "주문 상태를 변경했습니다." };
}
