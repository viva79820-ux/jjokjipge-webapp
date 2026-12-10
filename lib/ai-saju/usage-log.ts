import "server-only";

import type { AiJsonResult } from "@/lib/ai";
import { createAdminClient } from "@/lib/supabase/admin";

const defaultMonthlyLimitUsd = 50;
const seoulOffsetMs = 9 * 60 * 60 * 1000;
const pageSize = 1000;
const microPerUsd = 1_000_000;
const maxErrorCodeLength = 40;

type UsageEntry = {
  kind: "report" | "chat" | "eval";
  orderId?: string | null;
  result: AiJsonResult<unknown>;
  promptVersion?: string | null;
};

type UsageInsert = {
  kind: UsageEntry["kind"];
  order_id: string | null;
  provider: "gemini" | "openai" | "mock";
  model: string;
  ok: boolean;
  error_code: string | null;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number | null;
  latency_ms: number;
  prompt_version: string | null;
};

function safeCode(value: unknown): string {
  if (!value || typeof value !== "object" || !("code" in value)) {
    return "unknown";
  }
  const code = value.code;
  if (typeof code !== "string" || !/^[A-Za-z0-9_]{1,40}$/.test(code)) {
    return "unknown";
  }
  return code;
}

function storedModel(model: string): string {
  return model === "" ? "unknown" : model;
}

function storedErrorCode(
  result: Extract<AiJsonResult<unknown>, { ok: false }>,
): string {
  const details = result.openAiHttpError;
  if (!details) return result.error;

  const prefix = `oa:${details.status}`;
  const remaining = maxErrorCodeLength - prefix.length - 1;
  const code = [details.code, details.type].find(
    (value) => value && value.length <= remaining,
  );
  if (!code) return prefix;

  const base = `${prefix}:${code}`;
  const withParam = `${base}:${details.param}`;
  return details.param && withParam.length <= maxErrorCodeLength
    ? withParam
    : base;
}

function toRow(entry: UsageEntry): UsageInsert {
  const shared = {
    kind: entry.kind,
    order_id: entry.orderId ?? null,
    provider: entry.result.provider,
    model: storedModel(entry.result.model),
    latency_ms: entry.result.latencyMs,
    prompt_version: entry.promptVersion ?? null,
  };
  if (entry.result.ok) {
    return {
      ...shared,
      ok: true,
      error_code: null,
      input_tokens: entry.result.usage.inputTokens,
      output_tokens: entry.result.usage.outputTokens,
      cost_usd: entry.result.usage.costUsd,
    };
  }
  return {
    ...shared,
    ok: false,
    error_code: storedErrorCode(entry.result),
    input_tokens: 0,
    output_tokens: 0,
    cost_usd: null,
  };
}

function seoulMonthStartMs(now: Date): number {
  const shifted = new Date(now.getTime() + seoulOffsetMs);
  return (
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), 1) - seoulOffsetMs
  );
}

function seoulMonthRange(now: Date): { start: string; end: string } {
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

function costToMicro(value: unknown): number {
  if (value == null) return 0;
  const text =
    typeof value === "number" ? value.toFixed(6) : String(value).trim();
  const matched = /^(\d+)(?:\.(\d+))?$/.exec(text);
  if (!matched) {
    throw Object.assign(new Error("ai_usage_log_read_failed"), {
      code: "invalid_cost",
    });
  }
  const whole = Number(matched[1]);
  const fraction = Number((matched[2] ?? "").padEnd(6, "0").slice(0, 6));
  if (!Number.isSafeInteger(whole) || !Number.isSafeInteger(fraction)) {
    throw Object.assign(new Error("ai_usage_log_read_failed"), {
      code: "invalid_cost",
    });
  }
  return whole * microPerUsd + fraction;
}

function readMonthlyLimitUsd(): number {
  const raw = process.env.AI_MONTHLY_LIMIT_USD?.trim() ?? "";
  if (!/^\d+(\.\d+)?$/.test(raw)) return defaultMonthlyLimitUsd;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return defaultMonthlyLimitUsd;
  return parsed;
}

async function readMonthlyCostMicro(now: Date): Promise<number> {
  const range = seoulMonthRange(now);
  const db = createAdminClient();
  let total = 0;
  let offset = 0;
  let done = false;
  while (!done) {
    const { data, error } = await db
      .from("ai_usage_log")
      .select("cost_usd")
      .gte("created_at", range.start)
      .lt("created_at", range.end)
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) {
      throw Object.assign(new Error("ai_usage_log_read_failed"), {
        code: safeCode(error),
      });
    }
    const rows = data ?? [];
    for (const row of rows) {
      total += costToMicro(row.cost_usd);
    }
    if (rows.length < pageSize) done = true;
    else offset += rows.length;
  }
  return total;
}

export async function recordAiUsage(entry: UsageEntry): Promise<void> {
  try {
    const { error } = await createAdminClient()
      .from("ai_usage_log")
      .insert(toRow(entry));
    if (error) console.error("ai_usage_log", { code: safeCode(error) });
  } catch (error) {
    console.error("ai_usage_log", { code: safeCode(error) });
  }
}

export async function getMonthlyCostUsd(now = new Date()): Promise<number> {
  const micro = await readMonthlyCostMicro(now);
  return micro / microPerUsd;
}

export async function isMonthlyLimitReached(
  now = new Date(),
  onReadError?: (code: string) => void,
): Promise<boolean> {
  try {
    const spent = await readMonthlyCostMicro(now);
    return spent >= costToMicro(readMonthlyLimitUsd().toFixed(6));
  } catch (error) {
    onReadError?.(safeCode(error));
    return true;
  }
}
