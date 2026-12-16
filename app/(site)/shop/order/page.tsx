import type { Metadata } from "next";
import { OrderCheckout } from "@/components/orders/order-checkout";
import { siteConfig } from "@/lib/site-config";

export const metadata: Metadata = {
  title: `주문서 | ${siteConfig.name}`,
};

export default function Page() {
  return (
    <div
      data-pc-wide
      className="desk:-mx-6 desk:-my-6 desk:w-[calc(100%+3rem)]"
    >
      <div className="desk:mx-auto desk:box-content desk:max-w-[1200px] desk:px-10 desk:pt-6 desk:pb-16">
        <OrderCheckout />
      </div>
    </div>
  );
}
