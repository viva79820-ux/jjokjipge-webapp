import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const ts = createRequire(import.meta.url)("typescript");
const read = (file) =>
  readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

function load(file, adapters = {}) {
  const { outputText } = ts.transpileModule(read(file), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const exports = {};
  new Function("require", "exports", outputText)((name) => {
    assert.ok(Object.hasOwn(adapters, name), name);
    return adapters[name];
  }, exports);
  return exports;
}

const rules = load("lib/reviews/rules.ts");
const id = "11111111-1111-4111-8111-111111111111";
const otherId = "22222222-2222-4222-8222-222222222222";
const version = "2026-12-21T00:00:00.000000+00:00";

function queryClient(run) {
  return {
    from(table) {
      const request = { table, filters: [] };
      const query = {
        select(columns) {
          request.columns = columns.split(",");
          return query;
        },
        eq(...filter) {
          request.filters.push(filter);
          return query;
        },
        in(...filter) {
          request.filters.push(filter);
          return query;
        },
        order() {
          return query;
        },
        range() {
          return query;
        },
        update(payload) {
          request.payload = payload;
          return query;
        },
        maybeSingle() {
          return run(request);
        },
        then(resolve, reject) {
          return Promise.resolve()
            .then(() => run(request))
            .then(resolve, reject);
        },
      };
      return query;
    },
  };
}

function reviewData({ requireAdmin, publicDb, adminDb, sessionDb } = {}) {
  return load("lib/reviews/data.ts", {
    "server-only": {},
    "next/cache": { cacheLife() {}, cacheTag() {} },
    "@/lib/admin/auth": { requireAdmin },
    "@/lib/points/feature": { isPointsEnabled: () => false },
    "@/lib/supabase/admin": { createAdminClient: adminDb },
    "@/lib/supabase/public": { createPublicClient: publicDb },
    "@/lib/supabase/server": { createClient: sessionDb },
    "./rules": rules,
  });
}

test("공개 목록과 상담사 상세는 가린 이름만 읽고 카드에서 그대로 표시한다", async () => {
  let requests = 0;
  const row = { id, author_name_masked: "모***값" };
  const db = queryClient(({ table, columns, filters }) => {
    assert.equal(table, "reviews");
    assert.ok(columns.includes("author_name_masked"));
    assert.ok(!columns.includes("author_name") && !columns.includes("*"));
    assert.deepEqual(filters, [
      ["is_published", true],
      ["counselor_id", id],
    ]);
    requests += 1;
    return { data: [row], count: 1 };
  });
  const data = reviewData({ publicDb: () => db });
  assert.deepEqual((await data.reviewList(1, id)).data, [row]);
  assert.deepEqual((await data.counselorPublicReviewPreview(id)).reviews, [
    row,
  ]);
  assert.equal(requests, 2);
  assert.match(
    read("components/reviews/card.tsx"),
    /props\.review\.author_name_masked/,
  );
  assert.doesNotMatch(read("components/reviews/card.tsx"), /maskReviewAuthor/);
});

test("내 후기는 기존 본인 목록의 ID로 세션에서 마스킹 열만 더 읽는다", async () => {
  const calls = [];
  const review = {
    id,
    reservation_id: otherId,
    counselor_id: null,
    counselor_name: null,
    rating: 5,
    body: "비공개 후기",
    is_published: false,
    publish_consent: false,
    hidden_by_admin: false,
    created_at: version,
    updated_at: version,
  };
  const db = queryClient((request) => {
    calls.push(request);
    return { data: [{ id, author_name_masked: "가*명" }] };
  });
  db.rpc = (name) => {
    assert.equal(name, "list_my_reviews");
    calls.push(name);
    return { data: [review] };
  };
  const member = load("lib/reviews/member-data.ts", {
    "server-only": {},
    "@/lib/supabase/server": { createClient: async () => db },
    "./rules": rules,
    "./member-rules": load("lib/reviews/member-rules.ts", { "./rules": rules }),
  });
  assert.deepEqual(await member.listMyReviewsWithAuthors(), [
    { ...review, author_name_masked: "가*명" },
  ]);
  assert.deepEqual(calls, [
    "list_my_reviews",
    {
      table: "reviews",
      columns: ["id", "author_name_masked"],
      filters: [["id", [id]]],
    },
  ]);
  assert.match(
    read("components/member-auth/my-reviews.tsx"),
    /review\.author_name_masked/,
  );
});

test("검증된 관리자만 서비스 역할로 원명을 읽고 대상 이름은 세션으로 읽는다", async () => {
  const trace = [];
  let allowed = false;
  const data = reviewData({
    requireAdmin: async () => {
      trace.push("권한 확인");
      return allowed ? { userId: id } : null;
    },
    adminDb: () =>
      queryClient(({ table, columns }) => {
        trace.push("서비스 읽기");
        assert.equal(table, "reviews");
        assert.ok(columns.includes("author_name"));
        assert.ok(columns.includes("publish_consent"));
        for (const column of [
          "*",
          "author_id",
          "reservation_id",
          "author_name_masked",
        ])
          assert.ok(!columns.includes(column));
        return {
          data: [{ id, product_id: otherId, author_name: "원본 이름" }],
          count: 1,
        };
      }),
    sessionDb: async () =>
      queryClient(({ table, columns, filters }) => {
        trace.push("세션 읽기");
        assert.equal(table, "products");
        assert.deepEqual(columns, ["id", "name"]);
        assert.deepEqual(filters, [["id", [otherId]]]);
        return { data: [{ id: otherId, name: "상품" }] };
      }),
  });
  assert.equal(await data.adminReviewList(1, ""), null);
  assert.deepEqual(trace, ["권한 확인"]);
  allowed = true;
  const result = await data.adminReviewList(1, "");
  assert.equal(result.data[0].author_name, "원본 이름");
  assert.deepEqual(result.data[0].product, { name: "상품" });
  assert.deepEqual(trace, [
    "권한 확인",
    "권한 확인",
    "서비스 읽기",
    "세션 읽기",
  ]);
});

test("미동의 후기 공개를 서버에서 막고 관리자 공개 버튼을 숨긴다", async () => {
  let consent = false;
  let reads = 0;
  let writes = 0;
  const actions = load("lib/reviews/actions.ts", {
    "server-only": {},
    "next/cache": { revalidatePath() {}, updateTag() {} },
    "@/lib/admin/auth": { requireAdmin: async () => ({ userId: id }) },
    "@/lib/supabase/admin": {
      createAdminClient: () =>
        queryClient(({ table, columns, filters }) => {
          reads += 1;
          assert.equal(table, "reviews");
          assert.deepEqual(columns, ["publish_consent"]);
          assert.deepEqual(filters, [["id", id]]);
          return { data: { publish_consent: consent } };
        }),
    },
    "@/lib/supabase/server": {
      createClient: async () =>
        queryClient(({ payload }) => {
          writes += 1;
          if (payload.is_published)
            return {
              error: {
                code: "23514",
                message: "reviews_published_requires_consent",
              },
            };
          return { data: { id } };
        }),
    },
    "./data": { REVIEWS_TAG: "reviews", counselorReviewsTag: () => "" },
    "./rules": rules,
  });
  const form = new FormData();
  form.set("id", id);
  form.set("version", version);
  form.set("is_published", "true");
  const rejected = {
    state: "rejected",
    message: "손님이 공개에 동의하지 않은 후기입니다.",
  };
  assert.deepEqual(await actions.changeReviewVisibility({}, form), rejected);
  consent = null;
  assert.deepEqual(await actions.changeReviewVisibility({}, form), rejected);
  assert.equal(writes, 0);

  consent = true;
  assert.deepEqual(await actions.changeReviewVisibility({}, form), rejected);
  assert.equal(writes, 1);
  form.set("is_published", "false");
  assert.equal((await actions.changeReviewVisibility({}, form)).state, "saved");
  assert.equal(reads, 3);
  assert.equal(writes, 2);
  const page = read("components/admin/reviews-page.tsx");
  assert.match(
    page,
    /!review\.is_published && review\.publish_consent !== true/,
  );
  assert.equal(
    page.match(/<AdminReviewVisibility review=\{review\}/g)?.length,
    2,
  );
});
