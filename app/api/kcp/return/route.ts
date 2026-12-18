import { after } from "next/server";
import { grantSajuAccess } from "@/lib/ai-saju/access";
import { confirmSajuChatKcpPassPayment } from "@/lib/ai-saju/chat/pass-payment";
import { confirmSajuKcpPayment } from "@/lib/ai-saju/order-actions";
import { generateSajuReport } from "@/lib/ai-saju/report";
import { approveKcpPayment, cancelKcpPayment } from "@/lib/payments/kcp";
import { createAdminClient } from "@/lib/supabase/admin";

type FailureCode =
  | "cancelled"
  | "approve_failed"
  | "amount_mismatch"
  | "save_failed"
  | "invalid";

type Order = {
  amount: number;
  payment_method: string;
  payment_status: string;
  kcp_tno: string | null;
  kcp_approval_started_at: string | null;
};

function formField(form: FormData, name: string) {
  const [value, ...rest] = form.getAll(name);
  return rest.length === 0 && typeof value === "string" && value.trim()
    ? value
    : null;
}

function redirect(
  chat: boolean,
  orderId: string | null,
  code?: FailureCode,
): Response {
  const path = chat ? "/ai-saju/chat/pay/return" : "/ai-saju/pay/return";
  const query = new URLSearchParams();
  if (orderId) query.set("order", orderId);
  query.set("result", code ? "failed" : "paid");
  if (code) query.set("code", code);
  return new Response(null, {
    status: 303,
    headers: {
      Location: `${path}?${query}`,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}

async function cancelApproval(
  orderId: string,
  tno: string | undefined,
  reason: "amount_mismatch" | "save_failed" | "approve_failed",
) {
  const cancelled = tno
    ? await cancelKcpPayment({ tno, reason }).catch(() => null)
    : null;
  if (!cancelled?.ok) console.error("kcp-return cancel_failed", orderId, tno);
}

function isPaid(order: Order | null) {
  return (
    order?.payment_status === "paid" &&
    (order.payment_method === "kcp_test" ||
      order.payment_method === "kcp_live") &&
    Boolean(order.kcp_tno)
  );
}

export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  if (!form) return redirect(false, null, "invalid");

  const orderNo = formField(form, "ordr_idxx");
  const match =
    /^([rc])([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})$/.exec(
      orderNo ?? "",
    );
  if (!orderNo || orderNo.length !== 33 || !match) {
    return redirect(false, null, "invalid");
  }
  const chat = match[1] === "c";
  const orderId = match.slice(2).join("-");
  const result = (code?: FailureCode) => redirect(chat, orderId, code);

  const resCd = formField(form, "res_cd");
  if (!resCd || !/^[A-Z0-9]{4}$/.test(resCd)) return result("invalid");
  if (resCd !== "0000") return result("cancelled");

  const encData = formField(form, "enc_data");
  const encInfo = formField(form, "enc_info");
  const tranCd = formField(form, "tran_cd");
  if (!encData || !encInfo || !tranCd || !/^\d{8}$/.test(tranCd)) {
    return result("invalid");
  }

  try {
    const db = createAdminClient();
    const orders = () => db.from(chat ? "saju_chat_orders" : "saju_orders");
    const readOrder = async () => {
      const { data, error } = await orders()
        .select(
          "amount, payment_method, payment_status, kcp_tno, kcp_approval_started_at",
        )
        .eq("id", orderId)
        .eq("payment_id", orderNo)
        .maybeSingle<Order>();
      if (error) throw error;
      return data;
    };

    const order = await readOrder();
    // 주문번호만 아는 재전송에는 결과지 열람 권한을 새로 주지 않는다.
    if (isPaid(order)) return result();
    if (
      !order ||
      order.payment_status !== "pending" ||
      (order.payment_method !== "kcp_test" &&
        order.payment_method !== "kcp_live") ||
      !Number.isSafeInteger(order.amount) ||
      order.amount <= 0
    ) {
      return result("invalid");
    }
    if (
      order.payment_method !== `kcp_${process.env.KCP_ENV}` ||
      order.kcp_approval_started_at !== null
    ) {
      return result("approve_failed");
    }

    // 승인 응답이 유실될 수도 있으므로 표시를 지우거나 만료시켜 재승인하지 않는다.
    const { data: claimed, error: claimError } = await orders()
      .update({ kcp_approval_started_at: new Date().toISOString() })
      .eq("id", orderId)
      .eq("payment_id", orderNo)
      .eq("payment_method", order.payment_method)
      .eq("payment_status", "pending")
      .eq("amount", order.amount)
      .is("kcp_approval_started_at", null)
      .select("id")
      .maybeSingle();
    if (claimError) throw claimError;
    if (!claimed)
      return isPaid(await readOrder()) ? result() : result("approve_failed");

    const approval = await approveKcpPayment({
      encData,
      encInfo,
      tranCd,
      orderNo,
      amount: order.amount,
      payType: "PACA", // 두 kcp_* 수단은 카드 결제다.
    }).catch(() => null);
    if (!approval?.ok) {
      if (approval?.needsCancel) {
        await cancelApproval(orderId, approval.tno, "amount_mismatch");
        return result("amount_mismatch");
      }
      if (approval?.tno) {
        // KCP가 승인 번호를 줬지만 응답 필수값이 잘못된 경우도 청구를 되돌린다.
        await cancelApproval(orderId, approval.tno, "approve_failed");
      } else if (
        !approval ||
        ["network", "http", "invalid_response"].includes(approval.code)
      ) {
        console.error("kcp-return approval_unknown", orderId);
      }
      return result("approve_failed");
    }
    if (approval.amount !== order.amount) {
      await cancelApproval(orderId, approval.tno, "amount_mismatch");
      return result("amount_mismatch");
    }

    const confirm = chat
      ? confirmSajuChatKcpPassPayment
      : confirmSajuKcpPayment;
    const saved = await confirm({
      orderNo,
      tno: approval.tno,
      amount: approval.amount,
    }).catch(() => ({ ok: false, reason: "failed" }) as const);
    if (!saved.ok && saved.reason !== "issue_failed") {
      // DB 응답이 끊겼어도 이미 같은 거래가 저장됐다면 취소하지 않는다.
      const latest =
        saved.reason === "failed" ? await readOrder().catch(() => null) : null;
      if (latest?.kcp_tno !== approval.tno) {
        await cancelApproval(orderId, approval.tno, "save_failed");
        return result("save_failed");
      }
      if (!isPaid(latest)) return result("save_failed");
    }

    if (!chat) {
      await grantSajuAccess([orderId]);
      after(async () => {
        try {
          await generateSajuReport(orderId);
        } catch {
          console.error("kcp-return generate_failed", orderId);
        }
      });
    }
    // 상담권 미발급이어도 결제는 완료됐다. 내 상담권 내역에서 발급만 재시도한다.
    return result();
  } catch {
    console.error("kcp-return processing_failed", orderId);
    return result("save_failed");
  }
}
