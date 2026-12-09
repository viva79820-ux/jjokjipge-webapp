import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { createPublicClient } from "@/lib/supabase/public";
import { targetYearFor } from "./order-data";

const loadError = "AI 사주 상품을 불러오지 못했습니다.";
const columns =
  "id,slug,name,character_key,summary,list_price,price,toc,sort_order";
const slugPattern = /^[a-z0-9-]{1,50}$/;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const AI_SAJU_PRODUCTS_TAG = "saju-products";

export function aiSajuProductCacheTag(slug: string) {
  return `saju-product:${slug}`;
}

export type AiSajuProductCharacterKey = "mago" | "seonnyeo" | "todak" | "dosa";

export type AiSajuProduct = {
  id: string;
  slug: string;
  name: string;
  displayName: string;
  characterKey: AiSajuProductCharacterKey;
  summary: string;
  listPrice: number | null;
  price: number;
  toc: string[];
  sortOrder: number;
};

type ProductRow = Omit<AiSajuProduct, "displayName">;

export function aiSajuDisplayName(
  slug: string,
  name: string,
  now = new Date(),
) {
  if (slug === "newyear") return `${targetYearFor("newyear", now)}년 ${name}`;
  return name;
}

function isCharacter(value: unknown): value is AiSajuProductCharacterKey {
  return (
    value === "mago" ||
    value === "seonnyeo" ||
    value === "todak" ||
    value === "dosa"
  );
}

export function readRow(row: unknown, slug: string): ProductRow {
  if (!row || typeof row !== "object") throw new Error(loadError);
  const value = row as Record<string, unknown>;
  const id = value.id;
  const rowSlug = value.slug;
  const name = value.name;
  const character = value.character_key;
  const summary = value.summary;
  const listPrice = value.list_price;
  const price = value.price;
  const toc = value.toc;
  const sortOrder = value.sort_order;
  if (typeof id !== "string" || !uuidPattern.test(id)) {
    throw new Error(loadError);
  }
  if (typeof rowSlug !== "string" || rowSlug !== slug) {
    throw new Error(loadError);
  }
  if (typeof name !== "string" || name.trim() === "") {
    throw new Error(loadError);
  }
  if (!isCharacter(character)) throw new Error(loadError);
  if (typeof summary !== "string") throw new Error(loadError);
  if (
    listPrice !== null &&
    (typeof listPrice !== "number" ||
      !Number.isSafeInteger(listPrice) ||
      listPrice < 1)
  ) {
    throw new Error(loadError);
  }
  if (
    typeof price !== "number" ||
    !Number.isSafeInteger(price) ||
    price < 1 ||
    price > 10000000
  ) {
    throw new Error(loadError);
  }
  if (!Array.isArray(toc) || toc.length > 10) throw new Error(loadError);
  const items: string[] = [];
  for (const item of toc) {
    if (typeof item !== "string") throw new Error(loadError);
    items.push(item);
  }
  if (typeof sortOrder !== "number" || !Number.isSafeInteger(sortOrder)) {
    throw new Error(loadError);
  }
  return {
    id,
    slug: rowSlug,
    name,
    characterKey: character,
    summary,
    listPrice,
    price,
    toc: items,
    sortOrder,
  };
}

async function loadVisibleAiSajuProduct(slug: string) {
  "use cache";
  cacheLife("hours");
  cacheTag(AI_SAJU_PRODUCTS_TAG, aiSajuProductCacheTag(slug));
  const db = createPublicClient();
  const { data, error } = await db
    .from("saju_products")
    .select(columns)
    .eq("slug", slug)
    .eq("is_visible", true)
    .maybeSingle();
  if (error) throw new Error(loadError);
  if (!data) return null;
  return readRow(data, slug);
}

export async function getAiSajuProduct(slug: string) {
  if (!slugPattern.test(slug)) return null;
  const row = await loadVisibleAiSajuProduct(slug);
  if (!row) return null;
  return {
    ...row,
    displayName: aiSajuDisplayName(row.slug, row.name),
  };
}
