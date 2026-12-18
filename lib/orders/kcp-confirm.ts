import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import type { ShopKcpPaymentMethod } from "./kcp-order";

export type ShopKcpConfirmResult =
  | { ok: true; replayed: boolean }
  | { ok: false; reason: "rejected" | "failed" };

/** KCP에서 승인 결과를 검증한 서버 코드만 호출한다. */
export async function confirmShopKcpPayment({
  orderNo,
  paymentMethod,
  tno,
  amount,
}: {
  orderNo: string;
  paymentMethod: ShopKcpPaymentMethod;
  tno: string;
  amount: number;
}): Promise<ShopKcpConfirmResult> {
  if (
    typeof orderNo !== "string" ||
    !/^s[0-9a-f]{32}$/.test(orderNo) ||
    (paymentMethod !== "kcp_test" && paymentMethod !== "kcp_live") ||
    typeof tno !== "string" ||
    !/^[A-Za-z0-9]{14}$/.test(tno) ||
    !Number.isSafeInteger(amount) ||
    amount <= 0
  ) {
    return { ok: false, reason: "rejected" };
  }

  try {
    const { data, error } = await createAdminClient().rpc(
      "confirm_shop_kcp_payment",
      {
        p_order_no: orderNo,
        p_payment_method: paymentMethod,
        p_tno: tno,
        p_amount: amount,
      },
    );
    if (!error) {
      if (data === "confirmed" || data === "replayed") {
        return { ok: true, replayed: data === "replayed" };
      }
      if (data === "rejected") return { ok: false, reason: "rejected" };
    }
  } catch {
    // 응답 유실 가능성이 있으므로 호출부가 취소 전에 저장 여부를 확인한다.
  }
  return { ok: false, reason: "failed" };
}
