import "server-only";
import { cacheLife } from "next/cache";
import { publicClassList } from "@/lib/classes/data";
import { listPublicCounselors } from "@/lib/data/counselors";
import { listPublicLectures } from "@/lib/lectures/public";
import { noticeList } from "@/lib/notices/data";
import { publicProductList } from "@/lib/products/data";
import { buildSitemap, type SitemapSources } from "@/lib/sitemap/entries";

const maxPages = 500;

async function everyPage<T>(
  load: (page: number) => Promise<{ data: T[]; count: number }>,
): Promise<T[]> {
  const first = await load(1);
  if (!Number.isInteger(first.count) || first.count < 0) {
    throw new Error("목록 개수가 올바르지 않습니다.");
  }
  const rows = [...first.data];
  if (rows.length >= first.count) return rows;
  if (rows.length === 0) {
    throw new Error("목록이 비어 있는데 개수가 있습니다.");
  }
  const pages = Math.min(maxPages, Math.ceil(first.count / rows.length));
  for (let page = 2; page <= pages && rows.length < first.count; page += 1) {
    const next = await load(page);
    if (next.data.length === 0) break;
    rows.push(...next.data);
  }
  if (rows.length < first.count) {
    throw new Error("공개 목록을 끝까지 읽지 못했습니다.");
  }
  return rows;
}

async function loadSources(): Promise<SitemapSources> {
  // 콘텐츠 카드는 외부 주소만 연결되어 사이트 안 상세 경로가 없다.
  const [counselors, products, classes, lectures, notices] = await Promise.all([
    listPublicCounselors(),
    everyPage((page) => publicProductList(page, "")),
    everyPage((page) => publicClassList(page, "")),
    listPublicLectures(""),
    everyPage(async (page) => {
      const result = await noticeList(page, "", false);
      if (!result) throw new Error("공지 목록을 불러오지 못했습니다.");
      return result;
    }),
  ]);
  return {
    counselors: counselors.map((row) => ({ id: row.id })),
    products: products.map((row) => ({ id: row.id })),
    classes: classes.map((row) => ({ id: row.id })),
    lectures: lectures.map((row) => ({ id: row.id })),
    notices: notices.map((row) => ({
      id: row.id,
      is_published: row.is_published,
    })),
  };
}

export async function loadPublicSitemap() {
  "use cache";
  cacheLife("hours");
  return buildSitemap(await loadSources());
}
