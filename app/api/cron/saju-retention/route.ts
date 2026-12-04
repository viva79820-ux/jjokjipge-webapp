import { NextResponse } from "next/server";
import { authorizationMatches } from "@/lib/reservations/cron-auth";
import { createAdminClient } from "@/lib/supabase/admin";

const reportCountKeys = [
  "lookup_attempts_deleted",
  "unpaid_orders_deleted",
  "personal_purged",
  "old_orders_deleted",
] as const;

const chatCountKeys = [
  "chat_threads_deleted",
  "unpaid_passes_deleted",
  "old_passes_deleted",
  "free_attempts_deleted",
] as const;

type ReportCounts = Record<(typeof reportCountKeys)[number], number>;
type ChatCounts = Record<(typeof chatCountKeys)[number], number>;
type AdminClient = ReturnType<typeof createAdminClient>;

function quiet(status: number) {
  return new NextResponse(null, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function safeCode(error: unknown) {
  if (!error || typeof error !== "object" || !("code" in error)) {
    return "failed";
  }
  const code = error.code;
  return typeof code === "string" && /^[A-Za-z0-9_]{1,40}$/.test(code)
    ? code
    : "failed";
}

function logFailure(error: unknown) {
  console.error("saju_retention_purge_failed", safeCode(error));
}

function logChatFailure(reportCounts: ReportCounts) {
  console.info("saju_retention_purge", reportCounts);
  console.error("saju_retention_purge_failed", "chat_purge_failed");
}

function chatFailed(reportCounts: ReportCounts) {
  logChatFailure(reportCounts);
  return NextResponse.json(
    { code: "chat_purge_failed" },
    {
      status: 500,
      headers: { "Cache-Control": "no-store" },
    },
  );
}

function readCounts<Key extends string>(
  value: unknown,
  keys: readonly Key[],
): Record<Key, number> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const counts = {} as Record<Key, number>;
  for (const key of keys) {
    const item = record[key];
    if (typeof item !== "number" || !Number.isSafeInteger(item) || item < 0) {
      return null;
    }
    counts[key] = item;
  }
  return counts;
}

async function readChatCounts(admin: AdminClient): Promise<ChatCounts | null> {
  try {
    const { data, error } = await admin.rpc("purge_saju_chat_retention");
    if (error) return null;
    return readCounts(data, chatCountKeys);
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  if (
    !authorizationMatches(
      request.headers.get("authorization"),
      process.env.CRON_SECRET,
    )
  ) {
    return quiet(401);
  }
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc("purge_saju_retention");
    if (error) {
      logFailure(error);
      return quiet(500);
    }
    const reportCounts = readCounts(data, reportCountKeys);
    if (!reportCounts) {
      logFailure(null);
      return quiet(500);
    }
    const chatCounts = await readChatCounts(admin);
    if (!chatCounts) return chatFailed(reportCounts);
    const counts = { ...reportCounts, ...chatCounts };
    console.info("saju_retention_purge", counts);
    return NextResponse.json(counts, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    logFailure(error);
    return quiet(500);
  }
}
