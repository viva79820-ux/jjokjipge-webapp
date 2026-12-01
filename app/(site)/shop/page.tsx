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

export const metadata: Metadata = { title: `천사샵 | ${siteConfig.name}` };

export default function Page(props: { searchParams: Promise<ProductQuery> }) {
  return (
    <div className="space-y-7 wrap-anywhere">
      <ShopListHeading />
      <Suspense fallback={<ShopCategoryLinks category="" />}>
        <ShopCategoryFromQuery searchParams={props.searchParams} />
      </Suspense>
      <Suspense fallback={<ShopProductSkeleton />}>
        <ProductListPage searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}
