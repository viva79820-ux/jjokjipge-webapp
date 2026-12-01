import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ts = createRequire(import.meta.url)("typescript");

function load(specifier, adapters, jsx = false) {
  const cache = new Map();
  function resolveFile(name, parent) {
    const raw = name.startsWith("@/")
      ? new URL(`../${name.slice(2)}`, import.meta.url)
      : new URL(name, parent);
    const path = fileURLToPath(raw);
    const found = [path, `${path}.ts`, `${path}.tsx`].find((item) =>
      existsSync(item),
    );
    if (!found) throw new Error(`Missing module: ${name}`);
    return found;
  }
  function instantiate(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const compiled = ts.transpileModule(readFileSync(filename, "utf8"), {
      compilerOptions: {
        jsx: jsx ? ts.JsxEmit.ReactJSX : ts.JsxEmit.None,
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    const commonjs = { exports: {} };
    cache.set(filename, commonjs);
    const parent = new URL(`file:///${filename.replaceAll("\\", "/")}`);
    new Function("require", "exports", "module", compiled)(
      (name) => {
        if (name in adapters) return adapters[name];
        if (name.startsWith(".") || name.startsWith("@/"))
          return instantiate(resolveFile(name, parent));
        throw new Error(`Unexpected dependency: ${name}`);
      },
      commonjs.exports,
      commonjs,
    );
    return commonjs.exports;
  }
  return instantiate(resolveFile(specifier, import.meta.url));
}

const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8");
const rules = load("../lib/contents/rules.ts", {});
const feeds = load("../lib/contents/feeds.ts", {});
const current = {
  rows: [],
  external: { blog: [], youtube: [] },
  fail: false,
};

function fakeContents() {
  return {
    from(table) {
      assert.equal(table, "contents");
      const state = {
        filters: [],
        orders: [],
        range: null,
        head: false,
        count: false,
      };
      const api = {
        select(_columns, options) {
          state.head = options?.head === true;
          state.count = options?.count === "exact";
          current.calls.push(["select", options ?? null]);
          return api;
        },
        eq(column, value) {
          state.filters.push([column, value]);
          return api;
        },
        order(column, options) {
          state.orders.push([column, options]);
          return api;
        },
        range(from, to) {
          state.range = [from, to];
          current.calls.push(["range", from, to]);
          return api;
        },
        then(resolve) {
          if (current.fail)
            return Promise.resolve({
              data: null,
              error: { message: "down" },
              count: null,
            }).then(resolve);
          let selected = current.rows.filter((row) =>
            state.filters.every(([column, value]) => row[column] === value),
          );
          selected = [...selected].sort((left, right) => {
            for (const [column, options] of state.orders) {
              const l = left[column];
              const r = right[column];
              if (l === r) continue;
              if (l === null || r === null) {
                if (options?.nullsFirst === false) return l === null ? 1 : -1;
              }
              const compared = l > r ? 1 : -1;
              return options?.ascending === false ? -compared : compared;
            }
            return 0;
          });
          const total = selected.length;
          if (state.range)
            selected = selected.slice(state.range[0], state.range[1] + 1);
          return Promise.resolve({
            data: state.head ? null : selected,
            error: null,
            count: state.count ? total : null,
          }).then(resolve);
        },
      };
      return api;
    },
  };
}

const contents = load("../lib/contents/data.ts", {
  "server-only": {},
  "next/cache": { cacheLife() {}, cacheTag() {} },
  "@/lib/admin/auth": { requireAdmin: async () => null },
  "@/lib/supabase/public": { createPublicClient: () => fakeContents() },
  "@/lib/supabase/server": { createClient: async () => fakeContents() },
  "./feed-load": {
    loadExternalContents: async () => current.external,
  },
  "./feeds": feeds,
  "./rules": rules,
});

function contentId(index) {
  return `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
}

function storedRow(index, channel, href) {
  const day = String(index).padStart(2, "0");
  return {
    id: contentId(index),
    title: `${channel} ${index}`,
    channel,
    external_url: href,
    thumbnail_path: null,
    thumbnail_alt: null,
    posted_on: `2026-10-${day}`,
    is_published: true,
    sort_order: 0,
  };
}

function feedItem(href, postedOn) {
  return {
    id: `feed:${href}`,
    title: href,
    channel: href.includes("youtube") ? "youtube" : "blog",
    href,
    thumbnail_path: null,
    thumbnail_alt: null,
    thumbnail_url: null,
    posted_on: postedOn,
    postedAt: Date.parse(`${postedOn}T00:00:00+09:00`),
  };
}

function expectedList(page, channel) {
  const cards = current.rows
    .map((row) => rules.presentPublic(row))
    .filter(Boolean);
  const merged = feeds.mergePublicContents(cards, current.external);
  const filtered = channel
    ? merged.filter((row) => row.channel === channel)
    : merged;
  const start = (page - 1) * rules.pageSize;
  return {
    error: false,
    rows: filtered.slice(start, start + rules.pageSize),
    count: filtered.length,
    catalogTotal: merged.length,
  };
}

test("공개 콘텐츠는 필요한 범위만 읽고 전체 병합과 같은 페이지를 돌려준다", async () => {
  current.rows = Array.from({ length: 25 }, (_, index) =>
    storedRow(
      index + 1,
      "blog",
      index === 0
        ? "https://blog.naver.com/taro93/1"
        : `https://blog.naver.com/taro93/post-${index + 1}`,
    ),
  );
  current.external = {
    blog: [
      feedItem("https://blog.naver.com/taro93/new", "2026-12-01"),
      feedItem("https://m.blog.naver.com/taro93/1", "2026-12-02"),
    ],
    youtube: [
      feedItem("https://www.youtube.com/watch?v=abcdefghijk", "2026-12-03"),
    ],
  };
  current.fail = false;
  current.calls = [];
  assert.deepEqual(
    await contents.publicContentList(1, ""),
    expectedList(1, ""),
  );
  assert.deepEqual(
    current.calls.filter((call) => call[0] === "range"),
    [
      ["range", 0, 19],
      ["range", 20, 24],
    ],
  );
  assert.equal(
    current.calls.some((call) => call[0] === "range" && call[2] === 999),
    false,
  );

  current.calls = [];
  assert.deepEqual(
    await contents.publicContentList(2, ""),
    expectedList(2, ""),
  );
  const youtube = storedRow(
    30,
    "youtube",
    "https://www.youtube.com/watch?v=zzzzzzzzzzz",
  );
  youtube.posted_on = "2026-11-02";
  current.rows = [
    ...Array.from({ length: 12 }, (_, index) =>
      storedRow(
        index + 1,
        "blog",
        `https://blog.naver.com/taro93/b-${index + 1}`,
      ),
    ),
    youtube,
  ];
  current.calls = [];
  assert.deepEqual(
    await contents.publicContentList(1, "blog"),
    expectedList(1, "blog"),
  );
  assert.equal(
    (await contents.publicContentList(1, "instagram")).rows.length,
    0,
  );

  current.fail = true;
  assert.deepEqual(await contents.publicContentList(1, ""), { error: true });
});

test("공개 캐시 함수는 쿠키 없는 공개 클라이언트와 고정 태그만 쓴다", () => {
  const contentsSource = read("../lib/contents/data.ts");
  const reviewsSource = read("../lib/reviews/data.ts");
  const faqsSource = read("../lib/data/faqs.ts");
  const regions = [
    contentsSource.slice(
      contentsSource.indexOf("async function loadPublishedContentWindow"),
      contentsSource.indexOf("function unseenFeeds"),
    ),
    reviewsSource.slice(
      reviewsSource.indexOf("async function loadPublicReviewList"),
      reviewsSource.indexOf(
        "export async function counselorPublicReviewPreview",
      ),
    ),
    faqsSource.slice(
      faqsSource.indexOf("async function loadPublicFaqs"),
      faqsSource.indexOf("export async function getFaqs"),
    ),
  ];
  for (const region of regions) {
    assert.match(region, /"use cache"/);
    assert.match(region, /cacheLife\("hours"\)/);
    assert.match(region, /createPublicClient\(/);
    assert.equal(region.includes("createClient("), false);
    for (const forbidden of [
      "cookies(",
      "headers(",
      "connection(",
      "getUser(",
      "getClaims(",
    ])
      assert.equal(region.includes(forbidden), false, forbidden);
  }
  assert.match(contentsSource, /export const CONTENTS_TAG = "contents"/);
  assert.match(reviewsSource, /export const REVIEWS_TAG = "reviews"/);
  assert.match(reviewsSource, /`reviews:counselor:\$\{counselorId\}`/);
  assert.match(faqsSource, /export const FAQS_TAG = "faqs"/);
  assert.match(read("../lib/contents/actions.ts"), /updateTag\(CONTENTS_TAG\)/);
  assert.match(read("../lib/reviews/actions.ts"), /updateTag\(REVIEWS_TAG\)/);
  assert.match(
    read("../lib/reviews/actions.ts"),
    /updateTag\(counselorReviewsTag\(/,
  );
  assert.match(
    read("../lib/reviews/member-actions.ts"),
    /updateTag\(REVIEWS_TAG\)/,
  );
  assert.match(
    read("../lib/reviews/member-actions.ts"),
    /updateTag\(counselorReviewsTag\(/,
  );
  assert.match(
    read("../lib/admin/support-actions.ts"),
    /updateTag\(FAQS_TAG\)/,
  );
});

test("후기 화면은 회원 확인을 목록 조회와 겹쳐 실행한다", async () => {
  const reviewRules = load("../lib/reviews/rules.ts", {});
  let active = 0;
  let maxActive = 0;
  const track = async (value) => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    await new Promise((resolve) => setTimeout(resolve, 20));
    active -= 1;
    return value;
  };
  const page = load(
    "../components/reviews/public-page.tsx",
    {
      "lucide-react": { ExternalLink() {} },
      "next/server": { connection: async () => {} },
      "next/navigation": {
        redirect(path) {
          throw new Error(`REDIRECT:${path}`);
        },
      },
      "@/components/ui/button": { Button() {} },
      "@/lib/member-auth/session": {
        getMember: () => track(null),
      },
      "@/lib/reviews/data": {
        reviewList: () => track({ data: [], count: 0 }),
      },
      "@/lib/reviews/member-rules": {
        reviewWriteHref(member) {
          return member ? "/mypage/reviews/new" : "/login";
        },
      },
      "@/lib/reviews/naver-links": { naverReviewLinks: [] },
      "@/lib/reviews/rules": reviewRules,
      "./card": { ReviewCard() {} },
      "react/jsx-runtime": {
        Fragment: "fragment",
        jsx: (type, props) => ({ type, props }),
        jsxs: (type, props) => ({ type, props }),
      },
    },
    true,
  );
  const tree = await page.PublicReviewPage({
    searchParams: Promise.resolve({}),
  });
  const hrefs = [];
  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    if (typeof node.props?.href === "string") hrefs.push(node.props.href);
    const children = node.props?.children;
    if (Array.isArray(children)) children.forEach(walk);
    else walk(children);
  };
  walk(tree);
  assert.equal(maxActive, 2);
  assert.ok(hrefs.includes("/login"));
});
