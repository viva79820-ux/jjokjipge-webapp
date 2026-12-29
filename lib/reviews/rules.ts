export type ReviewTarget = {
  name: string;
} | null;

type ReviewContent = {
  id: string;
  counselor_id: string | null;
  product_id: string | null;
  rating: number;
  body: string;
  created_at: string;
};

type ReviewTargets = {
  counselor: ReviewTarget;
  product: ReviewTarget;
};

export type ReviewListItem = ReviewContent &
  ReviewTargets & {
    author_name_masked: string;
    point_rewarded?: boolean;
  };

export type AdminReviewRow = ReviewContent & {
  author_name: string;
  is_published: boolean;
  publish_consent: boolean;
  updated_at: string;
  point_rewarded?: boolean;
};

export type AdminReviewListItem = AdminReviewRow & ReviewTargets;

export type ReviewQuery = Record<string, string | string[] | undefined>;

export const pageSize = 20;
export const counselorReviewPreviewLimit = 3;

export function counselorReviewPreview<T>(items: readonly T[], total: number) {
  return {
    reviews: items.slice(0, counselorReviewPreviewLimit),
    hasMore: total > counselorReviewPreviewLimit,
  };
}

const reviewContentColumns =
  "id,counselor_id,product_id,rating,body,created_at";
export const reviewColumns =
  `${reviewContentColumns},author_name_masked,counselor:counselors(name),product:products(name)` as const;
export const adminReviewColumns =
  `${reviewContentColumns},author_name,is_published,publish_consent,updated_at` as const;

export function reviewColumnsFor(pointsEnabled: boolean) {
  return pointsEnabled ? `${reviewColumns},point_rewarded` : reviewColumns;
}

export function adminReviewColumnsFor(pointsEnabled: boolean) {
  return pointsEnabled
    ? `${adminReviewColumns},point_rewarded`
    : adminReviewColumns;
}

export const reviewConsentRequired = "손님이 공개에 동의하지 않은 후기입니다.";

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && uuidPattern.test(value);
}

export function parseReviewQuery(query: ReviewQuery, admin = false) {
  const allowed = admin ? ["page", "status"] : ["page", "counselor"];
  if (
    Object.keys(query).some(
      (key) => !allowed.includes(key) || typeof query[key] !== "string",
    )
  )
    return null;

  const page = query.page ?? "1";
  const status = admin ? (query.status ?? "") : "";
  const counselor = admin ? "" : (query.counselor ?? "");
  if (
    typeof page !== "string" ||
    !/^[1-9]\d{0,6}$/.test(page) ||
    typeof status !== "string" ||
    !["", "public", "private"].includes(status) ||
    typeof counselor !== "string" ||
    (counselor !== "" && !isUuid(counselor))
  )
    return null;

  return { page: Number(page), status, counselor };
}

export function reviewListUrl(
  admin: boolean,
  page = 1,
  status = "",
  counselor = "",
) {
  const params = new URLSearchParams();
  if (!admin && counselor) params.set("counselor", counselor);
  if (page > 1) params.set("page", String(page));
  if (admin && status) params.set("status", status);
  const query = params.toString();
  return `${admin ? "/admin" : ""}/reviews${query ? `?${query}` : ""}`;
}

export function reviewTarget(review: ReviewContent & ReviewTargets) {
  if (review.counselor_id)
    return {
      kind: "상담",
      name: review.counselor?.name?.trim() || "상담사 후기",
    };
  return {
    kind: "상품",
    name: review.product?.name?.trim() || "천사샵 상품 후기",
  };
}

// 1단계 마이그레이션의 마스킹 결과와 비교하는 기준. 화면은 DB의 값을 그대로 쓴다.
export function maskReviewAuthor(name: string) {
  const characters = [...name.trim()];
  if (characters.length <= 1) return characters[0] ? `${characters[0]}*` : "*";
  if (characters.length === 2) return `${characters[0]}*`;
  return `${characters[0]}${"*".repeat(characters.length - 2)}${characters.at(-1)}`;
}

export function formatReviewDate(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(date);
}
