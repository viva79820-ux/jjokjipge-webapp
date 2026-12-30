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
export type PointChargeSearch = {
  status?: string | string[];
  page?: string | string[];
  orderNo?: string | string[];
};

type PointCharge = {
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
  updated_at: string;
};

const pageSize = 20;

export function pointChargesUrl(status: StatusFilter, page = 1, orderNo = "") {
  const search = new URLSearchParams();
  if (status !== "pending") search.set("status", status);
  if (orderNo) search.set("orderNo", orderNo);
  if (page > 1) search.set("page", String(page));
  return search.size ? `${pointChargesPath}?${search}` : pointChargesPath;
}

export const pointChargeConfirmClosedMessage =
  "입금 기한이 72시간 넘게 지나 포인트를 줄 수 없습니다. 입금된 돈이 있으면 손님에게 돌려주고 주문을 취소해 주세요.";

const confirmGraceMs = 72 * 60 * 60 * 1000;

export function isPointChargePastDue(
  order: Pick<PointCharge, "payment_status" | "deposit_due_at">,
  now: number,
) {
  return (
    order.payment_status === "pending" &&
    Date.parse(order.deposit_due_at) <= now
  );
}

export function isPointChargeConfirmClosed(
  order: Pick<PointCharge, "payment_status" | "deposit_due_at">,
  now: number,
) {
  const due = Date.parse(order.deposit_due_at);
  return (
    order.payment_status === "pending" &&
    Number.isFinite(due) &&
    due + confirmGraceMs <= now
  );
}

export async function listPointCharges(search: PointChargeSearch) {
  if (!(await requireAdmin())) return { kind: "denied" } as const;

  const status =
    search.status === "all" ||
    search.status === "paid" ||
    search.status === "cancelled"
      ? search.status
      : "pending";
  const orderNo =
    typeof search.orderNo === "string"
      ? search.orderNo.trim().toUpperCase()
      : "";
  if (Array.isArray(search.orderNo) || !/^[P0-9-]{0,21}$/.test(orderNo)) {
    return {
      kind: "invalidSearch",
      status,
      orderNo: orderNo.slice(0, 21),
    } as const;
  }
  const page =
    typeof search.page === "string" && /^[1-9]\d{0,6}$/.test(search.page)
      ? Number(search.page)
      : 1;
  const start = (page - 1) * pageSize;
  const db = await createClient();
  const query = db
    .from("point_charge_orders")
    .select(
      "id,order_no,user_id,amount,bonus_percent,bonus_points,payment_status,depositor_name,deposit_due_at,paid_at,cancelled_at,created_at,updated_at",
    )
    .eq("payment_method", "bank_transfer")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(start, start + pageSize);
  if (status !== "all") query.eq("payment_status", status);
  if (orderNo) query.like("order_no", `%${orderNo}%`);

  const { data, error } = await query.returns<PointCharge[]>();
  if (error || !data) return { kind: "error", status, orderNo } as const;

  const orders = data.slice(0, pageSize);
  const memberIds = [
    ...new Set(orders.flatMap(({ user_id }) => (user_id ? [user_id] : []))),
  ];
  const names = new Map<string, string>();
  if (memberIds.length) {
    const { data: profiles, error: profileError } = await db
      .from("profiles")
      .select("id,name")
      .in("id", memberIds)
      .returns<{ id: string; name: string | null }[]>();
    if (profileError || !profiles)
      return { kind: "error", status, orderNo } as const;
    for (const profile of profiles) {
      if (profile.name) names.set(profile.id, profile.name);
    }
  }

  const now = Date.now();
  return {
    kind: "ready",
    status,
    page,
    orderNo,
    orders: orders.map((order) => ({
      ...order,
      pastDue: isPointChargePastDue(order, now),
      confirmClosed: isPointChargeConfirmClosed(order, now),
      memberName:
        order.user_id === null
          ? "탈퇴 회원"
          : names.get(order.user_id) || "이름 없음",
    })),
    hasNext: data.length > pageSize,
  } as const;
}
