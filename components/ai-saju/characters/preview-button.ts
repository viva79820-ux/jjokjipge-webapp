export type CharacterPreviewProduct = {
  slug: string;
  displayName: string;
};

export function characterPreviewButton(
  product: CharacterPreviewProduct | null,
) {
  if (!product) return null;
  return {
    href: `/ai-saju/start/${product.slug}`,
    label: `${product.displayName} 무료 미리보기`,
  };
}
