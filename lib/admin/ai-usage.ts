import "server-only";

import {
  getMonthlyCostUsd,
  isMonthlyLimitReached,
} from "@/lib/ai-saju/usage-log";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "./auth";
import {
  parseMonthlyLimitUsd,
  presentRecent,
  seoulMonthRange,
  summarizeMonth,
  usageBarPercent,
  type AiUsageSummary,
  type MonthUsageRow,
  type RecentUsageRow,
} from "./ai-usage-rules";

export type { AiUsageSummary } from "./ai-usage-rules";

const pageSize = 1000;
const readError = "AI 사용량을 불러오지 못했습니다.";

type AdminDb = ReturnType<typeof createAdminClient>;

export async function getAiUsageSummary(
  now = new Date(),
): Promise<AiUsageSummary | null> {
  if (!(await requireAdmin())) return null;
  const db = createAdminClient();
  const range = seoulMonthRange(now);
  const monthRows = await readMonthRows(db, range);
  const recentRows = await readRecentRows(db);
  const orderNos = await readOrderNumbers(db, recentRows);
  let costUsd: number;
  try {
    costUsd = await getMonthlyCostUsd(now);
  } catch {
    throw new Error(readError);
  }
  const limitReached = await isMonthlyLimitReached(now);
  const limitUsd = parseMonthlyLimitUsd(process.env.AI_MONTHLY_LIMIT_USD);
  const totals = summarizeMonth(monthRows, now, limitUsd);
  return {
    monthLabel: totals.monthLabel,
    costUsd,
    limitUsd,
    limitReached,
    barPercent: usageBarPercent(costUsd, limitUsd),
    missingCostCount: totals.missingCostCount,
    byKind: totals.byKind,
    byDay: totals.byDay,
    recent: presentRecent(recentRows, orderNos),
  };
}

async function readMonthRows(
  db: AdminDb,
  range: { start: string; end: string },
): Promise<MonthUsageRow[]> {
  const rows: MonthUsageRow[] = [];
  let offset = 0;
  let done = false;
  while (!done) {
    const { data, error } = await db
      .from("ai_usage_log")
      .select("kind,ok,cost_usd,created_at")
      .gte("created_at", range.start)
      .lt("created_at", range.end)
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1)
      .returns<MonthUsageRow[]>();
    if (error) throw new Error(readError);
    const page = data ?? [];
    rows.push(...page);
    if (page.length < pageSize) done = true;
    else offset += page.length;
  }
  return rows;
}

async function readRecentRows(db: AdminDb): Promise<RecentUsageRow[]> {
  const { data, error } = await db
    .from("ai_usage_log")
    .select(
      "id,kind,order_id,provider,model,ok,error_code,input_tokens,output_tokens,cost_usd,latency_ms,prompt_version,created_at",
    )
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(20)
    .returns<RecentUsageRow[]>();
  if (error || !data) throw new Error(readError);
  return data;
}

async function readOrderNumbers(
  db: AdminDb,
  rows: readonly RecentUsageRow[],
): Promise<Record<string, string>> {
  const ids = [
    ...new Set(
      rows
        .map((row) => row.order_id)
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  ];
  if (!ids.length) return {};
  const { data, error } = await db
    .from("saju_orders")
    .select("id,order_no")
    .in("id", ids)
    .returns<{ id: string; order_no: string }[]>();
  if (error || !data) throw new Error(readError);
  const orderNos: Record<string, string> = {};
  for (const row of data) orderNos[row.id] = row.order_no;
  return orderNos;
}
