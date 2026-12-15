import { Suspense } from "react";
import type { Metadata } from "next";
import {
  ProductListPage,
  ShopCategoryFromQuery,
  ShopCategoryLinks,
  ShopListHeading,
} from "@/components/products/pages";
import { ShopProductSkeleton } from "@/components/products/shop-skeleton";
import type { ProductQuery } from "@/lib/products/rules";
import { siteConfig } from "@/lib/site-config";

export const metadata: Metadata = {
  title: `천사샵 | ${siteConfig.name}`,
  description:
    "쪽집게천사 운세통의 천사샵에서 판매 상품을 살펴보세요. 관심 있는 상품의 상세 설명과 가격을 확인하고, 주문할 상품을 골라 장바구니에 담을 수 있습니다.",
  alternates: { canonical: "/shop" },
};

export default function Page(props: { searchParams: Promise<ProductQuery> }) {
  return (
    <div
      data-pc-wide
      className="desk:-mx-6 desk:-my-6 desk:w-[calc(100%+3rem)]"
    >
      <div className="space-y-7 wrap-anywhere desk:mx-auto desk:box-content desk:max-w-[1200px] desk:space-y-6! desk:px-10 desk:pt-10 desk:pb-16">
        <ShopListHeading />
        <Suspense fallback={<ShopCategoryLinks category="" />}>
          <ShopCategoryFromQuery searchParams={props.searchParams} />
        </Suspense>
        <Suspense fallback={<ShopProductSkeleton />}>
          <ProductListPage searchParams={props.searchParams} />
        </Suspense>
      </div>
    </div>
  );
}
