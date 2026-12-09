import "server-only";
import type { SajuCharacterKey } from "@/lib/ai-saju/character-names";
import { publicProductDetail } from "@/lib/products/data";

const tarotProductIds = new Map<SajuCharacterKey, string>([
  ["cheongnam", "fad287d9-37a0-4a04-854e-f1ccdb4a9d1b"],
  ["todak", "54b18c39-1c4d-457e-8a2c-4535a59e08dc"],
  ["dasibom", "7d2b931e-cf34-4ac3-8b2d-ec79cea23db2"],
]);

export type TarotProduct = {
  name: string;
  price: number;
  href: string;
};

export async function getTarotProduct(
  characterKey: SajuCharacterKey,
): Promise<TarotProduct | null> {
  const id = tarotProductIds.get(characterKey);
  if (!id) return null;

  try {
    const product = await publicProductDetail(id);
    if (!product || product.is_sold_out) return null;
    return { name: product.name, price: product.price, href: `/shop/${id}` };
  } catch {
    return null;
  }
}

export async function getTarotProducts(): Promise<
  Partial<Record<SajuCharacterKey, TarotProduct | null>>
> {
  const entries = await Promise.all(
    Array.from(
      tarotProductIds.keys(),
      async (key) => [key, await getTarotProduct(key)] as const,
    ),
  );
  return Object.fromEntries(entries);
}
