import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createPublicClient } from "@/lib/supabase/public";
import { createClient } from "@/lib/supabase/server";
import {
  adminReviewColumns,
  counselorReviewPreviewLimit,
  isUuid,
  pageSize,
  reviewColumns,
  type AdminReviewRow,
  type ReviewListItem,
} from "./rules";

export const REVIEWS_TAG = "reviews";

export function counselorReviewsTag(counselorId: string) {
  return `reviews:counselor:${counselorId}`;
}

type ReviewDb = ReturnType<typeof createPublicClient>;

async function queryReviewPage<Row>(
  db: ReviewDb,
  columns: string,
  page: number,
  status: string,
  counselorId = "",
) {
  let query = db.from("reviews").select(columns, { count: "exact" });
  if (status) query = query.eq("is_published", status === "public");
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
    if (status) total = total.eq("is_published", status === "public");
    if (counselorId) total = total.eq("counselor_id", counselorId);
    const result = await total;
    if (!result.error && result.count !== null)
      return { data: [] as Row[], count: result.count };
  }

  if (error || !Array.isArray(data))
    throw Error("후기 목록을 불러오지 못했습니다.");

  const total =
    typeof count === "number" && Number.isFinite(count) ? count : data.length;

  return {
    data: data as unknown as Row[],
    count: total,
  };
}

async function loadPublicReviewList(page: number, counselorId: string) {
  "use cache";
  cacheLife("hours");
  cacheTag(REVIEWS_TAG);
  if (counselorId) cacheTag(counselorReviewsTag(counselorId));
  return queryReviewPage<ReviewListItem>(
    createPublicClient(),
    reviewColumns,
    page,
    "public",
    counselorId,
  );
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

function validPage(page: number) {
  return Number.isInteger(page) && page >= 1 && page <= 9999999;
}

export async function reviewList(page: number, counselorId = "") {
  if (!validPage(page) || (counselorId !== "" && !isUuid(counselorId)))
    throw Error("후기 목록 조건이 올바르지 않습니다.");
  return loadPublicReviewList(page, counselorId);
}

export async function adminReviewList(page: number, status: string) {
  if (!(await requireAdmin())) return null;
  if (!validPage(page) || !["", "public", "private"].includes(status))
    throw Error("후기 목록 조건이 올바르지 않습니다.");

  const result = await queryReviewPage<AdminReviewRow>(
    createAdminClient(),
    adminReviewColumns,
    page,
    status,
  );
  if (!result.data.length) return { count: result.count, data: [] };

  // 후기 원본만 서비스 역할로 읽고, 대상 이름은 기존 관리자 세션 권한으로 읽는다.
  const sessionDb = await createClient();
  async function targetNames(
    table: "counselors" | "products",
    column: "counselor_id" | "product_id",
  ) {
    const ids = [
      ...new Set(result.data.map((review) => review[column]).filter(isUuid)),
    ];
    if (!ids.length) return new Map<string, { name: string }>();
    const { data, error } = await sessionDb
      .from(table)
      .select("id,name")
      .in("id", ids);
    if (error) throw Error("후기 목록을 불러오지 못했습니다.");
    return new Map(data.map(({ id, name }) => [id, { name }]));
  }
  const [counselors, products] = await Promise.all([
    targetNames("counselors", "counselor_id"),
    targetNames("products", "product_id"),
  ]);
  return {
    count: result.count,
    data: result.data.map((review) => ({
      ...review,
      counselor: counselors.get(review.counselor_id ?? "") ?? null,
      product: products.get(review.product_id ?? "") ?? null,
    })),
  };
}
