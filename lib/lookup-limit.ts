import "server-only";

import { isIP } from "node:net";
import { headers } from "next/headers";
import {
  clientKeyFromHeaders,
  hashClientKey,
  LOOKUP_MAX_FAILURES,
  LOOKUP_WINDOW_MINUTES,
} from "@/lib/ai-saju/lookup-limit";
import { createAdminClient } from "@/lib/supabase/admin";

export const lookupLimitedMessage = "잠시 후 다시 시도해 주세요.";

const attemptTable = "saju_lookup_attempts";
const maxAddressAttempts = 10;
const limited = { limited: true } as const;
const readFailed = { data: null, error: true } as const;

type LookupKind = "reservation" | "order" | "inquiry";
type ReadResult = { data: unknown; error: unknown };

export async function readWithLookupLimit<Result extends ReadResult>(
  kind: LookupKind,
  number: string,
  read: () => PromiseLike<Result>,
): Promise<Result | typeof readFailed | typeof limited> {
  try {
    const requestHeaders = await headers();
    // Prefer Vercel's own address when a proxy rewrites x-forwarded-for.
    const clientKey =
      requestHeaders.get("x-vercel-forwarded-for")?.trim() ||
      clientKeyFromHeaders(requestHeaders);
    const address = isIP(clientKey) ? clientKey : "unknown";
    const addressHash = hashClientKey(
      `guest-lookup:${kind}:address:${address}`,
    );
    if (!addressHash) return limited;
    const numberHash = hashClientKey(`guest-lookup:${kind}:number:${number}`);
    if (!numberHash) return limited;

    const db = createAdminClient();
    const countSince = new Date(
      Date.now() - LOOKUP_WINDOW_MINUTES * 60_000,
    ).toISOString();
    async function countAttempts(hash: string) {
      const { count, error } = await db
        .from(attemptTable)
        .select("id", { count: "exact", head: true })
        .eq("client_key_hash", hash)
        .gte("created_at", countSince);
      if (error || count === null || !Number.isSafeInteger(count) || count < 0)
        throw new Error("lookup_count_failed");
      return count;
    }

    const [addressCount, numberCount] = await Promise.all([
      countAttempts(addressHash),
      countAttempts(numberHash),
    ]);
    if (addressCount >= maxAddressAttempts) return limited;

    const trackNumber = numberCount < LOOKUP_MAX_FAILURES;
    const rows = [{ client_key_hash: addressHash }];
    if (trackNumber) rows.push({ client_key_hash: numberHash });
    const { data, error } = await db
      .from(attemptTable)
      .insert(rows)
      .select("id,client_key_hash");
    if (error || data?.length !== rows.length || !trackNumber) return limited;
    const numberAttempt = data.find(
      (row) => row.client_key_hash === numberHash,
    );
    if (!numberAttempt || !Number.isSafeInteger(numberAttempt.id))
      return limited;

    let mismatch = false;
    try {
      // Recount committed attempts before reading; parallel requests cannot all pass the first check.
      const [currentAddressCount, currentNumberCount] = await Promise.all([
        countAttempts(addressHash),
        countAttempts(numberHash),
      ]);
      if (
        currentAddressCount < 1 ||
        currentNumberCount < 1 ||
        currentAddressCount > maxAddressAttempts ||
        currentNumberCount > LOOKUP_MAX_FAILURES
      )
        return limited;

      const result = await Promise.resolve()
        .then(read)
        .catch(() => readFailed);
      mismatch = !result.error && result.data === null;
      return result;
    } finally {
      // Keep only credential mismatches in the number bucket.
      if (!mismatch) {
        const { error: deleteError } = await db
          .from(attemptTable)
          .delete()
          .eq("id", numberAttempt.id);
        if (deleteError) throw new Error("lookup_delete_failed");
      }
    }
  } catch {
    return limited;
  }
}
