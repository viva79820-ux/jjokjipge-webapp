import "server-only";

import { isPointsEnabled } from "@/lib/points/feature";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const chargeAmounts = [10_000, 30_000, 50_000, 100_000] as const;
type PointChargeAmount = (typeof chargeAmounts)[number];

export type PointChargeOption = {
  amount: PointChargeAmount;
  bonusPoints: number;
};

export type PointChargeReceipt = {
  orderNo: string;
  amount: number;
  depositorName: string;
  dueAtLabel: string;
};

export type PointChargeOrder = PointChargeReceipt & {
  id: string;
  bonusPoints: number;
  status: "pending" | "paid" | "cancelled";
  createdAtLabel: string;
  paidAtLabel: string | null;
  overdue: boolean;
};

type OrderRow = {
  id: string;
  order_no: string;
  amount: number;
  bonus_points: number;
  payment_status: PointChargeOrder["status"];
  depositor_name: string;
  deposit_due_at: string;
  paid_at: string | null;
  created_at: string;
};

const seoulTime = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "long",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function formatPointChargeTime(value: string) {
  return seoulTime.format(new Date(value));
}

export function isPointChargeEnabled() {
  return isPointsEnabled() && process.env.POINT_CHARGE_ENABLED === "1";
}

export function isPointChargeAmount(
  value: unknown,
): value is PointChargeAmount {
  return chargeAmounts.some((amount) => value === amount);
}

export async function getPointChargeOptions(): Promise<
  PointChargeOption[] | null
> {
  try {
    const { data, error } = await createAdminClient()
      .rpc("get_point_settings")
      .single();
    if (error || !data) return null;

    const settings = data as Record<string, unknown>;
    const options: PointChargeOption[] = [];
    for (const amount of chargeAmounts) {
      const percent = settings[`bonus_percent_${amount}`];
      if (
        typeof percent !== "number" ||
        !Number.isInteger(percent) ||
        percent < 0 ||
        percent > 30
      ) {
        return null;
      }
      options.push({ amount, bonusPoints: (amount * percent) / 100 });
    }
    return options;
  } catch {
    return null;
  }
}

export async function getPointChargeOrders(
  userId: string,
): Promise<PointChargeOrder[] | null> {
  try {
    // 관리자 세션도 회원 화면에서는 자기 주문만 읽는다.
    const db = await createClient();
    const { data, error } = await db
      .from("point_charge_orders")
      .select(
        "id,order_no,amount,bonus_points,payment_status,depositor_name,deposit_due_at,paid_at,created_at",
      )
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(10)
      .overrideTypes<OrderRow[], { merge: false }>();
    if (error || !data) return null;

    const now = Date.now();
    return data.map((row) => ({
      id: row.id,
      orderNo: row.order_no,
      amount: row.amount,
      bonusPoints: row.bonus_points,
      status: row.payment_status,
      depositorName: row.depositor_name,
      dueAtLabel: formatPointChargeTime(row.deposit_due_at),
      createdAtLabel: formatPointChargeTime(row.created_at),
      paidAtLabel: row.paid_at ? formatPointChargeTime(row.paid_at) : null,
      overdue:
        row.payment_status === "pending" &&
        Date.parse(row.deposit_due_at) <= now,
    }));
  } catch {
    return null;
  }
}
