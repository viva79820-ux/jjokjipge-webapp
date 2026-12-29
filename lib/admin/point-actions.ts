"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isMemberEmail, normalizeEmail } from "@/lib/member-auth/validation";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "./auth";
import { adminPointMemberUrl, adminPointsPath, isPointId } from "./points";

type PointActionResult = { success: boolean; message: string };

const adminRequired = "관리자 권한이 필요합니다.";
const lookupError = "회원을 조회하지 못했습니다. 잠시 후 다시 시도해 주세요.";
const memberNotFound = "일치하는 회원을 찾지 못했습니다.";
const adjustmentError =
  "처리 결과를 확인하지 못했습니다. 같은 요청으로 다시 시도해 주세요.";

function failure(message: string): PointActionResult {
  return { success: false, message };
}

export async function findPointMember(
  _previous: PointActionResult,
  form: FormData,
): Promise<PointActionResult> {
  if (!(await requireAdmin())) return failure(adminRequired);
  const email = form.get("email");
  if (typeof email !== "string" || !isMemberEmail(email))
    return failure("회원의 이메일 주소 전체를 입력해 주세요.");

  let userId: string;
  try {
    const { data, error } = await createAdminClient()
      .rpc("find_point_member", { p_email: normalizeEmail(email) })
      .maybeSingle<{ user_id: string }>();
    if (error) return failure(lookupError);
    if (!data) return failure(memberNotFound);
    if (!isPointId(data.user_id)) return failure(lookupError);
    userId = data.user_id;
  } catch {
    return failure(lookupError);
  }
  redirect(adminPointMemberUrl(userId));
}

function freePointExpiry(now: Date) {
  const seoulOffset = 9 * 60 * 60 * 1000;
  const expiry = new Date(now.getTime() + seoulOffset);
  const month = expiry.getUTCMonth();
  expiry.setUTCFullYear(expiry.getUTCFullYear() + 1);
  // 윤년 2월 29일에 지급하면 다음 해 2월의 마지막 날까지로 계산한다.
  if (expiry.getUTCMonth() !== month) expiry.setUTCDate(0);
  return new Date(expiry.getTime() - seoulOffset).toISOString();
}

function adjustmentMessage(errorName: string | undefined) {
  switch (errorName) {
    case "POINT_INVALID_INPUT":
      return "입력값이 올바르지 않습니다. 금액과 사유를 확인해 주세요.";
    case "POINT_MEMBER_NOT_FOUND":
      return memberNotFound;
    case "POINT_BALANCE_INSUFFICIENT":
      return "회수할 수 있는 무료 포인트가 부족합니다.";
    case "POINT_REQUEST_CONFLICT":
      return "이미 다른 내용으로 처리된 요청입니다. 최근 내역을 확인해 주세요.";
    default:
      return adjustmentError;
  }
}

export async function adjustMemberPoints(
  form: FormData,
): Promise<PointActionResult> {
  const admin = await requireAdmin();
  if (!admin) return failure(adminRequired);

  const userId = form.get("userId");
  const operation = form.get("operation");
  const requestKey = form.get("requestKey");
  if (
    !isPointId(userId) ||
    !isPointId(requestKey) ||
    (operation !== "grant" && operation !== "revoke")
  ) {
    return failure(adjustmentMessage("POINT_INVALID_INPUT"));
  }

  const amountInput = form.get("amount");
  const amount =
    typeof amountInput === "string" && /^[1-9]\d{0,6}$/.test(amountInput)
      ? Number(amountInput)
      : 0;
  if (amount < 1 || amount > 1_000_000)
    return failure("1~1,000,000 사이의 정수로 포인트를 입력해 주세요.");
  const reasonInput = form.get("reason");
  const reason = typeof reasonInput === "string" ? reasonInput.trim() : "";
  if (!reason) return failure("사유를 입력해 주세요.");

  try {
    const db = createAdminClient();
    const args = {
      p_user_id: userId,
      p_amount: amount,
      p_reason: reason,
      p_request_key: requestKey,
      p_admin_id: admin.userId,
    };
    const { data, error } =
      operation === "grant"
        ? await db.rpc("grant_points", {
            ...args,
            p_kind: "free",
            p_expires_at: freePointExpiry(new Date()),
          })
        : await db.rpc("revoke_points", args);
    if (error || !isPointId(data))
      return failure(adjustmentMessage(error?.message));
  } catch {
    return failure(adjustmentError);
  }

  revalidatePath(adminPointsPath);
  return {
    success: true,
    message:
      operation === "grant"
        ? "무료 포인트를 지급했습니다."
        : "무료 포인트를 회수했습니다.",
  };
}
