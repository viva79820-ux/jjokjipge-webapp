"use server";

import "server-only";

import { revalidatePath } from "next/cache";
import { isAiSajuChatEnabled } from "@/lib/ai-saju/feature";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const unavailable = "발급을 확인할 수 있는 주문이 없어요.";
const retryLater =
  "상담권 발급을 확인하지 못했어요. 잠시 뒤 다시 시도해 주세요.";

export async function retrySajuChatPassIssue(
  orderId: unknown,
): Promise<string | null> {
  if (!isAiSajuChatEnabled()) return "지금은 상담권 발급을 확인할 수 없어요.";
  if (
    typeof orderId !== "string" ||
    orderId.length !== 36 ||
    !uuidPattern.test(orderId)
  ) {
    return unavailable;
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError && authError.name !== "AuthSessionMissingError") {
      return retryLater;
    }
    if (authError || !user?.id || user.is_anonymous) {
      return "로그인한 뒤 발급을 다시 확인해 주세요.";
    }

    const db = createAdminClient();
    const { data: order, error: orderError } = await db
      .from("saju_chat_orders")
      .select("id")
      .eq("id", orderId)
      .eq("user_id", user.id)
      .eq("payment_status", "paid")
      .maybeSingle<{ id: string }>();
    if (orderError) return retryLater;
    if (!order) return unavailable;

    // RPC가 주문을 잠그고 결제 상태를 다시 확인하며, 기존 상담권은 그대로 반환한다.
    const { data: pass, error: issueError } = await db
      .rpc("issue_saju_chat_pass", { p_order_id: order.id })
      .select("id")
      .single();
    if (issueError || !pass?.id) return retryLater;

    revalidatePath("/ai-saju/chat/history/passes");
    return null;
  } catch {
    return retryLater;
  }
}
