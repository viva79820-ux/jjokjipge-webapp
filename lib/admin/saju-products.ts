import "server-only";

import { createClient } from "@/lib/supabase/server";
import { requireAdmin } from "./auth";
import {
  isSajuCharacterKey,
  isSajuProductId,
  type SajuProduct,
} from "./saju-product-rules";

const loadError = "AI 사주 상품을 불러오지 못했습니다.";
const columns =
  "id,slug,name,character_key,summary,list_price,price,toc,is_visible,sort_order,updated_at";

function readRow(row: unknown): SajuProduct {
  if (!row || typeof row !== "object") throw new Error(loadError);
  const value = row as Record<string, unknown>;
  const id = value.id;
  const slug = value.slug;
  const name = value.name;
  const character = value.character_key;
  const summary = value.summary;
  const listPrice = value.list_price;
  const price = value.price;
  const toc = value.toc;
  const visible = value.is_visible;
  const sortOrder = value.sort_order;
  const updatedAt = value.updated_at;
  if (typeof id !== "string" || !isSajuProductId(id))
    throw new Error(loadError);
  if (typeof slug !== "string" || slug.length === 0) throw new Error(loadError);
  if (typeof name !== "string") throw new Error(loadError);
  if (!isSajuCharacterKey(character)) throw new Error(loadError);
  if (typeof summary !== "string") throw new Error(loadError);
  if (
    listPrice !== null &&
    (typeof listPrice !== "number" || !Number.isSafeInteger(listPrice))
  )
    throw new Error(loadError);
  if (typeof price !== "number" || !Number.isSafeInteger(price))
    throw new Error(loadError);
  if (!Array.isArray(toc)) throw new Error(loadError);
  const items: string[] = [];
  for (const item of toc) {
    if (typeof item !== "string") throw new Error(loadError);
    items.push(item);
  }
  if (typeof visible !== "boolean") throw new Error(loadError);
  if (typeof sortOrder !== "number" || !Number.isSafeInteger(sortOrder))
    throw new Error(loadError);
  if (typeof updatedAt !== "string" || updatedAt.length === 0)
    throw new Error(loadError);
  return {
    id,
    slug,
    name,
    character_key: character,
    summary,
    list_price: listPrice,
    price,
    toc: items,
    is_visible: visible,
    sort_order: sortOrder,
    updated_at: updatedAt,
  };
}

export async function listSajuProducts() {
  if (!(await requireAdmin())) return null;
  const db = await createClient();
  const { data, error } = await db
    .from("saju_products")
    .select(columns)
    .order("sort_order", { ascending: true })
    .order("id", { ascending: true });
  if (error || !data) throw new Error(loadError);
  return data.map(readRow);
}

export async function getSajuProduct(id: string) {
  if (!(await requireAdmin())) return null;
  if (!isSajuProductId(id)) return null;
  const db = await createClient();
  const { data, error } = await db
    .from("saju_products")
    .select(columns)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(loadError);
  if (!data) return null;
  return readRow(data);
}
