import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { createPublicClient } from "@/lib/supabase/public";
import { createClient } from "@/lib/supabase/server";
import {
  counselorReviewPreviewLimit,
  isUuid,
  pageSize,
  reviewColumns,
  type ReviewListItem,
} from "./rules";

export const REVIEWS_TAG = "reviews";

export function counselorReviewsTag(counselorId: string) {
  return `reviews:counselor:${counselorId}`;
}

type ReviewDb = ReturnType<typeof createPublicClient>;

async function queryReviewPage(
  db: ReviewDb,
  page: number,
  status: string,
  admin: boolean,
  counselorId: string,
) {
  let query = db.from("reviews").select(reviewColumns, { count: "exact" });
  if (!admin) query = query.eq("is_published", true);
  else if (status) query = query.eq("is_published", status === "public");
  if (counselorId) query = query.eq("counselor_id", counselorId);

  const { data, error, count } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range((page - 1) * pageSize, page * pageSize - 1);

  if (error?.code === "PGRST103" && page > 1) {
    let total = db.from("reviews").select("id", {
      head: true,
      count: "exact",
    });
    if (!admin) total = total.eq("is_published", true);
    else if (status) total = total.eq("is_published", status === "public");
    if (counselorId) total = total.eq("counselor_id", counselorId);
    const result = await total;
    if (!result.error && result.count !== null)
      return { data: [] as ReviewListItem[], count: result.count };
  }

  if (error || !Array.isArray(data))
    throw Error("후기 목록을 불러오지 못했습니다.");

  const total =
    typeof count === "number" && Number.isFinite(count) ? count : data.length;

  return {
    data: data as unknown as ReviewListItem[],
    count: total,
  };
}

async function loadPublicReviewList(page: number, counselorId: string) {
  "use cache";
  cacheLife("hours");
  cacheTag(REVIEWS_TAG);
  if (counselorId) cacheTag(counselorReviewsTag(counselorId));
  return queryReviewPage(createPublicClient(), page, "", false, counselorId);
}

async function loadCounselorReviewPreview(counselorId: string) {
  "use cache";
  cacheLife("hours");
  cacheTag(REVIEWS_TAG, counselorReviewsTag(counselorId));
  const probe = counselorReviewPreviewLimit + 1;
  const { data, error } = await createPublicClient()
    .from("reviews")
    .select(reviewColumns)
    .eq("is_published", true)
    .eq("counselor_id", counselorId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(0, probe - 1);
  if (error || !Array.isArray(data))
    throw Error("후기 목록을 불러오지 못했습니다.");
  return {
    reviews: (data as unknown as ReviewListItem[]).slice(
      0,
      counselorReviewPreviewLimit,
    ),
    hasMore: data.length > counselorReviewPreviewLimit,
  };
}

export async function counselorPublicReviewPreview(counselorId: string) {
  if (!isUuid(counselorId)) throw Error("후기 목록 조건이 올바르지 않습니다.");
  return loadCounselorReviewPreview(counselorId);
}

export async function reviewList(
  page: number,
  status = "",
  admin = false,
  counselorId = "",
) {
  if (admin && !(await requireAdmin())) return null;
  if (
    !Number.isInteger(page) ||
    page < 1 ||
    page > 9999999 ||
    !["", "public", "private"].includes(status) ||
    (counselorId !== "" && !isUuid(counselorId))
  )
    throw Error("후기 목록 조건이 올바르지 않습니다.");
  if (admin)
    return queryReviewPage(
      await createClient(),
      page,
      status,
      true,
      counselorId,
    );
  return loadPublicReviewList(page, counselorId);
}
