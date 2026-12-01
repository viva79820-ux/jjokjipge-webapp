import {
  ShopCategoryLinks,
  ShopListHeading,
} from "@/components/products/pages";
import { ShopProductSkeleton } from "@/components/products/shop-skeleton";

export default function Loading() {
  return (
    <div className="space-y-7 wrap-anywhere">
      <ShopListHeading />
      <ShopCategoryLinks category="" />
      <ShopProductSkeleton />
    </div>
  );
}
