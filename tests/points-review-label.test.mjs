import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const read = (file) =>
  readFileSync(new URL(`../${file}`, import.meta.url), "utf8").replace(
    /\r\n/g,
    "\n",
  );

function load(file, adapters = {}) {
  const exports = {};
  new Function(
    "require",
    "exports",
    ts.transpileModule(read(file), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    }).outputText,
  )((name) => {
    if (name === "server-only") return {};
    if (Object.hasOwn(adapters, name)) return adapters[name];
    throw new Error(`unexpected import: ${name}`);
  }, exports);
  return exports;
}

const rules = load("lib/reviews/rules.ts");
const id = "11111111-1111-4111-8111-111111111111";
const otherId = "22222222-2222-4222-8222-222222222222";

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

function reviewData({ enabled, publicDb, adminDb, sessionDb } = {}) {
  return load("lib/reviews/data.ts", {
    "next/cache": { cacheLife() {}, cacheTag() {} },
    "@/lib/admin/auth": { requireAdmin: async () => ({ userId: id }) },
    "@/lib/points/feature": { isPointsEnabled: () => enabled },
    "@/lib/supabase/admin": { createAdminClient: adminDb },
    "@/lib/supabase/public": { createPublicClient: publicDb },
    "@/lib/supabase/server": { createClient: sessionDb },
    "./rules": rules,
  });
}

function rewardModule({ enabled, rpc }) {
  const calls = [];
  const commonjs = load("lib/points/review-reward.ts", {
    "@/lib/points/feature": { isPointsEnabled: () => enabled },
    "./feature": { isPointsEnabled: () => enabled },
    "@/lib/supabase/admin": {
      createAdminClient: () => ({
        rpc(name) {
          calls.push(name);
          return rpc(name);
        },
      }),
    },
  });
  return { ...commonjs, calls };
}

test("스위치가 꺼지면 조회 칸은 기준과 같고 보상 조회는 DB를 부르지 않는다", async () => {
  assert.equal(rules.reviewColumnsFor(false), rules.reviewColumns);
  assert.equal(rules.adminReviewColumnsFor(false), rules.adminReviewColumns);
  assert.equal(rules.reviewColumns.includes("point_rewarded"), false);
  assert.equal(rules.adminReviewColumns.includes("point_rewarded"), false);

  const seen = [];
  const db = queryClient((request) => {
    seen.push(request.columns.join(","));
    return { data: [], count: 0 };
  });
  const data = reviewData({
    enabled: false,
    publicDb: () => db,
    adminDb: () => db,
    sessionDb: async () => db,
  });
  await data.reviewList(1);
  await data.counselorPublicReviewPreview(id);
  await data.adminReviewList(1, "");
  assert.deepEqual(seen, [
    rules.reviewColumns,
    rules.reviewColumns,
    rules.adminReviewColumns,
  ]);

  const reward = rewardModule({
    enabled: false,
    rpc: async () => {
      throw new Error("db");
    },
  });
  assert.equal(await reward.getReviewRewardPoints(), 0);
  assert.deepEqual(reward.calls, []);
});

test("스위치가 켜지면 공개·상담사·관리자 조회에 point_rewarded를 더한다", async () => {
  assert.equal(
    rules.reviewColumnsFor(true),
    `${rules.reviewColumns},point_rewarded`,
  );
  assert.equal(
    rules.adminReviewColumnsFor(true),
    `${rules.adminReviewColumns},point_rewarded`,
  );

  const seen = [];
  const publicRow = {
    id,
    counselor_id: id,
    product_id: null,
    rating: 5,
    body: "가상 후기",
    created_at: "2026-12-29T00:00:00.000Z",
    author_name_masked: "가*상",
    point_rewarded: true,
    counselor: { name: "상담사 A" },
    product: null,
  };
  const adminRow = {
    id,
    counselor_id: null,
    product_id: otherId,
    rating: 4,
    body: "가상 관리 후기",
    created_at: "2026-12-29T00:00:00.000Z",
    author_name: "가상작성",
    is_published: true,
    publish_consent: true,
    updated_at: "2026-12-29T00:00:00.000Z",
    point_rewarded: false,
  };
  const data = reviewData({
    enabled: true,
    publicDb: () =>
      queryClient((request) => {
        seen.push(request.columns.join(","));
        return { data: [publicRow], count: 1 };
      }),
    adminDb: () =>
      queryClient((request) => {
        seen.push(request.columns.join(","));
        return { data: [adminRow], count: 1 };
      }),
    sessionDb: async () =>
      queryClient(() => ({ data: [{ id: otherId, name: "상품" }] })),
  });
  const listed = await data.reviewList(1);
  const preview = await data.counselorPublicReviewPreview(id);
  const admin = await data.adminReviewList(1, "");
  assert.equal(listed.data[0].point_rewarded, true);
  assert.equal(preview.reviews[0].point_rewarded, true);
  assert.equal(admin.data[0].point_rewarded, false);
  assert.deepEqual(seen, [
    `${rules.reviewColumns},point_rewarded`,
    `${rules.reviewColumns},point_rewarded`,
    `${rules.adminReviewColumns},point_rewarded`,
  ]);
});

test("받은 후기만 카드 맨 위에 포인트 지급 배지를 둔다", () => {
  const card = read("components/reviews/card.tsx");
  const badgeAt = card.indexOf("포인트 지급");
  const nameAt = card.indexOf("{target.name}");
  const starsAt = card.indexOf("<ReviewStars");
  const bodyAt = card.indexOf("{review.body}");
  assert.ok(badgeAt > 0);
  assert.ok(badgeAt < nameAt);
  assert.ok(badgeAt < starsAt);
  assert.ok(badgeAt < bodyAt);
  assert.match(card, /review\.point_rewarded === true/);
  assert.match(card, /<Badge>포인트 지급<\/Badge>/);
  assert.doesNotMatch(card, /details|더보기|펼치/);
});

test("후기 보상 포인트는 설정값을 읽고 실패나 이상한 값은 0이다", async () => {
  const ok = rewardModule({
    enabled: true,
    rpc: async (name) => {
      assert.equal(name, "get_point_settings");
      return { data: [{ review_points: 500 }], error: null };
    },
  });
  assert.equal(await ok.getReviewRewardPoints(), 500);

  const zero = rewardModule({
    enabled: true,
    rpc: async () => ({ data: [{ review_points: 0 }], error: null }),
  });
  assert.equal(await zero.getReviewRewardPoints(), 0);

  const failed = rewardModule({
    enabled: true,
    rpc: async () => ({ data: null, error: { message: "missing" } }),
  });
  assert.equal(await failed.getReviewRewardPoints(), 0);

  for (const value of [null, -1, 1.5, "abc", 10001, undefined]) {
    const weird = rewardModule({
      enabled: true,
      rpc: async () => ({ data: [{ review_points: value }], error: null }),
    });
    assert.equal(await weird.getReviewRewardPoints(), 0);
  }

  const thrown = rewardModule({
    enabled: true,
    rpc: async () => {
      throw new Error("down");
    },
  });
  assert.equal(await thrown.getReviewRewardPoints(), 0);
});

test("새로 쓰기만 보상 안내를 넣고 고치기·저장 동작은 그대로다", () => {
  const form = read("components/member-auth/review-form.tsx");
  const createPage = read(
    "app/(site)/mypage/reviews/new/[reservationId]/page.tsx",
  );
  const editPage = read("app/(site)/mypage/reviews/[reviewId]/edit/page.tsx");
  const actions = read("lib/reviews/member-actions.ts");
  assert.match(createPage, /getReviewRewardPoints/);
  assert.match(createPage, /rewardPoints=\{await getReviewRewardPoints\(\)\}/);
  assert.doesNotMatch(editPage, /getReviewRewardPoints|rewardPoints|포인트/);
  assert.match(form, /mode === "create" && rewardPoints > 0/);
  assert.match(
    form,
    /후기를 쓰면 \$\{rewardPoints\.toLocaleString\("ko-KR"\)\}포인트를 드려요\. 별점과 상관없이 예약 하나에 한 번만 드려요\. 공개 후기에는 ‘포인트 지급’이 표시돼요\./,
  );
  const noticeAt = form.indexOf("후기를 쓰면");
  const buttonAt = form.indexOf('mode === "create" ? "후기 등록"');
  assert.ok(noticeAt > 0 && noticeAt < buttonAt);
  assert.match(actions, /createMyReview/);
  assert.match(actions, /updateMyReview/);
  assert.doesNotMatch(
    actions,
    /point_rewarded|getReviewRewardPoints|grant_points/,
  );
});
