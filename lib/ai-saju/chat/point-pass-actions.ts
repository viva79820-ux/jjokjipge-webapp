"use server";

import "server-only";

import { revalidatePath } from "next/cache";
import { isAiSajuChatEnabled } from "@/lib/ai-saju/feature";
import { isPointsEnabled } from "@/lib/points/feature";
import { getMemberPointSummary } from "@/lib/points/member";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { loadChatPassHistory } from "./pass-history";

const price = 9_900;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type ChatPassPointOption = { balance: number; price: number };

type PointPassResult =
  | { ok: true; expiresAt: string }
  | {
      ok: false;
      error:
        | "disabled"
        | "invalid_request"
        | "login_required"
        | "insufficient_points"
        | "request_conflict"
        | "order_failed";
    };

function pointsForChatEnabled() {
  return isPointsEnabled() && isAiSajuChatEnabled();
}

async function memberId() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  return !error && !data.user?.is_anonymous ? data.user?.id : null;
}

export async function getChatPassPointOption(): Promise<ChatPassPointOption | null> {
  if (!pointsForChatEnabled()) return null;
  try {
    const userId = await memberId();
    if (!userId) return null;
    const summary = await getMemberPointSummary(userId);
    if (!summary.ok || !Number.isSafeInteger(summary.data.totalBalance)) {
      return null;
    }
    return { balance: summary.data.totalBalance, price };
  } catch {
    return null;
  }
}

// 첫 무료 질문이나 사주 정보 입력이 남은 방은 기본 화면에 잔여 횟수가 없다.
export async function getChatPassRemainingBeforeFreeQuestion() {
  if (!pointsForChatEnabled()) return null;
  const history = await loadChatPassHistory();
  if (history.kind !== "list") return null;
  return history.items.reduce((total, pass) => total + pass.remaining, 0);
}

export async function createSajuChatPointPass(
  requestKey: unknown,
): Promise<PointPassResult> {
  if (!pointsForChatEnabled()) return { ok: false, error: "disabled" };
  if (
    typeof requestKey !== "string" ||
    requestKey.length !== 36 ||
    !uuidPattern.test(requestKey)
  ) {
    return { ok: false, error: "invalid_request" };
  }

  try {
    const userId = await memberId();
    if (!userId) return { ok: false, error: "login_required" };

    // 잔액이 이미 줄어든 재시도도 DB에서 기존 주문을 찾을 수 있어야 한다.
    const { data, error } = await createAdminClient().rpc(
      "create_point_saju_chat_pass",
      { p_request_key: requestKey.toLowerCase(), p_user_id: userId },
    );
    if (error) {
      switch (error.message) {
        case "POINT_BALANCE_INSUFFICIENT":
          return { ok: false, error: "insufficient_points" };
        case "POINT_REQUEST_CONFLICT":
          return { ok: false, error: "request_conflict" };
        case "POINT_INVALID_INPUT":
          return { ok: false, error: "invalid_request" };
        case "POINT_MEMBER_NOT_FOUND":
          return { ok: false, error: "login_required" };
        default:
          return { ok: false, error: "order_failed" };
      }
    }
    const expiresAt =
      Array.isArray(data) && data.length === 1 ? data[0]?.expires_at : null;
    if (
      typeof expiresAt !== "string" ||
      !Number.isFinite(Date.parse(expiresAt))
    ) {
      return { ok: false, error: "order_failed" };
    }

    revalidatePath("/ai-saju", "layout");
    return { ok: true, expiresAt };
  } catch {
    return { ok: false, error: "order_failed" };
  }
}
