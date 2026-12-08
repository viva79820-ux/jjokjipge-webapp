"use server";

import "server-only";

import { randomUUID } from "node:crypto";

import { isAiSajuChatEnabled } from "@/lib/ai-saju/feature";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const amount = 9_900;
const currency = "KRW";
const orderColumns = "id,payment_id,amount,currency";
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type ChatPassOrderRow = {
  id: string;
  payment_id: string;
  amount: number;
  currency: string;
};

type ChatPassOrderResult =
  | {
      ok: true;
      orderId: string;
      paymentId: string;
      amount: number;
      currency: "KRW";
    }
  | {
      ok: false;
      error: "disabled" | "invalid_request" | "login_required" | "order_failed";
    };

export async function createSajuChatPassOrder(
  requestKey: unknown,
): Promise<ChatPassOrderResult> {
  if (!isAiSajuChatEnabled()) return { ok: false, error: "disabled" };
  if (
    typeof requestKey !== "string" ||
    requestKey.length !== 36 ||
    !uuidPattern.test(requestKey)
  ) {
    return { ok: false, error: "invalid_request" };
  }
  const key = requestKey.toLowerCase();

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user?.id || user.is_anonymous) {
      return { ok: false, error: "login_required" };
    }

    const orders = createAdminClient().from("saju_chat_orders");
    const orderId = randomUUID();
    const { data: inserted, error: insertError } = await orders
      .upsert(
        {
          id: orderId,
          user_id: user.id,
          request_key: key,
          payment_id: `saju-chat-${orderId}`,
          amount,
          currency,
          payment_status: "pending",
        },
        { onConflict: "request_key", ignoreDuplicates: true },
      )
      .select(orderColumns)
      .maybeSingle<ChatPassOrderRow>();
    if (insertError) return { ok: false, error: "order_failed" };

    let order = inserted;
    if (!order) {
      // 중복 키는 변경하지 않는다. 본인의 대기 주문만 다시 반환한다.
      const { data, error } = await orders
        .select(orderColumns)
        .eq("request_key", key)
        .eq("user_id", user.id)
        .eq("payment_status", "pending")
        .maybeSingle<ChatPassOrderRow>();
      if (error) return { ok: false, error: "order_failed" };
      order = data;
    }

    if (
      !order ||
      order.payment_id !== `saju-chat-${order.id}` ||
      order.amount !== amount ||
      order.currency !== currency
    ) {
      return { ok: false, error: "order_failed" };
    }

    return {
      ok: true,
      orderId: order.id,
      paymentId: order.payment_id,
      amount: order.amount,
      currency: order.currency,
    };
  } catch {
    return { ok: false, error: "order_failed" };
  }
}
