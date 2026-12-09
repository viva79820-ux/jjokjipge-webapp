import type { MetadataRoute } from "next";
import { productionOrigin } from "@/lib/site-origin";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/admin",
        "/mypage",
        "/api",
        "/auth",
        "/shop/cart",
        "/shop/order/lookup",
      ],
    },
    sitemap: `${productionOrigin}/sitemap.xml`,
  };
}
