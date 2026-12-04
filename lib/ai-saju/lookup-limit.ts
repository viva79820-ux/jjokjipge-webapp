import "server-only";

import { createHmac } from "node:crypto";

import { createAdminClient } from "@/lib/supabase/admin";

export const LOOKUP_WINDOW_MINUTES = 10;
export const LOOKUP_MAX_FAILURES = 5;

const attemptTable = "saju_lookup_attempts";
const minuteMs = 60 * 1000;
const dayMs = 24 * 60 * minuteMs;

function lookupErrorCode(error: unknown) {
  if (
    error &&
    typeof error === "object" &&
    "code" in error &&
    typeof error.code === "string" &&
    /^[0-9A-Z]{5}$/.test(error.code)
  ) {
    return error.code;
  }
  return "UNKNOWN";
}

function firstHeaderValue(headers: Headers, name: string) {
  const value = headers.get(name);
  if (!value) return "";
  return value.split(",")[0]?.trim() ?? "";
}

export function clientKeyFromHeaders(headers: Headers): string {
  const forwarded = firstHeaderValue(headers, "x-forwarded-for");
  if (forwarded !== "") return forwarded;
  const realIp = firstHeaderValue(headers, "x-real-ip");
  if (realIp !== "") return realIp;
  return "unknown";
}

function clientKeySecret() {
  const value = process.env.SAJU_ACCESS_SECRET;
  if (typeof value === "string" && value.trim() !== "") return value;
  console.error("client_key_secret_missing");
  return null;
}

// 예전 SHA-256 행이 saju_lookup_attempts에 남아도 10분 창이라 곧 사라진다.
export function hashClientKey(raw: string): string | null {
  const secret = clientKeySecret();
  if (!secret) return null;
  const key = createHmac("sha256", secret).update("client-key").digest();
  return createHmac("sha256", key).update(raw).digest("hex");
}

export function hashChatFreeClientKey(raw: string): string | null {
  return hashClientKey(`chat-free:${raw}`);
}

function isoBefore(now: Date, milliseconds: number) {
  return new Date(now.getTime() - milliseconds).toISOString();
}

export async function isLookupLocked(
  hash: string | null,
  now: Date = new Date(),
): Promise<boolean> {
  if (hash == null) return false;
  try {
    const { count, error } = await createAdminClient()
      .from(attemptTable)
      .select("id", { count: "exact", head: true })
      .eq("client_key_hash", hash)
      .gte("created_at", isoBefore(now, LOOKUP_WINDOW_MINUTES * minuteMs));
    if (error) {
      console.error(lookupErrorCode(error));
      return false;
    }
    return (count ?? 0) >= LOOKUP_MAX_FAILURES;
  } catch (error) {
    console.error(lookupErrorCode(error));
    return false;
  }
}

export async function remainingLookupAttempts(
  hash: string | null,
  now: Date = new Date(),
): Promise<number> {
  if (hash == null) return LOOKUP_MAX_FAILURES;
  try {
    const { count, error } = await createAdminClient()
      .from(attemptTable)
      .select("id", { count: "exact", head: true })
      .eq("client_key_hash", hash)
      .gte("created_at", isoBefore(now, LOOKUP_WINDOW_MINUTES * minuteMs));
    if (error) {
      console.error(lookupErrorCode(error));
      return LOOKUP_MAX_FAILURES;
    }
    const used = count ?? 0;
    if (!Number.isSafeInteger(used) || used < 0) return LOOKUP_MAX_FAILURES;
    const remaining = LOOKUP_MAX_FAILURES - used;
    if (remaining < 0) return 0;
    if (remaining > LOOKUP_MAX_FAILURES) return LOOKUP_MAX_FAILURES;
    return remaining;
  } catch (error) {
    console.error(lookupErrorCode(error));
    return LOOKUP_MAX_FAILURES;
  }
}

export async function recordLookupFailure(
  hash: string | null,
  now: Date = new Date(),
): Promise<void> {
  if (hash == null) return;
  try {
    const db = createAdminClient();
    const inserted = await db.from(attemptTable).insert({
      client_key_hash: hash,
      created_at: now.toISOString(),
    });
    if (inserted.error) {
      console.error(lookupErrorCode(inserted.error));
      return;
    }
    const removed = await db
      .from(attemptTable)
      .delete()
      .eq("client_key_hash", hash)
      .lt("created_at", isoBefore(now, dayMs));
    if (removed.error) console.error(lookupErrorCode(removed.error));
  } catch (error) {
    console.error(lookupErrorCode(error));
  }
}

export async function clearLookupFailures(hash: string | null): Promise<void> {
  if (hash == null) return;
  try {
    const { error } = await createAdminClient()
      .from(attemptTable)
      .delete()
      .eq("client_key_hash", hash);
    if (error) console.error(lookupErrorCode(error));
  } catch (error) {
    console.error(lookupErrorCode(error));
  }
}
