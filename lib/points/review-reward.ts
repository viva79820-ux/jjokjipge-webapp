import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { isPointsEnabled } from "./feature";

function asReviewPoints(value: unknown) {
  if (typeof value === "number" && Number.isInteger(value)) {
    return value >= 0 && value <= 10000 ? value : null;
  }
  if (typeof value === "string" && /^(0|[1-9]\d*)$/.test(value)) {
    const points = Number(value);
    return points <= 10000 ? points : null;
  }
  return null;
}

function firstSettingsRow(data: unknown) {
  if (Array.isArray(data)) return data[0] ?? null;
  if (data && typeof data === "object") return data;
  return null;
}

export async function getReviewRewardPoints() {
  if (!isPointsEnabled()) return 0;
  try {
    const { data, error } = await createAdminClient().rpc("get_point_settings");
    if (error) return 0;
    const row = firstSettingsRow(data);
    if (!row || typeof row !== "object") return 0;
    const points = asReviewPoints(
      (row as Record<string, unknown>).review_points,
    );
    return points ?? 0;
  } catch {
    return 0;
  }
}
