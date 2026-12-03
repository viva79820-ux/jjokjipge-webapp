import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { targetYearFor } from "@/lib/ai-saju/order-data";
import { createPublicClient } from "@/lib/supabase/public";

export const AI_SAJU_PRODUCTS_TAG = "saju-products";

const loadError = "AI 사주 상품을 불러오지 못했습니다.";
const columns =
  "id,slug,name,character_key,summary,list_price,price,toc,is_visible,sort_order";

const characterKeys = ["mago", "seonnyeo", "todak"] as const;

export type AiSajuCharacterKey = (typeof characterKeys)[number];

export type AiSajuHomeProduct = {
  id: string;
  slug: string;
  name: string;
  displayName: string;
  characterKey: AiSajuCharacterKey;
  summary: string;
  listPrice: number | null;
  price: number;
  toc: string[];
  sortOrder: number;
};

type StoredAiSajuProduct = Omit<AiSajuHomeProduct, "displayName">;

function isCharacterKey(value: unknown): value is AiSajuCharacterKey {
  return characterKeys.some((key) => key === value);
}

export function aiSajuDisplayName(slug: string, name: string, now: Date) {
  if (slug === "newyear") return `${targetYearFor("newyear", now)} ${name}`;
  return name;
}

export function aiSajuIntroText(
  characterKey: string,
  summary: string,
  nowOrYear: Date | number,
) {
  const text = summary.trim();
  if (text) return text;
  const year =
    typeof nowOrYear === "number"
      ? nowOrYear
      : targetYearFor("newyear", nowOrYear);
  if (characterKey === "mago") {
    return `“${year}년 니 한 해가 우째 흘러가는지, 결론부터 달마다 짚어 주꾸마.”`;
  }
  if (characterKey === "seonnyeo") {
    return "“인연은 물길처럼 때가 있어요. 어떤 사람과, 언제 이어지는지 차분히 살펴 드릴게요.”";
  }
  return "";
}

export function formatSajuWon(value: number) {
  return `${new Intl.NumberFormat("ko-KR").format(value)}원`;
}

export function sajuListPriceLabel(listPrice: number | null) {
  if (listPrice == null || !Number.isSafeInteger(listPrice) || listPrice < 1)
    return null;
  return `정가 ${formatSajuWon(listPrice)}`;
}

function readStored(row: unknown): StoredAiSajuProduct {
  if (!row || typeof row !== "object") throw new Error(loadError);
  const value = row as Record<string, unknown>;
  const id = value.id;
  const slug = value.slug;
  const name = value.name;
  const characterKey = value.character_key;
  const summary = value.summary;
  const listPrice = value.list_price;
  const price = value.price;
  const toc = value.toc;
  const sortOrder = value.sort_order;
  if (value.is_visible !== true) throw new Error(loadError);
  if (typeof id !== "string" || id.length === 0) throw new Error(loadError);
  if (typeof slug !== "string" || !/^[a-z0-9-]{1,50}$/.test(slug))
    throw new Error(loadError);
  if (typeof name !== "string" || name.trim().length === 0)
    throw new Error(loadError);
  if (!isCharacterKey(characterKey)) throw new Error(loadError);
  if (typeof summary !== "string") throw new Error(loadError);
  if (
    listPrice !== null &&
    (typeof listPrice !== "number" ||
      !Number.isSafeInteger(listPrice) ||
      listPrice < 1)
  )
    throw new Error(loadError);
  if (typeof price !== "number" || !Number.isSafeInteger(price) || price < 1)
    throw new Error(loadError);
  if (!Array.isArray(toc) || toc.length > 10) throw new Error(loadError);
  const items: string[] = [];
  for (const item of toc) {
    if (typeof item !== "string") throw new Error(loadError);
    items.push(item);
  }
  if (typeof sortOrder !== "number" || !Number.isSafeInteger(sortOrder))
    throw new Error(loadError);
  return {
    id,
    slug,
    name,
    characterKey,
    summary,
    listPrice,
    price,
    toc: items,
    sortOrder,
  };
}

export async function aiSajuNewyearYear(now?: Date) {
  "use cache";
  cacheLife("hours");
  cacheTag(AI_SAJU_PRODUCTS_TAG);
  return targetYearFor("newyear", now ?? new Date());
}

export async function getAiSajuProducts(now?: Date) {
  "use cache";
  cacheLife("hours");
  cacheTag(AI_SAJU_PRODUCTS_TAG);
  const clock = now ?? new Date();
  const db = createPublicClient();
  const { data, error } = await db
    .from("saju_products")
    .select(columns)
    .eq("is_visible", true)
    .order("sort_order", { ascending: true })
    .order("id", { ascending: true });
  if (error || !data) throw new Error(loadError);
  return data.map((row) => {
    const stored = readStored(row);
    return {
      ...stored,
      displayName: aiSajuDisplayName(stored.slug, stored.name, clock),
    };
  });
}
