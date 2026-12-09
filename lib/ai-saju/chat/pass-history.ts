import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

type PassRow = {
  id: string;
  order_id: string | null;
  paid_at: string | null;
  expires_at: string | null;
  questions_total: number;
  questions_used: number;
  payment_status:
    | "pending"
    | "paid"
    | "cancelled"
    | "refunded"
    | "refund_pending"
    | "partially_refunded";
};

function toHistoryItem(row: PassRow, now: number) {
  const remaining = Math.max(0, row.questions_total - row.questions_used);
  let status;
  switch (row.payment_status) {
    case "pending":
      status = "결제 대기";
      break;
    case "cancelled":
      status = "결제 취소";
      break;
    case "refunded":
      status = "환불";
      break;
    case "refund_pending":
      status = "환불 처리 중";
      break;
    case "partially_refunded":
      status = "부분 환불";
      break;
    case "paid":
      if (!row.expires_at || !(Date.parse(row.expires_at) > now)) {
        status = "만료";
      } else {
        status = remaining > 0 ? "사용 가능" : "사용 완료";
      }
      break;
  }

  return {
    id: row.id,
    orderId: row.order_id,
    paidAt: row.paid_at,
    expiresAt: row.expires_at,
    status,
    remaining: status === "사용 가능" ? remaining : 0,
  };
}

type PassHistoryResult =
  | { kind: "login" }
  | { kind: "error" }
  | {
      kind: "list";
      items: ReturnType<typeof toHistoryItem>[];
      unissuedOrderIds: string[];
    };

export async function loadChatPassHistory(): Promise<PassHistoryResult> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError?.name === "AuthSessionMissingError") return { kind: "login" };
    if (authError) return { kind: "error" };
    if (!user || user.is_anonymous) return { kind: "login" };

    // 주문과 상담권은 서버에서 확인한 회원 ID로 범위를 제한한다.
    const db = createAdminClient();
    const { data: unissuedOrders, error: orderError } = await db
      .from("saju_chat_orders")
      .select("id,saju_chat_passes()")
      .eq("user_id", user.id)
      .eq("payment_status", "paid")
      .is("saju_chat_passes", null)
      .order("paid_at", { ascending: false })
      .order("id", { ascending: false })
      .returns<{ id: string }[]>();
    if (orderError || !unissuedOrders) return { kind: "error" };

    const { data, error } = await db
      .from("saju_chat_passes")
      .select(
        "id,order_id,paid_at,expires_at,questions_total,questions_used,payment_status",
      )
      .eq("user_id", user.id)
      .order("paid_at", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .returns<PassRow[]>();

    if (error || !data) return { kind: "error" };
    const now = Date.now();
    // 두 조회 사이에 발급된 주문은 상담권 내역에만 표시한다.
    const issuedOrderIds = new Set(data.map((row) => row.order_id));
    return {
      kind: "list",
      items: data.map((row) => toHistoryItem(row, now)),
      unissuedOrderIds: unissuedOrders
        .map(({ id }) => id)
        .filter((id) => !issuedOrderIds.has(id)),
    };
  } catch {
    return { kind: "error" };
  }
}
