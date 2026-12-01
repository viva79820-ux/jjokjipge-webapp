import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { createPublicClient } from "@/lib/supabase/public";
import { createClient } from "@/lib/supabase/server";
import { loadExternalContents } from "./feed-load";
import { addressKeys, mergePublicContents } from "./feeds";
import {
  adminPageSize,
  columns,
  contentRecord,
  parseExternalUrl,
  presentPublic,
  publicColumns,
  publicPageSize,
  uuid,
  type Channel,
  type ContentRecord,
  type PublicCard,
  type PublishStatus,
} from "./rules";

export const CONTENTS_TAG = "contents";
const publishedBatchSize = 1000;
const publishedReadCap = 5000;

export type PublicList =
  | { error: true }
  | {
      error: false;
      rows: PublicCard[];
      count: number;
      catalogTotal: number;
    };

export type AdminList =
  | { error: true }
  | {
      error: false;
      rows: ContentRecord[];
      count: number;
      catalogTotal: number;
    };

function outOfRange(error: { code?: string } | null, page: number) {
  return error?.code === "PGRST103" && page > 1;
}

type PublishedWindow =
  | { kind: "all"; rows: PublicCard[] }
  | {
      kind: "page";
      rows: PublicCard[];
      scopedTotal: number;
      catalogAdmin: number;
      seenKeys: string[];
    };

type ContentDb = ReturnType<typeof createPublicClient>;
type ExternalContents = Awaited<ReturnType<typeof loadExternalContents>>;

function byNewest<
  Q extends {
    order: (
      column: string,
      options: { ascending: boolean; nullsFirst?: boolean },
    ) => Q;
  },
>(query: Q) {
  return query
    .order("posted_on", { ascending: false, nullsFirst: false })
    .order("id", { ascending: false });
}

function hrefOf(value: unknown) {
  if (typeof value !== "string" || !value) return null;
  const parsed = parseExternalUrl(value);
  return parsed.state === "ok" ? parsed.href : null;
}

function addKeys(seen: Set<string>, href: string | null) {
  for (const key of addressKeys(href)) seen.add(key);
}

function cardsOf(data: unknown[]) {
  const rows: PublicCard[] = [];
  for (const row of data) {
    if (!row || typeof row !== "object") return null;
    const card = presentPublic(row);
    if (!card) return null;
    rows.push(card);
  }
  return rows;
}

async function readPublishedCatalog(db: ContentDb) {
  const stored: Parameters<typeof presentPublic>[0][] = [];
  for (let from = 0; from < publishedReadCap; from += publishedBatchSize) {
    const { data, error } = await byNewest(
      db.from("contents").select(publicColumns).eq("is_published", true),
    ).range(from, from + publishedBatchSize - 1);
    if (error || !data) throw Error("콘텐츠 목록을 불러오지 못했습니다.");
    stored.push(...data);
    if (data.length < publishedBatchSize) break;
  }
  return stored
    .map((row) => presentPublic(row))
    .filter((row): row is PublicCard => row !== null);
}

async function collectHrefKeys(
  db: ContentDb,
  seen: Set<string>,
  from: number,
  until: number,
) {
  for (let start = from; start < until; start += publishedBatchSize) {
    const end = Math.min(until, start + publishedBatchSize) - 1;
    const { data, error } = await byNewest(
      db.from("contents").select("external_url").eq("is_published", true),
    ).range(start, end);
    if (error || !Array.isArray(data))
      throw Error("콘텐츠 목록을 불러오지 못했습니다.");
    for (const row of data) addKeys(seen, hrefOf(row.external_url));
  }
}

async function readPublishedWindow(
  db: ContentDb,
  channel: Channel | "",
  limit: number,
): Promise<PublishedWindow | null> {
  let scoped = db
    .from("contents")
    .select(publicColumns, { count: "exact" })
    .eq("is_published", true);
  if (channel) scoped = scoped.eq("channel", channel);
  const first = await byNewest(scoped).range(0, limit - 1);
  if (first.error || !Array.isArray(first.data) || first.count === null)
    throw Error("콘텐츠 목록을 불러오지 못했습니다.");
  if (first.count > publishedReadCap) return null;
  const prefix = cardsOf(first.data);
  if (!prefix) return null;
  if (!channel && first.count <= prefix.length)
    return { kind: "all", rows: prefix };

  const seen = new Set<string>();
  for (const row of prefix) addKeys(seen, row.href);
  if (!channel) {
    await collectHrefKeys(db, seen, prefix.length, first.count);
    return {
      kind: "page",
      rows: prefix,
      scopedTotal: first.count,
      catalogAdmin: first.count,
      seenKeys: [...seen],
    };
  }

  const total = await db
    .from("contents")
    .select("id", { head: true, count: "exact" })
    .eq("is_published", true);
  if (total.error || total.count === null)
    throw Error("콘텐츠 목록을 불러오지 못했습니다.");
  if (total.count > publishedReadCap) return null;
  await collectHrefKeys(db, seen, 0, total.count);
  return {
    kind: "page",
    rows: prefix,
    scopedTotal: first.count,
    catalogAdmin: total.count,
    seenKeys: [...seen],
  };
}

async function loadPublishedContentWindow(
  page: number,
  channel: Channel | "",
): Promise<PublishedWindow> {
  "use cache";
  cacheLife("hours");
  cacheTag(CONTENTS_TAG);
  const db = createPublicClient();
  const limit = Math.min(publishedReadCap, page * publicPageSize);
  const window = await readPublishedWindow(db, channel, limit);
  if (window) return window;
  return { kind: "all", rows: await readPublishedCatalog(db) };
}

function unseenFeeds(external: ExternalContents, seenKeys: readonly string[]) {
  const seen = new Set(seenKeys);
  const keep = (item: ExternalContents["blog"][number]) => {
    const keys = addressKeys(item.href);
    return keys.length > 0 && keys.every((key) => !seen.has(key));
  };
  return {
    blog: external.blog.filter(keep),
    youtube: external.youtube.filter(keep),
  };
}

function listFromSource(
  source: PublishedWindow,
  external: ExternalContents,
  page: number,
  channel: Channel | "",
): PublicList {
  const start = (page - 1) * publicPageSize;
  if (source.kind === "all") {
    const merged = mergePublicContents(source.rows, external);
    const filtered = channel
      ? merged.filter((row) => row.channel === channel)
      : merged;
    return {
      error: false,
      rows: filtered.slice(start, start + publicPageSize),
      count: filtered.length,
      catalogTotal: merged.length,
    };
  }
  const extras = unseenFeeds(external, source.seenKeys);
  const scoped = {
    blog: !channel || channel === "blog" ? extras.blog : [],
    youtube: !channel || channel === "youtube" ? extras.youtube : [],
  };
  const merged = mergePublicContents(source.rows, scoped);
  const surviving = extras.blog.length + extras.youtube.length;
  const scopedSurviving =
    channel === "blog"
      ? extras.blog.length
      : channel === "youtube"
        ? extras.youtube.length
        : channel === "instagram"
          ? 0
          : surviving;
  return {
    error: false,
    rows: merged.slice(start, start + publicPageSize),
    count: source.scopedTotal + scopedSurviving,
    catalogTotal: source.catalogAdmin + surviving,
  };
}

export async function publicContentList(
  page: number,
  channel: Channel | "" = "",
): Promise<PublicList> {
  if (
    !Number.isInteger(page) ||
    page < 1 ||
    page > 9999999 ||
    (channel !== "" &&
      channel !== "blog" &&
      channel !== "instagram" &&
      channel !== "youtube")
  )
    throw Error("목록 조건이 올바르지 않습니다.");
  try {
    const [source, external] = await Promise.all([
      loadPublishedContentWindow(page, channel),
      loadExternalContents().catch(() => ({ blog: [], youtube: [] })),
    ]);
    return listFromSource(source, external, page, channel);
  } catch {
    return { error: true };
  }
}

export async function adminContentList(
  page: number,
  status: PublishStatus = "",
): Promise<AdminList | null> {
  if (!(await requireAdmin())) return null;
  if (
    !Number.isInteger(page) ||
    page < 1 ||
    page > 9999999 ||
    !["", "public", "private"].includes(status)
  )
    throw Error("목록 조건이 올바르지 않습니다.");
  const db = await createClient();
  let query = db.from("contents").select(columns, { count: "exact" });
  if (status) query = query.eq("is_published", status === "public");
  const { data, error, count } = await query
    .order("sort_order", { ascending: true })
    .order("posted_on", { ascending: false, nullsFirst: false })
    .order("id", { ascending: false })
    .range((page - 1) * adminPageSize, page * adminPageSize - 1);
  if (outOfRange(error, page)) {
    let total = db
      .from("contents")
      .select("id", { head: true, count: "exact" });
    if (status) total = total.eq("is_published", status === "public");
    const result = await total;
    if (!result.error && result.count !== null)
      return {
        error: false,
        rows: [],
        count: result.count,
        catalogTotal: result.count,
      };
  }
  if (error || !data || count === null) return { error: true };
  const rows = data
    .map((row) => contentRecord(row))
    .filter((row): row is ContentRecord => row !== null);
  if (rows.length !== data.length) return { error: true };
  if (count > 0 || !status)
    return { error: false, rows, count, catalogTotal: count };
  const catalog = await db
    .from("contents")
    .select("id", { head: true, count: "exact" });
  if (catalog.error || catalog.count === null) return { error: true };
  return {
    error: false,
    rows,
    count,
    catalogTotal: catalog.count,
  };
}

export async function adminContent(id: string) {
  if (!(await requireAdmin())) return null;
  if (!uuid(id)) return { missing: true as const };
  const db = await createClient();
  const { data, error } = await db
    .from("contents")
    .select(columns)
    .eq("id", id)
    .maybeSingle();
  if (error) return { error: true as const };
  if (!data) return { missing: true as const };
  const row = contentRecord(data);
  if (!row) return { error: true as const };
  return { row };
}
