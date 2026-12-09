import type { MetadataRoute } from "next";
import { productionOrigin } from "@/lib/site-origin";

export const staticSitemapPaths = [
  "/",
  "/consult",
  "/class",
  "/stores",
  "/shop",
  "/contents",
  "/reviews",
  "/support",
  "/notices",
  "/terms",
  "/privacy",
  "/refund-policy",
] as const;

const excludedPrefixes = [
  "/admin",
  "/mypage",
  "/api",
  "/auth",
  "/login",
  "/signup",
  "/booking",
  "/shop/cart",
  "/shop/order",
];

const slugPattern = /^[a-z0-9-]+$/;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type SitemapRecord = {
  id: string;
  is_published?: boolean;
  is_active?: boolean;
  approval_status?: string;
};

export type SitemapSources = {
  counselors?: SitemapRecord[];
  products?: SitemapRecord[];
  classes?: SitemapRecord[];
  lectures?: SitemapRecord[];
  notices?: SitemapRecord[];
};

function isExcludedPath(path: string) {
  if (/^\/consult\/[^/]+\/book$/.test(path)) return true;
  return excludedPrefixes.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  );
}

function isPublicRecord(row: SitemapRecord) {
  if (row.is_published === false || row.is_active === false) return false;
  return (
    typeof row.approval_status !== "string" ||
    row.approval_status === "approved"
  );
}

function detailPaths(
  rows: SitemapRecord[] | undefined,
  toPath: (id: string) => string | null,
) {
  const paths: string[] = [];
  for (const row of rows ?? []) {
    if (!isPublicRecord(row)) continue;
    const path = toPath(row.id);
    if (!path || isExcludedPath(path)) continue;
    paths.push(path);
  }
  return paths;
}

export function buildSitemap(
  sources: SitemapSources & { failed?: boolean } = {},
): MetadataRoute.Sitemap {
  const paths = sources.failed
    ? [...staticSitemapPaths]
    : [
        ...staticSitemapPaths,
        ...detailPaths(sources.counselors, (id) =>
          slugPattern.test(id) ? `/consult/${id}` : null,
        ),
        ...detailPaths(sources.products, (id) =>
          uuidPattern.test(id) ? `/shop/${id}` : null,
        ),
        ...detailPaths(sources.classes, (id) =>
          uuidPattern.test(id) ? `/class/${id}` : null,
        ),
        ...detailPaths(sources.lectures, (id) =>
          uuidPattern.test(id) ? `/class/lectures/${id}` : null,
        ),
        ...detailPaths(sources.notices, (id) =>
          uuidPattern.test(id) ? `/notices/${id}` : null,
        ),
      ];
  const seen = new Set<string>();
  const urls: MetadataRoute.Sitemap = [];
  for (const path of paths) {
    if (seen.has(path) || isExcludedPath(path)) continue;
    seen.add(path);
    urls.push({ url: new URL(path, productionOrigin).href });
  }
  return urls;
}

export function withoutDisabledAiSajuUrls(
  entries: MetadataRoute.Sitemap,
  enabled: boolean,
): MetadataRoute.Sitemap {
  const kept = entries.filter((entry) => {
    const path = sitemapPathname(entry.url);
    if (path === "/ai-saju") return false;
    if (!path.startsWith("/ai-saju/")) return true;
    return (
      enabled &&
      (path === "/ai-saju/chat" ||
        /^\/ai-saju\/(characters|start)\/[a-z0-9-]+$/.test(path))
    );
  });
  if (!enabled) return kept;
  return [...kept, { url: new URL("/ai-saju", productionOrigin).href }];
}

function sitemapPathname(url: string) {
  try {
    return new URL(url).pathname.replace(/\/$/, "");
  } catch {
    return "";
  }
}

export async function sitemapEntries(
  load: () => Promise<MetadataRoute.Sitemap>,
): Promise<MetadataRoute.Sitemap> {
  try {
    return await load();
  } catch {
    return buildSitemap({ failed: true });
  }
}
