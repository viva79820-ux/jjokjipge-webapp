import type { MetadataRoute } from "next";
import { sitemapEntries } from "@/lib/sitemap/entries";
import { loadPublicSitemap } from "@/lib/sitemap/load";

export default function sitemap(): Promise<MetadataRoute.Sitemap> {
  return sitemapEntries(loadPublicSitemap);
}
