import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "./auth";

const sources = [
  {
    kind: "report",
    table: "saju_orders",
    columns: "displayNo:order_no,orderNo:payment_id,amount",
    statusColumn: "payment_status",
    pending: "pending",
  },
  {
    kind: "pass",
    table: "saju_chat_orders",
    columns: "displayNo:id,orderNo:payment_id,amount",
    statusColumn: "payment_status",
    pending: "pending",
  },
  {
    kind: "shop",
    table: "orders",
    columns: "displayNo:order_no,orderNo:kcp_order_no,amount:total",
    statusColumn: "status",
    pending: "pending_payment",
  },
  {
    kind: "booking",
    table: "reservations",
    columns: "displayNo:reservation_no,orderNo:kcp_order_no,amount:price",
    statusColumn: "status",
    pending: "pending_payment",
  },
] as const;

const paymentMethods = ["kcp_test", "kcp_live"] as const;
const staleAfterMs = 10 * 60 * 1000;
const batchSize = 1000;

type KcpCheckFields = {
  id: string;
  displayNo: string;
  orderNo: string;
  amount: number;
  paymentMethod: (typeof paymentMethods)[number];
  approvalStartedAt: string;
};

export type KcpCheck = KcpCheckFields & {
  kind: (typeof sources)[number]["kind"];
};

export async function getKcpChecks(): Promise<KcpCheck[] | null> {
  if (!(await requireAdmin())) return null;

  const db = createAdminClient();
  const cutoff = new Date(Date.now() - staleAfterMs).toISOString();
  const matches = await Promise.all(
    sources.map(async ({ kind, table, columns, statusColumn, pending }) => {
      const rows: KcpCheck[] = [];
      // Fetch beyond the default PostgREST row limit so the count stays complete.
      for (let offset = 0; ; offset += batchSize) {
        const { data, error } = await db
          .from(table)
          .select(
            `id,${columns},paymentMethod:payment_method,approvalStartedAt:kcp_approval_started_at`,
          )
          .in("payment_method", paymentMethods)
          .eq(statusColumn, pending)
          .is("kcp_tno", null)
          .lte("kcp_approval_started_at", cutoff)
          .order("kcp_approval_started_at", { ascending: true })
          .order("id", { ascending: true })
          .range(offset, offset + batchSize - 1)
          .returns<KcpCheckFields[]>();
        if (error || !data) {
          throw new Error("카드 결제 확인 목록을 불러오지 못했습니다.");
        }
        for (const row of data) {
          rows.push({
            kind,
            id: row.id,
            displayNo: row.displayNo,
            orderNo: row.orderNo,
            amount: row.amount,
            paymentMethod: row.paymentMethod,
            approvalStartedAt: row.approvalStartedAt,
          });
        }
        if (data.length < batchSize) return rows;
      }
    }),
  );
  return matches
    .flat()
    .sort(
      (a, b) =>
        Date.parse(a.approvalStartedAt) - Date.parse(b.approvalStartedAt),
    );
}
