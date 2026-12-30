"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { requireAdmin } from "./auth";
import {
  isPointChargeConfirmClosed,
  pointChargeConfirmClosedMessage,
  pointChargesPath,
} from "./point-charges";
import { isUuid } from "./reservation-rules";

type ActionResult = { success: boolean; message: string };
type ChargeState = {
  payment_status: "pending" | "paid" | "cancelled";
  user_id: string | null;
  deposit_due_at: string;
  updated_at: string;
};
const adminRequired = "관리자 권한이 필요합니다.";
const invalidState =
  "처리할 수 없는 주문입니다. 목록을 새로고침해 상태를 확인해 주세요.";
const staleOrder =
  "주문이 바뀌었습니다. 목록을 새로고침한 뒤 다시 확인해 주세요.";

function completed(confirmed: boolean, replayed: boolean): ActionResult {
  revalidatePath(pointChargesPath);
  return {
    success: true,
    message: confirmed
      ? replayed
        ? "이미 입금을 확인하고 포인트를 준 주문입니다."
        : "입금을 확인하고 포인트를 지급했습니다."
      : replayed
        ? "이미 취소한 주문입니다."
        : "충전 주문을 취소했습니다.",
  };
}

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
  const input = form instanceof FormData ? form : null;
  const value = input?.get("orderId");
  if (!input || typeof value !== "string" || !isUuid(value)) {
    return { success: false, message: "충전 주문을 다시 확인해 주세요." };
  }
  const confirmed = rpc === "confirm_point_charge_deposit";
  if (confirmed && input.get("depositChecked") !== "on") {
    return {
      success: false,
      message: "통장에서 입금자명과 금액을 확인해 주세요.",
    };
  }
  const version = input.get("updatedAt");
  if (
    typeof version !== "string" ||
    version.length > 40 ||
    !Number.isFinite(Date.parse(version))
  ) {
    return { success: false, message: staleOrder };
  }

  const orderId = value.toLowerCase();
  const db = await createClient();
  const readOrder = () =>
    db
      .from("point_charge_orders")
      .select("payment_status,user_id,deposit_due_at,updated_at")
      .eq("id", orderId)
      .eq("payment_method", "bank_transfer")
      .maybeSingle<ChargeState>();
  const target = confirmed ? "paid" : "cancelled";
  const current = await readOrder();
  if (current.error) {
    return {
      success: false,
      message:
        "충전 주문 상태를 확인하지 못했습니다. 목록을 새로고침해 주세요.",
    };
  }
  if (!current.data) return { success: false, message: invalidState };
  if (current.data.payment_status === target) return completed(confirmed, true);
  if (current.data.updated_at !== version)
    return { success: false, message: staleOrder };
  if (
    current.data.payment_status !== "pending" ||
    (confirmed && current.data.user_id === null)
  ) {
    return { success: false, message: invalidState };
  }
  if (confirmed && isPointChargeConfirmClosed(current.data, Date.now())) {
    return { success: false, message: pointChargeConfirmClosedMessage };
  }

  // The RPC rechecks the state under lock and grants the saved amounts at most once.
  const { data, error } = await createAdminClient()
    .rpc(rpc, { p_order_id: orderId, p_admin_id: adminId })
    .maybeSingle<{ order_id: string; replayed: boolean }>();

  if (error?.message === "POINT_ADMIN_REQUIRED") {
    return { success: false, message: adminRequired };
  }
  if (error?.message === "POINT_CHARGE_INVALID_STATE") {
    const latest = await readOrder();
    if (!latest.error && latest.data?.payment_status === target) {
      return completed(confirmed, true);
    }
    if (!latest.error && latest.data && latest.data.updated_at !== version) {
      return { success: false, message: staleOrder };
    }
    if (
      confirmed &&
      latest.data &&
      isPointChargeConfirmClosed(latest.data, Date.now())
    ) {
      return { success: false, message: pointChargeConfirmClosedMessage };
    }
    return { success: false, message: invalidState };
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

  return completed(confirmed, data.replayed);
}
