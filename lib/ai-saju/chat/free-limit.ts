// 방의 무료 질문 사용 여부가 주 기준이고, IP는 24시간 보조 한도다.

import "server-only";

import { createHash } from "node:crypto";
import { headers } from "next/headers";
import {
  clientKeyFromHeaders,
  hashChatFreeClientKey,
} from "@/lib/ai-saju/lookup-limit";
import { createAdminClient } from "@/lib/supabase/admin";

export const FREE_QUESTION_DAILY_LIMIT = 20;

const attemptTable = "saju_chat_free_attempts";
const dayMs = 24 * 60 * 60 * 1000;
const hashPattern = /^[0-9a-f]{64}$/;

export type ChatFreeGate =
  | { ok: true; clientKeyHash: string | null }
  | { ok: false; error: "free_limit"; retryAt: string }
  | { ok: false; error: "unavailable" };

function errorCode(error: unknown) {
  if (!error || typeof error !== "object" || !("code" in error)) {
    return "unknown";
  }
  const code = error.code;
  if (typeof code !== "string" || !/^[A-Za-z0-9_]{1,40}$/.test(code)) {
    return "unknown";
  }
  return code;
}

function logLimit(code: string) {
  const safe = /^[A-Za-z0-9_]{1,40}$/.test(code) ? code : "unknown";
  console.error(safe);
}

async function readChatFreeClientHash(): Promise<string | null> {
  try {
    const headerStore = await headers();
    const raw = clientKeyFromHeaders(headerStore);
    if (raw === "unknown") {
      logLimit("chat_free_limit_no_key");
      return null;
    }
    const hash = hashChatFreeClientKey(raw);
    if (hash == null) return null;
    if (!hashPattern.test(hash)) {
      logLimit("chat_free_limit_no_key");
      return null;
    }
    return hash;
  } catch {
    logLimit("chat_free_limit_no_key");
    return null;
  }
}

async function readRecentAttempts(hash: string, now: Date) {
  try {
    const since = new Date(now.getTime() - dayMs).toISOString();
    const { data, error } = await createAdminClient()
      .from(attemptTable)
      .select("created_at")
      .eq("client_key_hash", hash)
      .gt("created_at", since)
      .order("created_at", { ascending: true })
      .limit(FREE_QUESTION_DAILY_LIMIT);
    if (error) {
      logLimit(errorCode(error));
      return null;
    }
    if (!Array.isArray(data)) {
      logLimit("free_count");
      return null;
    }
    return data;
  } catch (error) {
    logLimit(errorCode(error));
    return null;
  }
}

export async function allowChatFreeQuestion(
  now: Date = new Date(),
): Promise<ChatFreeGate> {
  const clientKeyHash = await readChatFreeClientHash();
  if (!clientKeyHash) return { ok: true, clientKeyHash: null };
  const attempts = await readRecentAttempts(clientKeyHash, now);
  if (attempts == null) return { ok: false, error: "unavailable" };
  if (attempts.length >= FREE_QUESTION_DAILY_LIMIT) {
    const oldest = Date.parse(attempts[0]?.created_at);
    if (!Number.isFinite(oldest)) {
      logLimit("free_count");
      return { ok: false, error: "unavailable" };
    }
    return {
      ok: false,
      error: "free_limit",
      retryAt: new Date(oldest + dayMs).toISOString(),
    };
  }
  return { ok: true, clientKeyHash };
}

export async function recordChatFreeAttempt(
  owner:
    { kind: "member"; userId: string } | { kind: "guest"; guestHash: string },
  clientKeyHash: string | null,
  now: Date = new Date(),
): Promise<void> {
  try {
    const ownerKey =
      owner.kind === "member"
        ? `member:${owner.userId}`
        : `guest:${owner.guestHash}`;
    const ownerHash = createHash("sha256")
      .update(`chat-free:${ownerKey}`)
      .digest("hex");
    const hashes = clientKeyHash ? [ownerHash, clientKeyHash] : [ownerHash];
    const createdAt = now.toISOString();
    const inserted = await createAdminClient()
      .from(attemptTable)
      .insert(
        hashes.map((hash) => ({
          client_key_hash: hash,
          created_at: createdAt,
        })),
      );
    if (inserted.error) logLimit(errorCode(inserted.error));
  } catch (error) {
    logLimit(errorCode(error));
  }
}
