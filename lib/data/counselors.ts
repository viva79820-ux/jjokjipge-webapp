import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { publicImageUrl } from "@/lib/counselors/rules";
import { createPublicClient } from "@/lib/supabase/public";

export const COUNSELORS_TAG = "counselors";

export function counselorCacheTag(slug: string) {
  return `counselor:${slug}`;
}

export type Counselor = {
  id: string;
  recordId: string;
  name: string;
  field: "tarot" | "saju";
  fields: ("tarot" | "saju")[];
  tags: string[];
  careers: string[];
  intro: string;
  description: string;
  imagePath: string | null;
  imageUrl: string | null;
  isRecommended: boolean;
  isNew: boolean;
  storeName: string;
  storeSlug: string;
  products: { id: string; name: string; minutes: number; price: number }[];
};

type CounselorRow = {
  id: string;
  slug: string;
  name: string;
  field: Counselor["field"];
  fields: Counselor["fields"];
  tags: string[];
  careers: string[];
  intro: string | null;
  description: string | null;
  image_path: string | null;
  is_recommended: boolean;
  is_new: boolean;
  stores: { name: string; slug: string } | null;
  consult_products: Counselor["products"];
};

type CounselorListRow = Omit<CounselorRow, "id" | "description">;

function mapCounselor(row: CounselorRow): Counselor {
  return {
    id: row.slug,
    recordId: row.id,
    name: row.name,
    field: row.field,
    fields: row.fields,
    tags: row.tags,
    careers: row.careers ?? [],
    intro: row.intro ?? "",
    description: row.description ?? "",
    imagePath: row.image_path,
    imageUrl: publicImageUrl(row.image_path),
    isRecommended: row.is_recommended,
    isNew: row.is_new,
    storeName: row.stores?.name ?? "",
    storeSlug: row.stores?.slug ?? "",
    products: row.consult_products,
  };
}

function mapListCounselor(row: CounselorListRow): Counselor {
  return mapCounselor({ ...row, id: "", description: null });
}

// 카드에 없는 상세 소개와 내부 id는 목록에서 빼 둔다.
const listColumns =
  "slug,name,field,fields,tags,careers,intro,image_path,is_recommended,is_new,stores(name,slug),consult_products(id,name,minutes,price)";

const detailColumns =
  "id,slug,name,field,fields,tags,careers,intro,description,image_path,is_recommended,is_new,stores(name,slug),consult_products(id,name,minutes,price)";

function publicCounselors(columns: string) {
  return createPublicClient()
    .from("counselors")
    .select(columns)
    .eq("is_active", true)
    .eq("approval_status", "approved");
}

// 전화상담 목록과 같은 공개 조건이다. 카드에 필요한 칸만 읽는다.
export async function listPublicCounselors(): Promise<Counselor[]> {
  "use cache";
  cacheLife("hours");
  cacheTag(COUNSELORS_TAG);
  const { data, error } = await publicCounselors(listColumns)
    .order("sort_order")
    .order("sort_order", { referencedTable: "consult_products" });
  if (error) throw new Error(`상담사 조회 실패: ${error.message}`);
  return (data as unknown as CounselorListRow[]).map(mapListCounselor);
}

export async function getCounselors(): Promise<Counselor[]> {
  return listPublicCounselors();
}

export async function getCounselor(slug: string): Promise<Counselor | null> {
  "use cache";
  cacheLife("hours");
  cacheTag(COUNSELORS_TAG, counselorCacheTag(slug));
  const { data, error } = await publicCounselors(detailColumns)
    .eq("slug", slug)
    .order("sort_order", { referencedTable: "consult_products" })
    .maybeSingle();
  if (error) throw new Error(`상담사 조회 실패: ${error.message}`);
  return data ? mapCounselor(data as unknown as CounselorRow) : null;
}
