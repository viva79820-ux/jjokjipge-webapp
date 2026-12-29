import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const ts = createRequire(import.meta.url)("typescript");

function load(file, adapters = {}) {
  const exports = {};
  new Function(
    "require",
    "exports",
    ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
  )((name) => {
    assert.ok(name in adapters, name);
    return adapters[name];
  }, exports);
  return exports;
}

const rules = load("../lib/reviews/rules.ts");
const naver = load("../lib/reviews/naver-links.ts");
const id = "11111111-1111-4111-8111-111111111111";
const version = "2026-11-25T00:00:00.000000+00:00";

test("후기 목록 조건·주소·작성자 표시를 안전하게 만든다", () => {
  assert.deepEqual(rules.parseReviewQuery({}), {
    page: 1,
    status: "",
    counselor: "",
  });
  assert.deepEqual(rules.parseReviewQuery({ page: "2" }), {
    page: 2,
    status: "",
    counselor: "",
  });
  assert.deepEqual(rules.parseReviewQuery({ counselor: id }), {
    page: 1,
    status: "",
    counselor: id,
  });
  assert.deepEqual(rules.parseReviewQuery({ status: "private" }, true), {
    page: 1,
    status: "private",
    counselor: "",
  });
  for (const query of [
    { page: "0" },
    { page: ["1", "2"] },
    { status: "private" },
    { extra: "1" },
    { counselor: "not-a-uuid" },
    { counselor: id, extra: "1" },
  ])
    assert.equal(rules.parseReviewQuery(query), null);
  assert.equal(rules.parseReviewQuery({ counselor: id }, true), null);
  assert.equal(
    rules.reviewListUrl(true, 3, "private"),
    "/admin/reviews?page=3&status=private",
  );
  assert.equal(
    rules.reviewListUrl(false, 1, "", id),
    `/reviews?counselor=${id}`,
  );
  assert.equal(
    rules.reviewListUrl(false, 2, "", id),
    `/reviews?counselor=${id}&page=2`,
  );
  assert.deepEqual(rules.counselorReviewPreview([], 0), {
    reviews: [],
    hasMore: false,
  });
  assert.equal(rules.counselorReviewPreview(["하나", "둘"], 2).hasMore, false);
  assert.deepEqual(
    rules.counselorReviewPreview(["하나", "둘", "셋", "넷", "다섯"], 5),
    { reviews: ["하나", "둘", "셋"], hasMore: true },
  );
  assert.equal(rules.maskReviewAuthor("홍길동"), "홍*동");
  assert.equal(rules.maskReviewAuthor("천사"), "천*");
  assert.equal(rules.maskReviewAuthor("별"), "별*");
  assert.equal(rules.isUuid(id), true);
  assert.equal(rules.isUuid("AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"), false);
});

test("상담사 또는 상품 대상을 구분하고 한국 날짜를 표시한다", () => {
  const base = {
    id,
    counselor_id: id,
    product_id: null,
    author_name_masked: "작*자",
    rating: 5,
    body: "본문",
    is_published: true,
    created_at: "2026-11-24T15:30:00.000Z",
    updated_at: version,
    counselor: { name: "상담사 A" },
    product: null,
  };
  assert.deepEqual(rules.reviewTarget(base), {
    kind: "상담",
    name: "상담사 A",
  });
  assert.deepEqual(
    rules.reviewTarget({
      ...base,
      counselor_id: null,
      product_id: id,
      counselor: null,
      product: { name: "테스트 상품" },
    }),
    { kind: "상품", name: "테스트 상품" },
  );
  assert.equal(rules.formatReviewDate(base.created_at), "2026년 11월 25일");
  assert.equal(rules.formatReviewDate("invalid"), "");
});

test("운영 매장 두 곳의 네이버 방문자 리뷰 주소만 사용한다", () => {
  assert.deepEqual(
    naver.naverReviewLinks.map(({ storeName, placeId, href }) => ({
      storeName,
      placeId,
      href,
    })),
    [
      {
        storeName: "쪽집게천사 사주타로1,2호점",
        placeId: "38642438",
        href: "https://m.place.naver.com/place/38642438/review/visitor",
      },
      {
        storeName: "쪽집게 사주타로 천사3호점",
        placeId: "1420568589",
        href: "https://m.place.naver.com/place/1420568589/review/visitor",
      },
    ],
  );
});

function actionHarness({ admin = true, data = { id }, error = null } = {}) {
  const paths = [];
  const tags = [];
  let dbUses = 0;
  const query = {
    payload: null,
    filters: [],
    update(payload) {
      this.payload = payload;
      return this;
    },
    eq(...args) {
      this.filters.push(args);
      return this;
    },
    select() {
      return this;
    },
    async maybeSingle() {
      return { data, error };
    },
  };
  const actions = load("../lib/reviews/actions.ts", {
    "server-only": {},
    "next/cache": {
      revalidatePath: (path) => paths.push(path),
      updateTag: (tag) => tags.push(tag),
    },
    "./data": {
      REVIEWS_TAG: "reviews",
      counselorReviewsTag: (counselorId) => `reviews:counselor:${counselorId}`,
    },
    "@/lib/admin/auth": {
      requireAdmin: async () => (admin ? { userId: id } : null),
    },
    "@/lib/supabase/admin": {
      createAdminClient: () => ({
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { publish_consent: true },
                error: null,
              }),
            }),
          }),
        }),
      }),
    },
    "@/lib/supabase/server": {
      createClient: async () => {
        dbUses += 1;
        return { from: (table) => (assert.equal(table, "reviews"), query) };
      },
    },
    "./rules": rules,
  });
  return {
    ...actions,
    query,
    paths,
    tags,
    get dbUses() {
      return dbUses;
    },
  };
}

function visibilityForm(extra = {}) {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    id,
    version,
    is_published: "true",
    ...extra,
  }))
    form.set(key, value);
  return form;
}

test("관리자 공개 전환 액션은 권한·입력·버전과 변경 열을 제한한다", async () => {
  const denied = actionHarness({ admin: false });
  assert.equal(
    (await denied.changeReviewVisibility({}, visibilityForm())).state,
    "rejected",
  );
  assert.equal(denied.dbUses, 0);

  const invalid = actionHarness();
  assert.equal(
    (
      await invalid.changeReviewVisibility(
        {},
        visibilityForm({ id: "invalid" }),
      )
    ).state,
    "rejected",
  );
  assert.equal(invalid.dbUses, 0);

  const saved = actionHarness();
  const result = await saved.changeReviewVisibility({}, visibilityForm());
  assert.equal(result.state, "saved");
  assert.deepEqual(saved.query.payload, { is_published: true });
  assert.deepEqual(saved.query.filters, [
    ["id", id],
    ["updated_at", version],
  ]);
  assert.deepEqual(saved.paths, ["/reviews", "/admin/reviews"]);
  assert.deepEqual(saved.tags, ["reviews"]);

  const counselor = actionHarness({
    data: { id, counselor_id: id },
  });
  assert.equal(
    (await counselor.changeReviewVisibility({}, visibilityForm())).state,
    "saved",
  );
  assert.deepEqual(counselor.tags, ["reviews", `reviews:counselor:${id}`]);
  assert.deepEqual(actionHarness({ admin: false }).tags, []);

  const conflict = actionHarness({ data: null });
  assert.equal(
    (await conflict.changeReviewVisibility({}, visibilityForm())).state,
    "conflict",
  );
});

test("공개 목록은 공개 후기만 최신순으로 DB에서 나눈다", async () => {
  const calls = [];
  const query = {
    steps: [],
  };
  for (const method of ["select", "eq", "order", "range"]) {
    query[method] = (...args) => {
      query.steps.push([method, ...args]);
      return query;
    };
  }
  query.then = (resolve) =>
    Promise.resolve({ data: [], error: null, count: 0 }).then(resolve);
  const publicClient = {
    from(table) {
      calls.push(table);
      return query;
    },
  };
  const data = load("../lib/reviews/data.ts", {
    "server-only": {},
    "@/lib/admin/auth": { requireAdmin: async () => ({}) },
    "@/lib/supabase/admin": {},
    "@/lib/points/feature": { isPointsEnabled: () => false },
    "@/lib/supabase/public": { createPublicClient: () => publicClient },
    "@/lib/supabase/server": { createClient: async () => publicClient },
    "./rules": rules,
    "next/cache": { cacheLife() {}, cacheTag() {} },
  });
  await data.reviewList(2);
  assert.deepEqual(calls, ["reviews"]);
  assert.ok(
    query.steps.some(
      (step) =>
        step[0] === "eq" && step[1] === "is_published" && step[2] === true,
    ),
  );
  assert.deepEqual(
    query.steps.filter((step) => step[0] === "order").map((step) => step[1]),
    ["created_at", "id"],
  );
  assert.deepEqual(
    query.steps.find((step) => step[0] === "range"),
    ["range", 20, 39],
  );
});

const otherId = "22222222-2222-4222-8222-222222222222";

function reviewRow(partial) {
  return {
    id,
    counselor_id: id,
    product_id: null,
    author_name_masked: "홍*동",
    rating: 5,
    body: "공개 후기",
    is_published: true,
    created_at: "2026-11-20T00:00:00.000Z",
    updated_at: version,
    counselor: { name: "상담사 A" },
    product: null,
    ...partial,
  };
}

function filteringReviews(rows, { count = undefined } = {}) {
  let created = 0;
  let reads = 0;
  const query = { filters: [], orders: [], bounds: null };
  for (const method of ["select", "eq", "order", "range"]) {
    query[method] = (...args) => {
      if (method === "eq") query.filters.push(args);
      if (method === "order") query.orders.push(args);
      if (method === "range") query.bounds = args;
      return query;
    };
  }
  query.then = (resolve) => {
    let selected = rows.filter((row) =>
      query.filters.every(([key, value]) => row[key] === value),
    );
    selected = [...selected].sort((left, right) => {
      for (const [column, options] of query.orders) {
        if (left[column] === right[column]) continue;
        const compared = left[column] > right[column] ? 1 : -1;
        return options?.ascending === false ? -compared : compared;
      }
      return 0;
    });
    const total = selected.length;
    if (query.bounds)
      selected = selected.slice(query.bounds[0], query.bounds[1] + 1);
    return Promise.resolve({
      data: selected,
      error: null,
      count: count === undefined ? total : count,
    }).then(resolve);
  };
  const data = load("../lib/reviews/data.ts", {
    "server-only": {},
    "@/lib/admin/auth": { requireAdmin: async () => ({}) },
    "@/lib/supabase/admin": {},
    "@/lib/points/feature": { isPointsEnabled: () => false },
    "@/lib/supabase/public": {
      createPublicClient: () => {
        created += 1;
        return {
          from: () => {
            reads += 1;
            return query;
          },
        };
      },
    },
    "@/lib/supabase/server": {
      createClient: async () => ({ from: () => query }),
    },
    "./rules": rules,
    "next/cache": { cacheLife() {}, cacheTag() {} },
  });
  return {
    ...data,
    get created() {
      return created;
    },
    get reads() {
      return reads;
    },
    get bounds() {
      return query.bounds;
    },
  };
}

test("상담사 후기는 그 상담사의 공개 글만 최신순으로 가져오고 없으면 비운다", async () => {
  const rows = [
    reviewRow({
      id: "hidden-new",
      body: "숨긴 후기",
      is_published: false,
      created_at: "2026-11-30T00:00:00.000Z",
    }),
    reviewRow({
      id: "other",
      counselor_id: otherId,
      body: "다른 상담사 후기",
      created_at: "2026-11-29T00:00:00.000Z",
    }),
    reviewRow({
      id: "fifth",
      body: "다섯째",
      created_at: "2026-11-28T00:00:00.000Z",
    }),
    reviewRow({
      id: "fourth",
      body: "넷째",
      created_at: "2026-11-27T00:00:00.000Z",
    }),
    reviewRow({
      id: "third",
      body: "셋째",
      created_at: "2026-11-26T00:00:00.000Z",
    }),
    reviewRow({
      id: "second",
      body: "둘째",
      created_at: "2026-11-25T00:00:00.000Z",
    }),
    reviewRow({
      id: "first",
      body: "첫째",
      created_at: "2026-11-24T00:00:00.000Z",
    }),
  ];
  const listed = await filteringReviews(rows).reviewList(1, id);
  assert.deepEqual(
    listed.data.map((row) => row.id),
    ["fifth", "fourth", "third", "second", "first"],
  );
  assert.equal(listed.count, 5);
  assert.equal(
    listed.data.some(
      (row) => row.is_published === false || row.body === "숨긴 후기",
    ),
    false,
  );
  assert.equal(
    listed.data.some((row) => row.counselor_id !== id),
    false,
  );
  const preview = rules.counselorReviewPreview(listed.data, listed.count);
  assert.deepEqual(
    preview.reviews.map((row) => row.id),
    ["fifth", "fourth", "third"],
  );
  assert.equal(preview.hasMore, true);

  const two = await filteringReviews(
    rows.filter((row) => row.id === "first" || row.id === "second"),
  ).reviewList(1, id);
  const twoPreview = rules.counselorReviewPreview(two.data, two.count);
  assert.deepEqual(
    twoPreview.reviews.map((row) => row.id),
    ["second", "first"],
  );
  assert.equal(twoPreview.hasMore, false);

  const other = await filteringReviews(rows).reviewList(1, otherId);
  assert.deepEqual(
    other.data.map((row) => row.id),
    ["other"],
  );
  assert.equal(
    other.data.some((row) => row.is_published === false),
    false,
  );

  const none = await filteringReviews(
    rows.filter((row) => row.counselor_id !== id || row.is_published === false),
  ).reviewList(1, id);
  assert.deepEqual(none.data, []);
  assert.equal(none.count, 0);
  assert.deepEqual(rules.counselorReviewPreview(none.data, none.count), {
    reviews: [],
    hasMore: false,
  });

  const invalid = filteringReviews(rows);
  await assert.rejects(
    () => invalid.reviewList(1, "not-a-uuid"),
    /후기 목록 조건이 올바르지 않습니다/,
  );
  assert.equal(invalid.created, 0);

  const missingCount = await filteringReviews([reviewRow({ id: "only" })], {
    count: null,
  }).reviewList(1, id);
  assert.equal(missingCount.data.length, 1);
  assert.equal(missingCount.count, 1);
});

test("상담사 상세 미리보기는 공개 최신 3건과 3건 초과 여부만 읽는다", async () => {
  const rows = [
    reviewRow({
      id: "hidden-new",
      body: "숨긴 후기",
      is_published: false,
      created_at: "2026-11-30T00:00:00.000Z",
    }),
    reviewRow({
      id: "other",
      counselor_id: otherId,
      body: "다른 상담사",
      created_at: "2026-11-29T00:00:00.000Z",
    }),
    reviewRow({ id: "fourth", created_at: "2026-11-28T00:00:00.000Z" }),
    reviewRow({ id: "third", created_at: "2026-11-27T00:00:00.000Z" }),
    reviewRow({ id: "second", created_at: "2026-11-26T00:00:00.000Z" }),
    reviewRow({ id: "first", created_at: "2026-11-25T00:00:00.000Z" }),
  ];
  const many = filteringReviews(rows);
  const preview = await many.counselorPublicReviewPreview(id);
  assert.deepEqual(
    preview.reviews.map((row) => row.id),
    ["fourth", "third", "second"],
  );
  assert.equal(preview.hasMore, true);
  assert.deepEqual(many.bounds, [0, 3]);
  assert.equal(many.reads, 1);
  assert.equal(many.created, 1);

  const two = filteringReviews(
    rows.filter((row) => row.id === "first" || row.id === "second"),
  );
  const short = await two.counselorPublicReviewPreview(id);
  assert.deepEqual(
    short.reviews.map((row) => row.id),
    ["second", "first"],
  );
  assert.equal(short.hasMore, false);
  assert.equal(two.reads, 1);
});

test("상담사 상세는 후기 카드와 없음 안내를 쓰고 준비 중 문구를 두지 않는다", () => {
  const page = readFileSync(
    new URL("../app/(site)/consult/[id]/page.tsx", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const reviews = readFileSync(
    new URL("../components/reviews/public-page.tsx", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  assert.match(page, /ReviewCard/);
  assert.match(page, /counselorPublicReviewPreview\(counselor\.recordId\)/);
  assert.doesNotMatch(page, /reviewList\(/);
  assert.match(
    page,
    /아직 후기가 없어요\. 상담이 끝나면 후기를 남길 수 있어요\./,
  );
  assert.match(page, /후기 모두 보기/);
  assert.match(page, /preview\.hasMore/);
  const list = reviews.slice(
    reviews.indexOf("const filters = parseReviewQuery"),
    reviews.indexOf("const writeHref"),
  );
  assert.match(list, /Promise\.all\(\[/);
  assert.match(list, /reviewList\(filters\.page, filters\.counselor\)/);
  assert.match(list, /getMember\(\)/);
  assert.equal(list.includes("await reviewList"), false);
  assert.equal(list.includes("await getMember"), false);
  assert.match(reviews, /await connection\(\)/);
  assert.equal(reviews.includes("use cache"), false);
  assert.doesNotMatch(page, /상담 후기는 준비 중이에요/);
  assert.match(reviews, /filters\.counselor/);
  assert.match(reviews, /선택한 상담사의 공개 후기만 보여 드려요/);
});

test("홈·관리자에서 후기 화면으로 진입하고 외부 링크를 새 창으로 연다", () => {
  const home = readFileSync(
    new URL("../components/home/directory.tsx", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const menu = readFileSync(
    new URL("../components/admin/menu-tabs.tsx", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const page = readFileSync(
    new URL("../components/reviews/public-page.tsx", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  assert.match(home, /href="\/reviews"/);
  assert.match(home, /상담 후기 보기/);
  assert.match(menu, /\["후기", "\/admin\/reviews"\]/);
  assert.match(page, /target="_blank"/);
  assert.match(page, /rel="noopener noreferrer"/);
  assert.match(page, /공개에 동의한 상담 후기만 보여 드려요/);
  assert.doesNotMatch(page, /상담·상품 후기/);
  assert.doesNotMatch(page, /fetch\(|크롤/);
});
