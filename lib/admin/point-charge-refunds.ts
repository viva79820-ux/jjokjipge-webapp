import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "./reservation-rules";

export type PointChargeOrder = {
  id: string;
  order_no: string;
  user_id: string | null;
  depositor_name: string;
  amount: number;
  bonus_points: number;
  payment_method: string;
  payment_status: "pending" | "paid" | "cancelled";
  paid_at: string | null;
};

export type RefundQuote = {
  refund_amount: number;
  paid_points: number;
  bonus_deducted: number;
  bonus_revoked: number;
};

type RefundRecord = RefundQuote & {
  id: string;
  status: "pending" | "completed" | "cancelled";
  reason: string;
  bank_reference: string | null;
  created_at: string;
  completed_at: string | null;
  cancelled_at: string | null;
};

export type RefundState =
  | {
      kind: "ready";
      records: RefundRecord[];
      pending: RefundRecord | null;
      quote: RefundQuote | null;
    }
  | { kind: "unavailable"; message: string; records?: RefundRecord[] }
  | { kind: "closed" };

export type RefundCommand = { refundId: string } & (
  | { kind: "prepare"; amount: number; reason: string }
  | { kind: "complete"; amount: number; reference: string }
  | { kind: "cancel"; confirmed: true }
);

export type RefundResult =
  | {
      kind: "settled";
      message: string;
      ok: boolean;
      state?: RefundState;
      newPreparation?: string;
    }
  | { kind: "retry" };

const orderFields =
  "id,order_no,user_id,depositor_name,amount,bonus_points,payment_method,payment_status,paid_at";
const refundFields =
  "id,status,refund_amount,paid_points,bonus_deducted,bonus_revoked,reason,bank_reference,created_at,completed_at,cancelled_at";

type Db = ReturnType<typeof createAdminClient>;

export function isPointChargeId(value: unknown): value is string {
  return typeof value === "string" && value.length === 36 && isUuid(value);
}

export function canRefundPointCharge(order: PointChargeOrder) {
  return (
    order.payment_method === "bank_transfer" &&
    order.payment_status === "paid" &&
    Boolean(order.paid_at)
  );
}

export async function readPointChargeOrder(db: Db, id: string) {
  try {
    const { data, error } = await db
      .from("point_charge_orders")
      .select(orderFields)
      .eq("id", id)
      .maybeSingle<PointChargeOrder>();
    return error
      ? { kind: "unavailable" as const }
      : { kind: "ok" as const, order: data };
  } catch {
    return { kind: "unavailable" as const };
  }
}

export async function readPointChargeMemberName(db: Db, userId: string | null) {
  if (!userId) return { name: "탈퇴 회원", ok: true };
  try {
    const { data, error } = await db
      .from("profiles")
      .select("name")
      .eq("id", userId)
      .maybeSingle<{ name: string | null }>();
    if (!error) return { name: data?.name?.trim() || "이름 미확인", ok: true };
  } catch {
    // Keep the order visible even if the member lookup fails.
  }
  return { name: "회원 이름을 불러오지 못했습니다.", ok: false };
}

export async function readPointChargeRefunds(
  db: Db,
  order: PointChargeOrder,
): Promise<RefundState> {
  if (!canRefundPointCharge(order)) return { kind: "closed" };
  let message = "환불 기록을 불러오지 못했습니다.";
  let history: RefundRecord[] | undefined;
  try {
    const { data: records, error } = await db
      .from("point_charge_refunds")
      .select(refundFields)
      .eq("order_id", order.id)
      .order("created_at", { ascending: false })
      .returns<RefundRecord[]>();
    if (error || !records) return { kind: "unavailable", message };
    history = records;
    const pending = records.find((row) => row.status === "pending") ?? null;
    if (pending) return { kind: "ready", records, pending, quote: null };

    message = "환불 견적을 불러오지 못했습니다.";
    const { data: quote, error: quoteError } = await db
      .rpc("get_point_charge_refund_quote", { p_order_id: order.id })
      .single<RefundQuote>();
    if (quoteError || !quote) return { kind: "unavailable", message, records };
    return { kind: "ready", records, pending: null, quote };
  } catch {
    return { kind: "unavailable", message, records: history };
  }
}
