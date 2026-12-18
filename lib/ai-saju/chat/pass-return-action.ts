"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type KcpMethod = "kcp_test" | "kcp_live";
type ChatPassReturnResult =
  | { status: "issued"; remaining: number; paymentMethod: KcpMethod }
  | { status: "unavailable" | "retry" };

function isUuid(value: unknown): value is string {
  return typeof value === "string" && uuidPattern.test(value);
}

function counted(value: unknown): value is number {
  return Number.isSafeInteger(value);
}

function remainingQuestions(pass: {
  questions_total: unknown;
  questions_used: unknown;
  payment_status: unknown;
}) {
  const total = pass.questions_total;
  const used = pass.questions_used;
  if (
    pass.payment_status !== "paid" ||
    !counted(total) ||
    !counted(used) ||
    used < 0 ||
    total < used
  ) {
    return null;
  }
  return total - used;
}

// 복귀 주소의 result는 화면 분기다. 발급된 상담권은 로그인한 본인 주문에서만 읽는다.
export async function readSajuChatPassReturn(
  orderId: unknown,
): Promise<ChatPassReturnResult> {
  if (!isUuid(orderId)) return { status: "unavailable" };
  const id = orderId.toLowerCase();

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError?.name === "AuthRetryableFetchError") {
      return { status: "retry" };
    }
    if (authError || !user?.id || user.is_anonymous) {
      return { status: "unavailable" };
    }

    const db = createAdminClient();
    const { data: order, error: orderError } = await db
      .from("saju_chat_orders")
      .select("payment_method, payment_status")
      .eq("id", id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (orderError) return { status: "retry" };
    if (
      !order ||
      order.payment_status !== "paid" ||
      (order.payment_method !== "kcp_test" &&
        order.payment_method !== "kcp_live")
    ) {
      return { status: "unavailable" };
    }

    const { data: pass, error: passError } = await db
      .from("saju_chat_passes")
      .select("questions_total, questions_used, payment_status")
      .eq("order_id", id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (passError) return { status: "retry" };
    const remaining = pass ? remainingQuestions(pass) : null;
    if (remaining === null) return { status: "retry" };
    return {
      status: "issued",
      remaining,
      paymentMethod: order.payment_method,
    };
  } catch {
    return { status: "retry" };
  }
}
