/**
 * claimShopKcpApproval({ orderNo }) → boolean (이번 호출이 승인 선점)
 * confirmShopKcpPayment({ orderNo, tno, amount })
 * → { ok: true, orderId }
 * | { ok: false, reason: "not_found" | "amount_mismatch" | "already_paid_other" | "cancelled" | "failed" }
 * abandonShopKcpOrder({ orderNo }) → boolean (이번 호출이 카드 대기 취소)
 * orderNo는 KCP 상점 주문번호다. 포기 호출 전 주문 접근 권한은 호출부에서 확인한다.
 */
import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

export type ShopKcpConfirmResult =
  | { ok: true; orderId: string }
  | {
      ok: false;
      reason:
        | "not_found"
        | "amount_mismatch"
        | "already_paid_other"
        | "cancelled"
        | "failed";
    };

type OrderInput = { orderNo: string };
const orderNoPattern =
  /^s([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})$/;

function paymentMethod() {
  const env = process.env.KCP_ENV;
  return env === "test" || env === "live" ? (`kcp_${env}` as const) : null;
}

async function changePendingOrder(
  rpc: "claim_shop_kcp_approval" | "abandon_shop_kcp_order",
  orderNo: string,
) {
  const method = paymentMethod();
  if (!method || typeof orderNo !== "string" || !orderNoPattern.test(orderNo)) {
    return false;
  }
  try {
    const { data, error } = await createAdminClient().rpc(rpc, {
      p_order_no: orderNo,
      p_payment_method: method,
    });
    return !error && data === true;
  } catch {
    return false;
  }
}

export async function claimShopKcpApproval({ orderNo }: OrderInput) {
  return changePendingOrder("claim_shop_kcp_approval", orderNo);
}

export async function abandonShopKcpOrder({ orderNo }: OrderInput) {
  return changePendingOrder("abandon_shop_kcp_order", orderNo);
}

/** KCP에서 승인 결과를 검증한 서버 코드만 호출한다. */
export async function confirmShopKcpPayment({
  orderNo,
  tno,
  amount,
}: OrderInput & {
  tno: string;
  amount: number;
}): Promise<ShopKcpConfirmResult> {
  const match =
    typeof orderNo === "string" ? orderNoPattern.exec(orderNo) : null;
  if (!match) return { ok: false, reason: "not_found" };
  const method = paymentMethod();
  if (
    !method ||
    typeof tno !== "string" ||
    !tno.trim() ||
    Array.from(tno).length > 200
  ) {
    return { ok: false, reason: "failed" };
  }
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    return { ok: false, reason: "amount_mismatch" };
  }
  const orderId = match.slice(1).join("-");

  try {
    const db = createAdminClient();
    const { data, error } = await db
      .rpc("confirm_shop_kcp_payment", {
        p_order_no: orderNo,
        p_payment_method: method,
        p_tno: tno,
        p_amount: amount,
      })
      .then(
        (result) => result,
        () => ({ data: null, error: true }),
      );
    if (!error && (data === "confirmed" || data === "replayed")) {
      return { ok: true, orderId };
    }

    // 거절 사유를 구분하고 응답 유실 뒤 이미 저장된 거래를 확인한다.
    const { data: order, error: readError } = await db
      .from("orders")
      .select("total,status,kcp_tno")
      .eq("kcp_order_no", orderNo)
      .eq("payment_method", method)
      .maybeSingle();
    if (readError) return { ok: false, reason: "failed" };
    const stored = order?.total;
    const total =
      typeof stored === "string" && /^\d+(?:\.0+)?$/.test(stored)
        ? Number(stored)
        : stored;
    const paid =
      order?.status === "payment_confirmed" ||
      order?.status === "shipping" ||
      order?.status === "completed";
    if (paid && total === amount && order.kcp_tno === tno) {
      return { ok: true, orderId };
    }

    if (!error && data === "rejected") {
      if (!order) return { ok: false, reason: "not_found" };
      if (!Number.isSafeInteger(total)) return { ok: false, reason: "failed" };
      if (total !== amount) return { ok: false, reason: "amount_mismatch" };
      if (order.status === "cancelled")
        return { ok: false, reason: "cancelled" };
      if (paid && typeof order.kcp_tno === "string") {
        return { ok: false, reason: "already_paid_other" };
      }
    }
  } catch {
    return { ok: false, reason: "failed" };
  }
  return { ok: false, reason: "failed" };
}
