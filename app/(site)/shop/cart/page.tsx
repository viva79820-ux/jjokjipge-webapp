import type { Metadata } from "next";
import { CartView } from "@/components/products/cart-view";
import { siteConfig } from "@/lib/site-config";

export const metadata: Metadata = {
  title: `장바구니 | ${siteConfig.name}`,
  robots: { index: false },
};

export default function Page() {
  return (
    <div
      data-pc-wide
      className="desk:-mx-6 desk:-my-6 desk:w-[calc(100%+3rem)]"
    >
      <CartView />
    </div>
  );
}
