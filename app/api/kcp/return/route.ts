import { after } from "next/server";
import { grantSajuAccess } from "@/lib/ai-saju/access";
import { confirmSajuChatKcpPassPayment } from "@/lib/ai-saju/chat/pass-payment";
import { confirmSajuKcpPayment } from "@/lib/ai-saju/order-actions";
import { generateSajuReport } from "@/lib/ai-saju/report";
import { scheduleAdminNotice } from "@/lib/email/notify-admin";
import {
  claimShopKcpApproval,
  confirmShopKcpPayment,
} from "@/lib/orders/kcp-confirm";
import { approveKcpPayment, cancelKcpPayment } from "@/lib/payments/kcp";
import {
  claimKcpReservationApproval,
  confirmKcpReservation,
} from "@/lib/reservations/kcp-confirm";
import { abandonKcpReservation } from "@/lib/reservations/kcp-reservation";
import { createAdminClient } from "@/lib/supabase/admin";

const returnPaths = {
  r: "/ai-saju/pay/return",
  c: "/ai-saju/chat/pay/return",
  s: "/shop/order/pay/return",
  b: "/booking/pay/return",
} as const;
type OrderKind = keyof typeof returnPaths;
type ApprovalFailure = "amount_mismatch" | "save_failed" | "approve_failed";
type FailureCode = "cancelled" | ApprovalFailure | "invalid";

type Order = {
  amount: number;
  payment_method: string;
  payment_status: string;
  kcp_tno: string | null;
  kcp_approval_started_at: string | null;
};

type CheckoutOrder = {
  amount: number | string;
  payment_method: string;
  status: string;
  kcp_tno: string | null;
};

function formField(form: FormData, name: string) {
  const [value, ...rest] = form.getAll(name);
  return rest.length === 0 && typeof value === "string" && value.trim()
    ? value
    : null;
}

function redirect(
  kind: OrderKind,
  orderId: string | null,
  code?: FailureCode,
): Response {
  const query = new URLSearchParams();
  if (orderId) query.set("order", orderId);
  query.set("result", code ? "failed" : "paid");
  if (code) query.set("code", code);
  return new Response(null, {
    status: 303,
    headers: {
      Location: `${returnPaths[kind]}?${query}`,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}

async function cancelApproval(
  orderId: string,
  tno: string | undefined,
  reason: ApprovalFailure,
) {
  const cancelled = tno
    ? await cancelKcpPayment({ tno, reason }).catch(() => null)
    : null;
  if (!cancelled?.ok) console.error("kcp-return cancel_failed", orderId, tno);
  return cancelled?.ok === true;
}

// KCP 승인 응답 중 미승인이 확실한 코드만 해제한다.
// 네 자리여도 시스템·카드사 타임아웃, 중복 거래, 미확인 코드는 관리자 확인이 필요하다.
// https://developer.kcp.co.kr/code/error
const definiteDeclineCodes = new Set([
  // 결제금액·수단·주문번호 검증 실패
  "8059",
  "8350",
  "S006",
  // 신용카드 정보·한도·사용 조건 거절
  "8101",
  "8108",
  "8109",
  "8122",
  "8123",
  "8124",
  "8125",
  "8126",
  // 카드사 거절, 분실·정지·연체·만료, 한도·잔액·입력 오류
  "CC03",
  "CC04",
  "CC07",
  "CC08",
  "CC10",
  "CC14",
  "CC43",
  "CC44",
  "CC45",
  "CC47",
  "CC54",
  "CC55",
  "CC61",
  "CC63",
  "CC64",
  "CC65",
]);

async function releaseApproval(
  db: ReturnType<typeof createAdminClient>,
  kind: OrderKind,
  orderId: string,
  orderNo: string,
  method: string,
) {
  try {
    if (kind === "s") {
      const { error } = await db.rpc("release_shop_kcp_approval", {
        p_order_no: orderNo,
      });
      if (error) console.error("kcp-return release_failed", orderId);
      return;
    }

    const booking = kind === "b";
    const { error } = await db
      .from(
        booking
          ? "reservations"
          : kind === "c"
            ? "saju_chat_orders"
            : "saju_orders",
      )
      .update({ kcp_approval_started_at: null })
      .eq("id", orderId)
      .eq(booking ? "kcp_order_no" : "payment_id", orderNo)
      .eq("payment_method", method)
      .eq(
        booking ? "status" : "payment_status",
        booking ? "pending_payment" : "pending",
      )
      .is("kcp_tno", null);
    if (error) console.error("kcp-return release_failed", orderId);
  } catch {
    console.error("kcp-return release_failed", orderId);
  }
}

function isPaid(order: Order | null) {
  return (
    order?.payment_status === "paid" &&
    (order.payment_method === "kcp_test" ||
      order.payment_method === "kcp_live") &&
    Boolean(order.kcp_tno)
  );
}

function checkoutStatus(
  order: CheckoutOrder | null,
  booking: boolean,
): FailureCode | undefined {
  if (
    !order ||
    (order.payment_method !== "kcp_test" && order.payment_method !== "kcp_live")
  ) {
    return "invalid";
  }
  if (order.status === "cancelled") return "cancelled";
  const paidStatuses = booking
    ? ["confirmed", "completed"]
    : ["payment_confirmed", "shipping", "completed"];
  if (order.kcp_tno && paidStatuses.includes(order.status)) return;
  return order.status === "pending_payment" ? "approve_failed" : "invalid";
}

async function completeCheckout(
  booking: boolean,
  orderId: string,
  input: Omit<Parameters<typeof approveKcpPayment>[0], "amount" | "payType">,
): Promise<FailureCode | undefined> {
  const { orderNo } = input;
  const db = createAdminClient();
  const readOrder = async () => {
    const { data, error } = await db
      .from(booking ? "reservations" : "orders")
      .select(
        `amount:${booking ? "price" : "total"},payment_method,status,kcp_tno`,
      )
      .eq("id", orderId)
      .eq("kcp_order_no", orderNo)
      .maybeSingle<CheckoutOrder>();
    if (error) throw error;
    return data;
  };
  const order = await readOrder();
  if (order?.status !== "pending_payment")
    return checkoutStatus(order, booking);
  if (
    order.payment_method !== "kcp_test" &&
    order.payment_method !== "kcp_live"
  )
    return "invalid";
  if (order.payment_method !== `kcp_${process.env.KCP_ENV}`)
    return "approve_failed";

  const stored = order.amount;
  const amount =
    typeof stored === "string" && /^\d+(?:\.0+)?$/.test(stored)
      ? Number(stored)
      : stored;
  if (
    typeof amount !== "number" ||
    !Number.isSafeInteger(amount) ||
    amount <= 0
  )
    return "invalid";

  const claim = booking ? claimKcpReservationApproval : claimShopKcpApproval;
  if (!(await claim({ orderNo })))
    return checkoutStatus(await readOrder(), booking);

  const cancel = async (tno: string | undefined, code: ApprovalFailure) => {
    // 저장 응답이 끊겼거나 이미 취소된 행에 같은 거래번호가 남아 있으면 다시 취소하지 않는다.
    const latest = tno ? await readOrder().catch(() => null) : null;
    if (tno && latest?.kcp_tno === tno) return checkoutStatus(latest, booking);
    const cancelled = await cancelApproval(orderId, tno, code);
    if (booking && cancelled) {
      try {
        await abandonKcpReservation({ orderNo });
      } catch {
        console.error("kcp-return abandon_failed", orderId, tno);
      }
    }
    return code;
  };

  const approval = await approveKcpPayment({
    ...input,
    amount,
    payType: "PACA",
  }).catch(() => null);
  if (!approval?.ok) {
    if (approval?.needsCancel) return cancel(approval.tno, "amount_mismatch");
    if (approval?.tno) return cancel(approval.tno, "approve_failed");
    if (approval && definiteDeclineCodes.has(approval.code)) {
      await releaseApproval(
        db,
        booking ? "b" : "s",
        orderId,
        orderNo,
        order.payment_method,
      );
    } else {
      console.error("kcp-return approval_unknown", orderId);
    }
    return "approve_failed";
  }
  if (approval.amount !== amount)
    return cancel(approval.tno, "amount_mismatch");

  const confirm = booking ? confirmKcpReservation : confirmShopKcpPayment;
  const saved = await confirm({ orderNo, tno: approval.tno, amount }).catch(
    () => null,
  );
  if (!saved?.ok) {
    const status = await cancel(approval.tno, "save_failed");
    // 저장 응답이 불확실했어도 같은 거래가 결제 완료 상태면 알림을 보낸다.
    if (status !== undefined || (saved && saved.reason !== "failed"))
      return status;
  }
  scheduleAdminNotice({
    kind: booking ? "reservation" : "shop",
    paymentMethod: "card",
    orderId,
  });
}

export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  if (!form) return redirect("r", null, "invalid");

  const orderNo = formField(form, "ordr_idxx");
  const match =
    /^([rcsb])([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})$/.exec(
      orderNo ?? "",
    );
  if (!orderNo || orderNo.length !== 33 || !match) {
    return redirect("r", null, "invalid");
  }
  const kind = match[1] as OrderKind;
  const orderId = match.slice(2).join("-");
  const result = (code?: FailureCode) => redirect(kind, orderId, code);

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
    if (kind === "s" || kind === "b") {
      return result(
        await completeCheckout(kind === "b", orderId, {
          orderNo,
          encData,
          encInfo,
          tranCd,
        }),
      );
    }
    const chat = kind === "c";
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

    // 결과를 모르는 승인 요청은 다시 보내지 않도록 먼저 선점한다.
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
      } else if (approval && definiteDeclineCodes.has(approval.code)) {
        await releaseApproval(db, kind, orderId, orderNo, order.payment_method);
      } else {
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

    scheduleAdminNotice(
      chat
        ? {
            kind: "saju-chat",
            paymentMethod: "card",
            orderId,
            issueFailed: !saved.ok && saved.reason === "issue_failed",
          }
        : { kind: "saju-report", paymentMethod: "card", orderId },
    );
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
