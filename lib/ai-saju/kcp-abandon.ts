import "server-only";

import { cookies } from "next/headers";
import { connection } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type SajuKcpReturnQuery = {
  order?: string | string[];
  result?: string | string[];
  code?: string | string[];
};

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

async function memberId() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  return !error && user && !user.is_anonymous ? user.id : null;
}

export async function abandonSajuKcpOrder(
  kind: "report" | "chat",
  { order, result, code }: SajuKcpReturnQuery,
) {
  if (result !== "failed" || typeof order !== "string" || Array.isArray(code)) {
    return false;
  }
  const id = order.toLowerCase();
  if (!uuidPattern.test(id)) return false;

  // 미리 렌더링할 때는 인증을 조회하거나 주문 상태를 바꾸지 않는다.
  await connection();

  try {
    const report = kind === "report";
    const owner = report
      ? (await cookies()).get(`saju_kcp_checkout_${id}`)?.value
      : await memberId();
    if (!owner || (report && !uuidPattern.test(owner))) return false;

    // 승인 경로와 같은 행을 갱신하므로 승인이 먼저 시작되면 취소하지 않는다.
    const { data, error } = await createAdminClient()
      .from(report ? "saju_orders" : "saju_chat_orders")
      .update({ payment_status: "cancelled" })
      .eq("id", id)
      .eq(report ? "request_key" : "user_id", owner)
      .in("payment_method", ["kcp_test", "kcp_live"])
      .eq("payment_status", "pending")
      .is("kcp_tno", null)
      .is("kcp_approval_started_at", null)
      .select("id")
      .maybeSingle();
    return !error && Boolean(data);
  } catch {
    // 취소를 저장하지 못해도 기존 실패 화면과 대기 만료 처리는 유지한다.
    return false;
  }
}
