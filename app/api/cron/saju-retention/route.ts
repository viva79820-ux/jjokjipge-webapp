import { NextResponse } from "next/server";
import { authorizationMatches } from "@/lib/reservations/cron-auth";
import { createAdminClient } from "@/lib/supabase/admin";

const countKeys = [
  "lookup_attempts_deleted",
  "unpaid_orders_deleted",
  "personal_purged",
  "old_orders_deleted",
] as const;

type PurgeCounts = Record<(typeof countKeys)[number], number>;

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

function readCounts(value: unknown): PurgeCounts | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const counts = {} as PurgeCounts;
  for (const key of countKeys) {
    const item = record[key];
    if (typeof item !== "number" || !Number.isSafeInteger(item) || item < 0) {
      return null;
    }
    counts[key] = item;
  }
  return counts;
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
    const { data, error } = await createAdminClient().rpc(
      "purge_saju_retention",
    );
    if (error) {
      logFailure(error);
      return quiet(500);
    }
    const counts = readCounts(data);
    if (!counts) {
      logFailure(null);
      return quiet(500);
    }
    console.info("saju_retention_purge", counts);
    return NextResponse.json(counts, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    logFailure(error);
    return quiet(500);
  }
}
