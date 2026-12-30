"use server";

// 회원정보 수정과 계정 삭제는 로그인한 회원의 세션으로 처리한다.
import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { isPointsEnabled } from "@/lib/points/feature";
import { getMemberPointSummary } from "@/lib/points/member";
import {
  getWithdrawCharges,
  type WithdrawCharges,
} from "@/lib/points/withdraw-check";
import { createClient } from "@/lib/supabase/server";
import { logAuthFailure, messages } from "./errors";
import { getConfirmedUser } from "./session";
import { profilePhone, readProfile, validateProfile } from "./validation";

export type AccountState = {
  errors?: Record<string, string | undefined>;
  message?: string;
  status?: "saved";
};

export type WithdrawPoints =
  { paidBalance: number; freeBalance: number } | "unavailable";

export type WithdrawState = {
  message?: string;
  points?: WithdrawPoints;
  charges?: WithdrawCharges;
};

const withdrawFailure = "탈퇴를 처리하지 못했어요. 잠시 후 다시 시도해 주세요.";

function hasFieldErrors(errors: Record<string, string | undefined>) {
  return Object.values(errors).some(Boolean);
}

export async function updateProfile(
  _previous: AccountState,
  formData: FormData,
): Promise<AccountState> {
  if (!(formData instanceof FormData))
    return { message: messages.invalidInput };
  const parsed = readProfile(formData);
  if ("message" in parsed) return { message: parsed.message };
  const errors = validateProfile(parsed.values);
  if (hasFieldErrors(errors)) return { errors, message: messages.invalidInput };
  const phone = profilePhone(parsed.values.phone);
  try {
    const member = await getConfirmedUser();
    if (member.status !== "ok") return { message: messages.session };
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("profiles")
      .update({
        name: parsed.values.name.trim(),
        phone,
      })
      .eq("id", member.id)
      .select("id")
      .maybeSingle();
    if (error || !data) {
      logAuthFailure("member profile update failed", error);
      return { message: messages.unavailable };
    }
  } catch (error) {
    unstable_rethrow(error);
    logAuthFailure("member profile update failed", error);
    return { message: messages.unavailable };
  }
  revalidatePath("/mypage");
  return { status: "saved", message: "회원정보를 저장했어요." };
}

export async function withdrawAccount(
  _previous: WithdrawState,
  formData: FormData,
): Promise<WithdrawState> {
  if (!(formData instanceof FormData))
    return { message: messages.invalidInput };
  const confirm = formData.getAll("confirm");
  if (confirm.length !== 1 || confirm[0] !== "withdraw")
    return { message: messages.invalidInput };
  try {
    const member = await getConfirmedUser();
    if (member.status !== "ok") return { message: messages.session };
    const supabase = await createClient();
    if (isPointsEnabled()) {
      const summary = await getMemberPointSummary(member.id);
      const charges = await getWithdrawCharges(member.id);
      const points: WithdrawPoints = summary.ok
        ? {
            paidBalance: summary.data.paidBalance,
            freeBalance: summary.data.freeBalance,
          }
        : "unavailable";
      const noDeposit = formData.getAll("noDeposit");

      if (
        points === "unavailable" ||
        points.paidBalance > 0 ||
        charges.pendingRefund !== false ||
        charges.pendingOrder === "unavailable" ||
        (charges.pendingOrder &&
          (noDeposit.length !== 1 || noDeposit[0] !== "confirmed"))
      ) {
        return { points, charges };
      }
    }
    const { error } = await supabase.rpc("delete_own_account");
    if (error) {
      logAuthFailure("member withdrawal failed", error);
      return { message: withdrawFailure };
    }
    const signedOut = await supabase.auth.signOut({ scope: "local" });
    if (signedOut.error)
      logAuthFailure("member withdrawal sign-out failed", signedOut.error);
  } catch (error) {
    unstable_rethrow(error);
    logAuthFailure("member withdrawal failed", error);
    return { message: withdrawFailure };
  }
  revalidatePath("/", "layout");
  redirect("/login?notice=withdrawn");
}
