// 한국 표준시는 UTC+9이다. 월 범위와 비용 단위는 usage-log.ts와 같은 계산이다.

const seoulOffsetMs = 9 * 60 * 60 * 1000;
const microPerUsd = 1_000_000;
const defaultMonthlyLimitUsd = 50;

const kindOrder = ["report", "chat", "eval"] as const;

export type AiUsageKind = (typeof kindOrder)[number];

export const aiUsageKindLabels: Record<AiUsageKind, string> = {
  report: "결과지",
  chat: "대화",
  eval: "평가",
};

export type MonthUsageRow = {
  kind: string;
  ok: boolean;
  cost_usd: unknown;
  created_at: string;
};

export type RecentUsageRow = MonthUsageRow & {
  id: number | string;
  order_id: string | null;
  provider: string;
  model: string;
  error_code: string | null;
  input_tokens: number;
  output_tokens: number;
  latency_ms: number;
  prompt_version: string | null;
};

export type AiUsageKindTotal = {
  kind: AiUsageKind;
  calls: number;
  success: number;
  failure: number;
  costUsd: number;
};

export type AiUsageDayTotal = {
  date: string;
  calls: number;
  costUsd: number;
};

export type MonthUsageTotals = {
  monthLabel: string;
  costUsd: number;
  limitUsd: number;
  limitReached: boolean;
  missingCostCount: number;
  byKind: AiUsageKindTotal[];
  byDay: AiUsageDayTotal[];
};

export type AiUsageRecentCall = {
  id: string;
  atLabel: string;
  kind: AiUsageKind;
  kindLabel: string;
  provider: string;
  model: string;
  ok: boolean;
  errorCode: string | null;
  inputTokens: number;
  outputTokens: number;
  costUsd: number | null;
  costLabel: string;
  latencySeconds: string;
  promptVersion: string | null;
  orderId: string | null;
  orderNo: string | null;
};

export type AiUsageSummary = MonthUsageTotals & {
  barPercent: number;
  recent: AiUsageRecentCall[];
};

const orderIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseMonthlyLimitUsd(raw: string | undefined): number {
  const text = raw?.trim() ?? "";
  if (!/^\d+(\.\d+)?$/.test(text)) return defaultMonthlyLimitUsd;
  const parsed = Number(text);
  if (!Number.isFinite(parsed)) return defaultMonthlyLimitUsd;
  return parsed;
}

export function costMicro(value: unknown): number {
  if (value == null) return 0;
  const text =
    typeof value === "number" ? value.toFixed(6) : String(value).trim();
  const matched = /^(\d+)(?:\.(\d+))?$/.exec(text);
  if (!matched) throw new Error("ai_usage_cost");
  const whole = Number(matched[1]);
  const fraction = Number((matched[2] ?? "").padEnd(6, "0").slice(0, 6));
  if (!Number.isSafeInteger(whole) || !Number.isSafeInteger(fraction)) {
    throw new Error("ai_usage_cost");
  }
  return whole * microPerUsd + fraction;
}

export function usdFromMicro(micro: number): number {
  return micro / microPerUsd;
}

export function monthlyLimitReached(
  spentMicro: number,
  limitUsd: number,
): boolean {
  return spentMicro >= costMicro(limitUsd.toFixed(6));
}

export function usageBarPercent(costUsd: number, limitUsd: number): number {
  const spent = costMicro(costUsd.toFixed(6));
  const limit = costMicro(limitUsd.toFixed(6));
  if (limit <= 0) return spent > 0 ? 100 : 0;
  const hundredths = Number((BigInt(spent) * BigInt(10_000)) / BigInt(limit));
  return Math.min(100, hundredths / 100);
}

export function formatUsd(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const micro = costMicro(value.toFixed(6));
  const whole = Math.trunc(micro / microPerUsd);
  const fraction = String(micro % microPerUsd)
    .padStart(6, "0")
    .replace(/0+$/, "")
    .padEnd(2, "0");
  return `$${whole}.${fraction}`;
}

export function formatLatencySeconds(latencyMs: number): string {
  const whole = Math.trunc(latencyMs / 1000);
  const fraction = String(latencyMs % 1000)
    .padStart(3, "0")
    .replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : String(whole);
}

export function seoulMonthRange(now: Date): { start: string; end: string } {
  const startMs = seoulMonthStartMs(now);
  const shifted = new Date(startMs + seoulOffsetMs);
  const endMs =
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, 1) -
    seoulOffsetMs;
  return {
    start: new Date(startMs).toISOString(),
    end: new Date(endMs).toISOString(),
  };
}

export function formatSeoulDateTime(iso: string): string {
  const shifted = shiftSeoul(iso);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${shifted.year}-${pad(shifted.month)}-${pad(shifted.day)} ${pad(shifted.hour)}:${pad(shifted.minute)}:${pad(shifted.second)}`;
}

export function summarizeMonth(
  rows: readonly MonthUsageRow[],
  now: Date,
  limitUsd: number,
): MonthUsageTotals {
  const range = seoulMonthRange(now);
  const startMs = Date.parse(range.start);
  const endMs = Date.parse(range.end);
  const kinds = new Map<
    AiUsageKind,
    { calls: number; success: number; failure: number; micro: number }
  >();
  for (const kind of kindOrder) {
    kinds.set(kind, { calls: 0, success: 0, failure: 0, micro: 0 });
  }
  const days = new Map<string, { calls: number; micro: number }>();
  let total = 0;
  let missingCostCount = 0;
  for (const row of rows) {
    const at = Date.parse(row.created_at);
    if (!Number.isFinite(at) || at < startMs || at >= endMs) continue;
    const kind = asKind(row.kind);
    if (typeof row.ok !== "boolean") throw new Error("ai_usage_row");
    const micro = costMicro(row.cost_usd);
    if (!Number.isSafeInteger(total + micro)) throw new Error("ai_usage_cost");
    total += micro;
    if (row.cost_usd == null) missingCostCount += 1;
    const bucket = kinds.get(kind);
    if (!bucket) throw new Error("ai_usage_row");
    bucket.calls += 1;
    if (row.ok) bucket.success += 1;
    else bucket.failure += 1;
    bucket.micro += micro;
    const date = seoulDateKey(at);
    const day = days.get(date) ?? { calls: 0, micro: 0 };
    day.calls += 1;
    day.micro += micro;
    days.set(date, day);
  }
  return {
    monthLabel: seoulMonthLabel(now),
    costUsd: usdFromMicro(total),
    limitUsd,
    limitReached: monthlyLimitReached(total, limitUsd),
    missingCostCount,
    byKind: kindOrder.map((kind) => {
      const bucket = kinds.get(kind);
      if (!bucket) throw new Error("ai_usage_row");
      return {
        kind,
        calls: bucket.calls,
        success: bucket.success,
        failure: bucket.failure,
        costUsd: usdFromMicro(bucket.micro),
      };
    }),
    byDay: [...days.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([date, day]) => ({
        date,
        calls: day.calls,
        costUsd: usdFromMicro(day.micro),
      })),
  };
}

export function presentRecent(
  rows: readonly RecentUsageRow[],
  orderNos: Readonly<Record<string, string>>,
): AiUsageRecentCall[] {
  return rows.map((row) => {
    const kind = asKind(row.kind);
    if (typeof row.ok !== "boolean") throw new Error("ai_usage_row");
    if (
      !Number.isSafeInteger(row.input_tokens) ||
      row.input_tokens < 0 ||
      !Number.isSafeInteger(row.output_tokens) ||
      row.output_tokens < 0 ||
      !Number.isSafeInteger(row.latency_ms) ||
      row.latency_ms < 0
    ) {
      throw new Error("ai_usage_row");
    }
    const orderId =
      typeof row.order_id === "string" && orderIdPattern.test(row.order_id)
        ? row.order_id
        : null;
    const orderNo = orderId ? (orderNos[orderId] ?? null) : null;
    const costUsd =
      row.cost_usd == null ? null : usdFromMicro(costMicro(row.cost_usd));
    return {
      id: String(row.id),
      atLabel: formatSeoulDateTime(row.created_at),
      kind,
      kindLabel: aiUsageKindLabels[kind],
      provider: row.provider,
      model: row.model,
      ok: row.ok,
      errorCode: row.ok ? null : row.error_code,
      inputTokens: row.input_tokens,
      outputTokens: row.output_tokens,
      costUsd,
      costLabel: formatUsd(costUsd),
      latencySeconds: formatLatencySeconds(row.latency_ms),
      promptVersion: row.prompt_version,
      orderId,
      orderNo,
    };
  });
}

function seoulMonthStartMs(now: Date): number {
  const shifted = new Date(now.getTime() + seoulOffsetMs);
  return (
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), 1) - seoulOffsetMs
  );
}

function seoulMonthLabel(now: Date): string {
  const shifted = new Date(now.getTime() + seoulOffsetMs);
  return `${shifted.getUTCFullYear()}년 ${shifted.getUTCMonth() + 1}월`;
}

function shiftSeoul(iso: string) {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) throw new Error("ai_usage_row");
  const shifted = new Date(at + seoulOffsetMs);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
  };
}

function seoulDateKey(at: number): string {
  const shifted = new Date(at + seoulOffsetMs);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
}

function asKind(value: string): AiUsageKind {
  if (value === "report" || value === "chat" || value === "eval") return value;
  throw new Error("ai_usage_row");
}
