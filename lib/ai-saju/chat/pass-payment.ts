import "server-only";

import {
  verifyPortonePaid,
  type PortoneVerifyResult,
} from "@/lib/payments/portone";
import { createAdminClient } from "@/lib/supabase/admin";

const passAmount = 9_900;
const passCurrency = "KRW";
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const approvalTimePattern =
  /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:0\d|1[0-5]):[0-5]\d)$/;

type AdminDb = ReturnType<typeof createAdminClient>;
type VerifyFailure = Extract<PortoneVerifyResult, { ok: false }>["reason"];

export type ChatPassPaymentResult =
  | { ok: true; passId: string }
  | {
      ok: false;
      reason:
        | VerifyFailure
        | "invalid_order_id"
        | "order_not_found"
        | "order_not_payable"
        | "invalid_order_payment"
        | "invalid_paid_at"
        | "order_read_failed"
        | "payment_save_failed"
        | "pass_issue_failed";
    };

function isApprovalTime(value: string | null): value is string {
  if (value === null) return false;
  const date = approvalTimePattern.exec(value)?.[1];
  if (
    !date ||
    date.startsWith("0000-") ||
    !Number.isFinite(Date.parse(value))
  ) {
    return false;
  }

  // Date.parse는 2월 30일 같은 날짜를 다음 달로 넘겨 해석할 수 있다.
  return new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;
}

function readOrder(db: AdminDb, orderId: string) {
  return db
    .from("saju_chat_orders")
    .select("payment_id, payment_status, amount, currency")
    .eq("id", orderId)
    .eq("payment_method", "portone_test")
    .maybeSingle();
}

/** 호출하는 서버 코드에서 먼저 주문에 접근할 권한을 확인한다. */
export async function confirmSajuChatPassPayment(
  orderId: string,
): Promise<ChatPassPaymentResult> {
  if (!uuidPattern.test(orderId)) {
    return { ok: false, reason: "invalid_order_id" };
  }

  const db = createAdminClient();
  const { data: order, error: readError } = await readOrder(db, orderId);
  if (readError) return { ok: false, reason: "order_read_failed" };
  if (!order) return { ok: false, reason: "order_not_found" };

  if (order.payment_status !== "paid") {
    if (order.payment_status !== "pending") {
      return { ok: false, reason: "order_not_payable" };
    }
    if (order.amount !== passAmount || order.currency !== passCurrency) {
      return { ok: false, reason: "invalid_order_payment" };
    }

    const verified = await verifyPortonePaid(order.payment_id, passAmount);
    if (!verified.ok) return verified;
    if (!isApprovalTime(verified.paidAt)) {
      return { ok: false, reason: "invalid_paid_at" };
    }

    const { data: updated, error: saveError } = await db
      .from("saju_chat_orders")
      .update({ payment_status: "paid", paid_at: verified.paidAt })
      .eq("id", orderId)
      .eq("payment_method", "portone_test")
      .eq("payment_status", "pending")
      .eq("payment_id", order.payment_id)
      .eq("amount", passAmount)
      .eq("currency", passCurrency)
      .select("id");
    if (saveError) return { ok: false, reason: "payment_save_failed" };

    if (updated.length === 0) {
      // 다른 요청에서 먼저 결제를 저장했으면 발급을 이어 간다.
      const { data: latest, error } = await readOrder(db, orderId);
      if (error) return { ok: false, reason: "order_read_failed" };
      if (!latest) return { ok: false, reason: "order_not_found" };
      if (latest.payment_status !== "paid") {
        return { ok: false, reason: "order_not_payable" };
      }
    }
  }

  // 결제 저장을 마친 뒤 RPC를 호출한다. 발급에 실패하면 다음 요청에서 재시도한다.
  const { data: pass, error: issueError } = await db
    .rpc("issue_saju_chat_pass", { p_order_id: orderId })
    .select("id")
    .single();
  if (issueError || typeof pass?.id !== "string" || !pass.id) {
    return { ok: false, reason: "pass_issue_failed" };
  }
  return { ok: true, passId: pass.id };
}
