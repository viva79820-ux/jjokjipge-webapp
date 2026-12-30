import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

type PendingCheck = boolean | "unavailable";

export type WithdrawCharges = {
  pendingRefund: PendingCheck;
  pendingOrder: PendingCheck;
};

async function exists(
  query: PromiseLike<{ data: unknown; error: { code: string } | null }>,
): Promise<PendingCheck> {
  try {
    const { data, error } = await query;
    if (error) {
      return error.code === "PGRST205" || error.code === "42P01"
        ? false
        : "unavailable";
    }
    return Array.isArray(data) ? data.length > 0 : "unavailable";
  } catch {
    return "unavailable";
  }
}

export async function getWithdrawCharges(
  memberId: string,
): Promise<WithdrawCharges> {
  try {
    const supabase = createAdminClient();
    const [pendingRefund, pendingOrder] = await Promise.all([
      exists(
        supabase
          .from("point_charge_refunds")
          .select("id,point_charge_orders!inner()")
          .eq("point_charge_orders.user_id", memberId)
          .eq("status", "pending")
          .limit(1),
      ),
      exists(
        supabase
          .from("point_charge_orders")
          .select("id")
          .eq("user_id", memberId)
          .eq("payment_status", "pending")
          .limit(1),
      ),
    ]);
    return { pendingRefund, pendingOrder };
  } catch {
    return { pendingRefund: "unavailable", pendingOrder: "unavailable" };
  }
}
