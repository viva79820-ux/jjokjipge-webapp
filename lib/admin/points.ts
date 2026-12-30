import "server-only";

import {
  isPointTransactionType,
  type PointTransactionType,
} from "@/lib/points/member";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { requireAdmin } from "./auth";

export const adminPointsPath = "/admin/points";
export const pointHistoryPageSize = 20;

export type PointMember = { id: string; name: string | null; email: string };

type PointSummary = {
  paid_balance: number;
  free_balance: number;
  expiring_amount: number;
  next_expires_at: string | null;
};

type PointTransaction = {
  id: string;
  type: PointTransactionType;
  paid_amount: number;
  free_amount: number;
  reason: string | null;
  created_at: string;
};

type PointDetails =
  | { status: "invalid" | "not_found" | "error" }
  | {
      status: "found";
      member: PointMember;
      summary: PointSummary;
      history: PointTransaction[];
      page: number;
      hasNext: boolean;
    };

export function isPointId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value,
    )
  );
}

export function adminPointMemberUrl(userId: string, page = 1) {
  return `${adminPointsPath}?member=${userId}${page > 1 ? `&page=${page}` : ""}`;
}

export async function getAdminPointDetails(
  userId: unknown,
  pageInput: unknown,
): Promise<PointDetails | null> {
  if (!(await requireAdmin())) return null;
  if (
    !isPointId(userId) ||
    (pageInput !== undefined &&
      (typeof pageInput !== "string" || !/^[1-9]\d{0,7}$/.test(pageInput)))
  ) {
    return { status: "invalid" };
  }
  const page = pageInput === undefined ? 1 : Number(pageInput);

  try {
    const session = await createClient();
    const db = createAdminClient();
    const [profile, accountUser] = await Promise.all([
      session.from("profiles").select("name").eq("id", userId).maybeSingle(),
      db.auth.admin.getUserById(userId),
    ]);
    if (
      profile.error ||
      (accountUser.error && accountUser.error.status !== 404)
    )
      return { status: "error" };
    const user = accountUser.data.user;
    if (!profile.data || !user?.email) return { status: "not_found" };

    const [summary, account] = await Promise.all([
      db.rpc("get_point_summary", { p_user_id: userId }).single<PointSummary>(),
      db
        .from("point_accounts")
        .select("id")
        .eq("user_id", userId)
        .maybeSingle(),
    ]);
    if (summary.error || !summary.data || account.error)
      return { status: "error" };

    const offset = (page - 1) * pointHistoryPageSize;
    let rows: PointTransaction[] = [];
    if (account.data) {
      const history = await db
        .from("point_transactions")
        .select("id,type,paid_amount,free_amount,reason,created_at")
        .eq("account_id", account.data.id)
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(offset, offset + pointHistoryPageSize)
        .returns<PointTransaction[]>();
      if (history.error || !history.data) return { status: "error" };
      rows = history.data;
    }

    const pageRows = rows.slice(0, pointHistoryPageSize);
    if (pageRows.some((row) => !isPointTransactionType(row.type))) {
      return { status: "error" };
    }

    return {
      status: "found",
      member: { id: userId, name: profile.data.name, email: user.email },
      summary: summary.data,
      history: pageRows.map((row) => ({
        ...row,
        reason:
          row.type === "spend" || row.type === "expire" ? null : row.reason,
      })),
      page,
      hasNext: rows.length > pointHistoryPageSize,
    };
  } catch {
    return { status: "error" };
  }
}
