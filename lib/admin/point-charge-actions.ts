"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "./auth";
import { pointChargesPath } from "./point-charges";
import { isUuid } from "./reservation-rules";

type ActionResult = { success: boolean; message: string };
const adminRequired = "관리자 권한이 필요합니다.";

export async function confirmPointChargeDeposit(
  form: FormData,
): Promise<ActionResult> {
  const admin = await requireAdmin();
  if (!admin) return { success: false, message: adminRequired };
  return processCharge(form, admin.userId, "confirm_point_charge_deposit");
}

export async function cancelPointChargeOrder(
  form: FormData,
): Promise<ActionResult> {
  const admin = await requireAdmin();
  if (!admin) return { success: false, message: adminRequired };
  return processCharge(form, admin.userId, "cancel_point_charge_order");
}

async function processCharge(
  form: FormData,
  adminId: string,
  rpc: "confirm_point_charge_deposit" | "cancel_point_charge_order",
): Promise<ActionResult> {
  const value = form instanceof FormData ? form.get("orderId") : null;
  if (typeof value !== "string" || !isUuid(value)) {
    return { success: false, message: "충전 주문을 다시 확인해 주세요." };
  }
  const orderId = value.toLowerCase();
  const { data, error } = await createAdminClient()
    .rpc(rpc, { p_order_id: orderId, p_admin_id: adminId })
    .maybeSingle<{ order_id: string; replayed: boolean }>();

  if (error?.message === "POINT_ADMIN_REQUIRED") {
    return { success: false, message: adminRequired };
  }
  if (error?.message === "POINT_CHARGE_INVALID_STATE") {
    return {
      success: false,
      message:
        "처리할 수 없는 주문입니다. 목록을 새로고침해 상태를 확인해 주세요.",
    };
  }
  if (
    error ||
    data?.order_id !== orderId ||
    typeof data.replayed !== "boolean"
  ) {
    return {
      success: false,
      message:
        "처리 결과를 확인하지 못했습니다. 같은 작업으로 다시 시도해 주세요.",
    };
  }

  // The RPC locks the order and applies the saved amounts at most once.
  revalidatePath(pointChargesPath);
  const confirmed = rpc === "confirm_point_charge_deposit";
  return {
    success: true,
    message: data.replayed
      ? confirmed
        ? "이미 포인트가 지급된 주문입니다."
        : "이미 취소된 주문입니다."
      : confirmed
        ? "입금을 확인하고 포인트를 지급했습니다."
        : "충전 주문을 취소했습니다.",
  };
}
