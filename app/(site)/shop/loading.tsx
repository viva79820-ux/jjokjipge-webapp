import {
  ShopCategoryLinks,
  ShopListHeading,
} from "@/components/products/pages";
import { ShopProductSkeleton } from "@/components/products/shop-skeleton";

export default function Loading() {
  return (
    <div
      data-pc-wide
      className="desk:-mx-6 desk:-my-6 desk:w-[calc(100%+3rem)]"
    >
      <div className="space-y-7 wrap-anywhere desk:mx-auto desk:box-content desk:max-w-[1200px] desk:space-y-6! desk:px-10 desk:pt-10 desk:pb-16">
        <ShopListHeading />
        <ShopCategoryLinks category="" />
        <ShopProductSkeleton />
      </div>
    </div>
  );
}
