import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { targetYearFor } from "@/lib/ai-saju/order-data";
import { createPublicClient } from "@/lib/supabase/public";
import {
  AI_SAJU_PRODUCTS_TAG,
  aiSajuDisplayName,
  readRow,
  type AiSajuProduct,
} from "./product-detail";

export { AI_SAJU_PRODUCTS_TAG, aiSajuDisplayName };
export type { AiSajuProductCharacterKey } from "./product-detail";

export type AiSajuHomeProduct = AiSajuProduct;

const loadError = "AI 사주 상품을 불러오지 못했습니다.";
const columns =
  "id,slug,name,character_key,summary,list_price,price,toc,is_visible,sort_order";
const slugPattern = /^[a-z0-9-]{1,50}$/;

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

function readListed(row: unknown): Omit<AiSajuProduct, "displayName"> {
  if (!row || typeof row !== "object") throw new Error(loadError);
  const value = row as Record<string, unknown>;
  if (value.is_visible !== true) throw new Error(loadError);
  if (typeof value.slug !== "string" || !slugPattern.test(value.slug)) {
    throw new Error(loadError);
  }
  return readRow(row, value.slug);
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
    const stored = readListed(row);
    return {
      ...stored,
      displayName: aiSajuDisplayName(stored.slug, stored.name, clock),
    };
  });
}
