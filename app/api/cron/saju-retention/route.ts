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

const emailSendRetentionMs = 24 * 60 * 60 * 1000;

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

function chatFailed() {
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

async function runPurge<Counts>(
  stage: string,
  purge: () => Promise<Counts | null>,
): Promise<Counts | null> {
  try {
    const counts = await purge();
    if (counts !== null) return counts;
    console.error("saju_retention_purge_failed", stage, "failed");
  } catch (error) {
    console.error("saju_retention_purge_failed", stage, safeCode(error));
  }
  return null;
}

function orderConsultCutoff(now: Date) {
  const seoulOffsetMs = 9 * 60 * 60 * 1000;
  const seoul = new Date(now.getTime() + seoulOffsetMs);
  const year = seoul.getUTCFullYear() - 1;
  const month = seoul.getUTCMonth();
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  seoul.setUTCFullYear(year, month, Math.min(seoul.getUTCDate(), lastDay));
  return new Date(seoul.getTime() - seoulOffsetMs).toISOString();
}

async function purgeEmailSends(admin: AdminClient, now: Date) {
  const { error } = await admin
    .from("saju_email_sends")
    .delete()
    .lt(
      "created_at",
      new Date(now.getTime() - emailSendRetentionMs).toISOString(),
    );
  if (error) throw error;
  return true;
}

async function purgeOrderConsultRequests(admin: AdminClient, now: Date) {
  const { data, error } = await admin.rpc("purge_order_consult_requests", {
    p_before: orderConsultCutoff(now),
  });
  if (error) throw error;
  if (typeof data === "number" && Number.isSafeInteger(data) && data >= 0) {
    return data;
  }
  return null;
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
  const now = new Date();
  let admin: AdminClient;
  try {
    admin = createAdminClient();
  } catch (error) {
    console.error(
      "saju_retention_purge_failed",
      "create_admin_client",
      safeCode(error),
    );
    return quiet(500);
  }

  const reportCounts = await runPurge("purge_saju_retention", async () => {
    const { data, error } = await admin.rpc("purge_saju_retention");
    if (error) throw error;
    return readCounts(data, reportCountKeys);
  });
  const chatCounts = reportCounts
    ? await runPurge("purge_saju_chat_retention", async () => {
        const { data, error } = await admin.rpc("purge_saju_chat_retention");
        if (error) throw error;
        return readCounts(data, chatCountKeys);
      })
    : null;
  const deleted = await runPurge("purge_order_consult_requests", () =>
    purgeOrderConsultRequests(admin, now),
  );
  const emailPurged = await runPurge("purge_saju_email_sends", () =>
    purgeEmailSends(admin, now),
  );

  const counts = { ...reportCounts, ...chatCounts };
  if (reportCounts || deleted !== null) {
    console.info(
      "saju_retention_purge",
      deleted === null
        ? counts
        : { ...counts, order_consult_requests_deleted: deleted },
    );
  }
  if (!reportCounts) return quiet(500);
  if (!chatCounts) return chatFailed();
  if (deleted === null) return quiet(500);
  if (emailPurged === null) return quiet(500);
  return NextResponse.json(counts, {
    headers: { "Cache-Control": "no-store" },
  });
}
