import "server-only";

import { isAiSajuChatEnabled } from "@/lib/ai-saju/feature";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isSajuChatCharacterKey } from "./character-key";

const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

type BankPassOrderDetails = {
  amount: number;
  depositor_name: string;
  deposit_due_at: string;
  character_key: string;
  payment_status: "pending" | "paid" | "cancelled" | "refunded";
};

export async function readSajuChatBankPassOrder(orderId: string) {
  if (
    !isAiSajuChatEnabled() ||
    orderId.length !== 36 ||
    !idPattern.test(orderId)
  ) {
    return null;
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user?.id || user.is_anonymous) return null;

  // 주문 테이블은 서버만 읽을 수 있으므로 검증한 회원 ID로 범위를 제한한다.
  const { data: order, error } = await createAdminClient()
    .from("saju_chat_orders")
    .select("amount,depositor_name,deposit_due_at,character_key,payment_status")
    .eq("id", orderId)
    .eq("user_id", user.id)
    .eq("payment_method", "bank_transfer")
    .maybeSingle<BankPassOrderDetails>();
  if (error) throw new Error("상담권 주문을 조회하지 못했어요.");
  if (
    !order ||
    order.payment_status === "refunded" ||
    !isSajuChatCharacterKey(order.character_key)
  ) {
    return null;
  }
  return {
    ...order,
    depositExpired: Date.now() >= Date.parse(order.deposit_due_at),
  };
}
