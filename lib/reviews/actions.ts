"use server";

import "server-only";

import { revalidatePath, updateTag } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { counselorReviewsTag, REVIEWS_TAG } from "./data";
import { isUuid, reviewConsentRequired } from "./rules";

export type ReviewVisibilityResult = {
  state: "idle" | "saved" | "rejected" | "conflict" | "unknown";
  message: string;
};

const consentRejected = {
  state: "rejected",
  message: reviewConsentRequired,
} as const;
const visibilityConflict = {
  state: "conflict",
  message: "다른 작업으로 후기가 변경됐습니다. 새로고침해 주세요.",
} as const;
const visibilityUnknown = {
  state: "unknown",
  message: "변경 결과를 확인하지 못했습니다. 목록을 새로고침해 주세요.",
} as const;

export async function changeReviewVisibility(
  _previous: ReviewVisibilityResult,
  form: FormData,
): Promise<ReviewVisibilityResult> {
  if (!(await requireAdmin()))
    return { state: "rejected", message: "관리자 권한이 필요합니다." };
  if (!(form instanceof FormData))
    return { state: "rejected", message: "요청을 확인해 주세요." };

  const id = form.get("id");
  const version = form.get("version");
  const published = form.get("is_published");
  if (
    typeof id !== "string" ||
    !isUuid(id) ||
    typeof version !== "string" ||
    version.length > 50 ||
    !Number.isFinite(Date.parse(version)) ||
    (published !== "true" && published !== "false") ||
    form.getAll("id").length !== 1 ||
    form.getAll("version").length !== 1 ||
    form.getAll("is_published").length !== 1
  )
    return { state: "rejected", message: "요청을 확인해 주세요." };

  let counselorId: string | null = null;
  const isPublished = published === "true";
  try {
    if (isPublished) {
      const { data: review, error } = await createAdminClient()
        .from("reviews")
        .select("publish_consent")
        .eq("id", id)
        .maybeSingle();
      if (error) return visibilityUnknown;
      if (!review) return visibilityConflict;
      if (review.publish_consent !== true) return consentRejected;
    }

    const { data, error } = await (
      await createClient()
    )
      .from("reviews")
      .update({ is_published: isPublished })
      .eq("id", id)
      .eq("updated_at", version)
      .select("id,counselor_id")
      .maybeSingle();

    if (error) {
      if (error.code === "42501")
        return { state: "rejected", message: "관리자 권한이 필요합니다." };
      if (
        isPublished &&
        error.code === "23514" &&
        error.message.includes("reviews_published_requires_consent")
      )
        return consentRejected;
      return visibilityUnknown;
    }
    if (!data) return visibilityConflict;
    counselorId =
      typeof data.counselor_id === "string" ? data.counselor_id : null;
  } catch {
    return {
      state: "unknown",
      message: "연결 오류가 발생했습니다. 목록을 새로고침해 주세요.",
    };
  }

  revalidatePath("/reviews");
  revalidatePath("/admin/reviews");
  updateTag(REVIEWS_TAG);
  if (isUuid(counselorId)) updateTag(counselorReviewsTag(counselorId));
  return {
    state: "saved",
    message: isPublished ? "후기를 공개했습니다." : "후기를 숨겼습니다.",
  };
}
