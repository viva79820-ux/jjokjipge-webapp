// 대화 무료 질문을 같은 접속 기준 24시간에 5개까지 센다.
// 접속 키는 결과지 조회와 다른 해시이고, 로그에는 짧은 코드만 남긴다.

import "server-only";

import { headers } from "next/headers";
import {
  clientKeyFromHeaders,
  hashChatFreeClientKey,
} from "@/lib/ai-saju/lookup-limit";
import { createAdminClient } from "@/lib/supabase/admin";

export const FREE_QUESTION_DAILY_LIMIT = 5;

const attemptTable = "saju_chat_free_attempts";
const dayMs = 24 * 60 * 60 * 1000;
const hashPattern = /^[0-9a-f]{64}$/;

export type ChatFreeGate =
  | { ok: true; clientKeyHash: string | null }
  | { ok: false; error: "free_limit" | "unavailable" };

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

async function countRecentAttempts(
  hash: string,
  now: Date,
): Promise<number | null> {
  try {
    const since = new Date(now.getTime() - dayMs).toISOString();
    const { count, error } = await createAdminClient()
      .from(attemptTable)
      .select("id", { count: "exact", head: true })
      .eq("client_key_hash", hash)
      .gt("created_at", since);
    if (error) {
      logLimit(errorCode(error));
      return null;
    }
    if (
      typeof count !== "number" ||
      !Number.isSafeInteger(count) ||
      count < 0
    ) {
      logLimit("free_count");
      return null;
    }
    return count;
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
  const count = await countRecentAttempts(clientKeyHash, now);
  if (count == null) return { ok: false, error: "unavailable" };
  if (count >= FREE_QUESTION_DAILY_LIMIT) {
    return { ok: false, error: "free_limit" };
  }
  return { ok: true, clientKeyHash };
}

export async function recordChatFreeAttempt(
  hash: string,
  now: Date = new Date(),
): Promise<void> {
  try {
    const inserted = await createAdminClient().from(attemptTable).insert({
      client_key_hash: hash,
      created_at: now.toISOString(),
    });
    if (inserted.error) logLimit(errorCode(inserted.error));
  } catch (error) {
    logLimit(errorCode(error));
  }
}
