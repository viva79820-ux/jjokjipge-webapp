import type { MetadataRoute } from "next";
import { isAiSajuEnabled } from "@/lib/ai-saju/feature";
import {
  sitemapEntries,
  withoutDisabledAiSajuUrls,
} from "@/lib/sitemap/entries";
import { loadPublicSitemap } from "@/lib/sitemap/load";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return withoutDisabledAiSajuUrls(
    await sitemapEntries(loadPublicSitemap),
    isAiSajuEnabled(),
  );
}
