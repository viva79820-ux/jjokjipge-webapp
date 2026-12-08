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
  payment_status: "pending" | "paid" | "cancelled" | "refunded";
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
  | { kind: "list"; items: ReturnType<typeof toHistoryItem>[] };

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

    // 상담권의 회원 조회 정책이 없어 서버에서 확인한 회원 ID로 범위를 제한한다.
    const { data, error } = await createAdminClient()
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
    return { kind: "list", items: data.map((row) => toHistoryItem(row, now)) };
  } catch {
    return { kind: "error" };
  }
}
