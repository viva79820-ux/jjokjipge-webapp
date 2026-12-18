import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

const passAmount = 9_900;
const passCurrency = "KRW";
const kcpPassMethods = ["kcp_test", "kcp_live"];
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
type AdminDb = ReturnType<typeof createAdminClient>;

export type ChatPassPaymentResult =
  | { ok: true; passId: string }
  | {
      ok: false;
      reason:
        | "invalid_order_id"
        | "order_not_found"
        | "order_not_payable"
        | "invalid_order_payment"
        | "order_read_failed"
        | "pass_issue_failed";
    };

export type KcpChatPassPaymentResult =
  | { ok: true; passId: string }
  | {
      ok: false;
      reason:
        | "not_found"
        | "amount_mismatch"
        | "already_paid_other"
        | "issue_failed"
        | "failed";
    };

function readOrder(db: AdminDb, orderId: string) {
  return db
    .from("saju_chat_orders")
    .select("payment_id, payment_status, amount, currency")
    .eq("id", orderId)
    .eq("payment_method", "portone_test")
    .maybeSingle();
}

async function issuePass(db: AdminDb, orderId: string) {
  const { data: pass, error } = await db
    .rpc("issue_saju_chat_pass", { p_order_id: orderId })
    .select("id")
    .single();
  return !error && typeof pass?.id === "string" && pass.id ? pass.id : null;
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
    if (
      order.payment_status === "pending" &&
      (order.amount !== passAmount || order.currency !== passCurrency)
    ) {
      return { ok: false, reason: "invalid_order_payment" };
    }
    return { ok: false, reason: "order_not_payable" };
  }

  // 이미 결제된 주문이면 상담권을 발급한다. 발급에 실패하면 다음 요청에서 재시도한다.
  const passId = await issuePass(db, orderId);
  return passId
    ? { ok: true, passId }
    : { ok: false, reason: "pass_issue_failed" };
}

/** KCP 승인에 성공한 서버 코드만 호출한다. */
export async function confirmSajuChatKcpPassPayment({
  orderNo,
  tno,
  amount,
}: {
  orderNo: string;
  tno: string;
  amount: number;
}): Promise<KcpChatPassPaymentResult> {
  if (!/^c[0-9a-f]{32}$/.test(orderNo)) {
    return { ok: false, reason: "not_found" };
  }
  if (!/^[A-Za-z0-9]{14}$/.test(tno)) return { ok: false, reason: "failed" };
  if (amount !== passAmount) return { ok: false, reason: "amount_mismatch" };

  let db: AdminDb;
  let orderId: string;
  try {
    db = createAdminClient();
    const orders = db.from("saju_chat_orders");
    const { data: paid, error: saveError } = await orders
      .update({
        payment_status: "paid",
        paid_at: new Date().toISOString(),
        kcp_tno: tno,
      })
      .eq("payment_id", orderNo)
      .in("payment_method", kcpPassMethods)
      .eq("payment_status", "pending")
      .eq("amount", amount)
      .eq("currency", passCurrency)
      .is("kcp_tno", null)
      .select("id")
      .maybeSingle();

    if (!saveError && paid) {
      orderId = paid.id;
    } else {
      // 동시 승인이나 저장 응답 유실 뒤에도 같은 거래면 발급을 이어 간다.
      const { data: current, error } = await orders
        .select("id, payment_status, kcp_tno, amount, currency")
        .eq("payment_id", orderNo)
        .in("payment_method", kcpPassMethods)
        .maybeSingle();
      if (error) return { ok: false, reason: "failed" };
      if (!current) return { ok: false, reason: "not_found" };
      if (current.amount !== amount) {
        return { ok: false, reason: "amount_mismatch" };
      }
      if (
        current.currency !== passCurrency ||
        current.payment_status !== "paid"
      ) {
        return { ok: false, reason: "failed" };
      }
      if (current.kcp_tno !== tno) {
        return { ok: false, reason: "already_paid_other" };
      }
      orderId = current.id;
    }
  } catch {
    return { ok: false, reason: "failed" };
  }

  try {
    const passId = await issuePass(db, orderId);
    if (passId) return { ok: true, passId };
  } catch {
    // 결제는 저장됐으므로 다음 요청에서 발급만 다시 시도한다.
  }
  return { ok: false, reason: "issue_failed" };
}
