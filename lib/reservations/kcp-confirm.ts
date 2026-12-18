// claimKcpReservationApproval({ orderNo }) → 선점했으면 true, 대상이 없으면 false. DB 오류는 던진다.
// confirmKcpReservation({ orderNo, tno, amount }) → { ok: true, reservationId } 또는
// { ok: false, reason: "not_found" | "amount_mismatch" | "already_paid_other" | "cancelled" | "expired" | "failed" }.
import "server-only";

import { notifyReservationConfirmed } from "@/lib/email/notify-reservation";
import type { CounselorRelation } from "@/lib/email/reservation-confirmed-message";
import { createAdminClient } from "@/lib/supabase/admin";
import { kcpReservationMethods } from "./deposit-expiry";
import {
  configuredKcpReservationMethod,
  kcpReservationOrderNoPattern,
} from "./kcp-reservation";

type PaymentRow = {
  id: string;
  payment_method: (typeof kcpReservationMethods)[number];
  status: string;
  price: number;
  starts_at: string;
  kcp_tno: string | null;
  kcp_hold_until: string | null;
};

type ConfirmedRow = {
  id: string;
  reservation_no: string;
  product_name: string;
  starts_at: string;
  confirmed_at: string;
  customer_email: string;
  counselors: CounselorRelation;
};

type ConfirmInput = { orderNo: string; tno: string; amount: number };
type ConfirmResult =
  | { ok: true; reservationId: string }
  | {
      ok: false;
      reason:
        | "not_found"
        | "amount_mismatch"
        | "already_paid_other"
        | "cancelled"
        | "expired"
        | "failed";
    };

export async function claimKcpReservationApproval({
  orderNo,
}: {
  orderNo: string;
}) {
  const method = configuredKcpReservationMethod();
  if (!method || !kcpReservationOrderNoPattern.test(orderNo)) return false;
  const now = new Date().toISOString();
  // 승인 응답이 유실될 수 있으므로 선점 표시를 지우거나 재사용하지 않는다.
  const { data, error } = await createAdminClient()
    .from("reservations")
    .update({ kcp_approval_started_at: now })
    .eq("kcp_order_no", orderNo)
    .eq("payment_method", method)
    .eq("status", "pending_payment")
    .is("kcp_approval_started_at", null)
    .gt("kcp_hold_until", now)
    .gt("starts_at", now)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  return data !== null;
}

function settledResult(
  row: PaymentRow | null,
  { tno, amount }: ConfirmInput,
  now: number,
): ConfirmResult | null {
  if (!row) return { ok: false, reason: "not_found" };
  if (row.status === "cancelled") return { ok: false, reason: "cancelled" };
  if (row.price !== amount) return { ok: false, reason: "amount_mismatch" };
  if (row.status === "confirmed" || row.status === "completed")
    return row.kcp_tno === tno
      ? { ok: true, reservationId: row.id }
      : { ok: false, reason: "already_paid_other" };
  if (row.status !== "pending_payment") return { ok: false, reason: "failed" };
  if (row.kcp_tno !== null) return { ok: false, reason: "already_paid_other" };
  if (
    Date.parse(row.starts_at) <= now ||
    !row.kcp_hold_until ||
    Date.parse(row.kcp_hold_until) <= now
  )
    return { ok: false, reason: "expired" };
  return null;
}

// KCP 승인 결과만 받는다. 결제사 호출과 실패 시 자동 취소는 복귀 라우트의 책임이다.
export async function confirmKcpReservation(
  input: ConfirmInput,
): Promise<ConfirmResult> {
  const { orderNo, tno, amount } = input;
  if (!kcpReservationOrderNoPattern.test(orderNo))
    return { ok: false, reason: "not_found" };
  if (!Number.isSafeInteger(amount) || amount < 1)
    return { ok: false, reason: "amount_mismatch" };
  if (typeof tno !== "string" || !tno.trim() || tno.length > 200)
    return { ok: false, reason: "failed" };

  try {
    const db = createAdminClient();
    const read = async () => {
      const { data, error } = await db
        .from("reservations")
        .select(
          "id,payment_method,status,price,starts_at,kcp_tno,kcp_hold_until",
        )
        .eq("kcp_order_no", orderNo)
        .in("payment_method", kcpReservationMethods)
        .maybeSingle<PaymentRow>();
      if (error) throw error;
      return data;
    };
    const row = await read();
    if (!row) return { ok: false, reason: "not_found" };
    const now = Date.now();
    const settled = settledResult(row, input, now);
    if (settled) return settled;

    const confirmedAt = new Date(now).toISOString();
    const { data, error } = await db
      .from("reservations")
      .update({
        status: "confirmed",
        confirmed_at: confirmedAt,
        kcp_tno: tno,
        kcp_hold_until: null,
      })
      .eq("kcp_order_no", orderNo)
      .eq("payment_method", row.payment_method)
      .eq("status", "pending_payment")
      .eq("price", amount)
      .is("kcp_tno", null)
      .gt("kcp_hold_until", confirmedAt)
      .gt("starts_at", confirmedAt)
      .select(
        "id,reservation_no,product_name,starts_at,confirmed_at,customer_email,counselors(name)",
      )
      .maybeSingle<ConfirmedRow>();
    if (error || !data) {
      // 경합이나 응답 유실 뒤 이미 같은 거래가 저장됐다면 취소를 요청하지 않는다.
      return (
        settledResult(await read(), input, Date.now()) ?? {
          ok: false,
          reason: "failed",
        }
      );
    }

    // 실제로 상태를 바꾼 호출 한 건만 메일을 보낸다. 실패해도 확정은 유지한다.
    try {
      await notifyReservationConfirmed({
        id: data.id,
        reservationNo: data.reservation_no,
        counselors: data.counselors,
        productName: data.product_name,
        startsAt: data.starts_at,
        confirmedAt: data.confirmed_at,
        email: data.customer_email,
      });
    } catch {
      // 발송 오류는 이미 저장된 결제의 취소 사유가 아니다.
    }
    return { ok: true, reservationId: data.id };
  } catch {
    return { ok: false, reason: "failed" };
  }
}
