import "server-only";

import { createClient } from "@/lib/supabase/server";
import { requireAdmin } from "./auth";

export const pointChargesPath = "/admin/point-charges";
export const pointChargeStatuses = {
  pending: "입금 대기",
  paid: "충전 완료",
  cancelled: "취소",
} as const;

type PointChargeStatus = keyof typeof pointChargeStatuses;
type StatusFilter = PointChargeStatus | "all";

export type PointCharge = {
  id: string;
  order_no: string;
  user_id: string | null;
  amount: number;
  bonus_percent: number;
  bonus_points: number;
  payment_status: PointChargeStatus;
  depositor_name: string;
  deposit_due_at: string;
  paid_at: string | null;
  cancelled_at: string | null;
  created_at: string;
};

const pageSize = 20;

export function pointChargesUrl(status: StatusFilter, page = 1) {
  const search = new URLSearchParams();
  if (status !== "pending") search.set("status", status);
  if (page > 1) search.set("page", String(page));
  return search.size ? `${pointChargesPath}?${search}` : pointChargesPath;
}

export async function listPointCharges(search: {
  status?: string | string[];
  page?: string | string[];
}) {
  if (!(await requireAdmin())) return { kind: "denied" } as const;

  const status =
    search.status === "all" ||
    search.status === "paid" ||
    search.status === "cancelled"
      ? search.status
      : "pending";
  const page =
    typeof search.page === "string" && /^[1-9]\d{0,6}$/.test(search.page)
      ? Number(search.page)
      : 1;
  const start = (page - 1) * pageSize;
  const db = await createClient();
  const query = db
    .from("point_charge_orders")
    .select(
      "id,order_no,user_id,amount,bonus_percent,bonus_points,payment_status,depositor_name,deposit_due_at,paid_at,cancelled_at,created_at",
    )
    .eq("payment_method", "bank_transfer")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(start, start + pageSize);
  if (status !== "all") query.eq("payment_status", status);

  const { data, error } = await query.returns<PointCharge[]>();
  if (error || !data) return { kind: "error", status } as const;

  return {
    kind: "ready",
    status,
    page,
    orders: data.slice(0, pageSize),
    hasNext: data.length > pageSize,
  } as const;
}
