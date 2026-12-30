import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const memberId = "22222222-2222-4222-8222-222222222222";
const otherId = "33333333-3333-4333-8333-333333333333";
const accountId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const otherAccountId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const read = (path) =>
  readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

function load(file, imports = {}) {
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
    if (Object.hasOwn(imports, name)) return imports[name];
    throw new Error(`unexpected import: ${name}`);
  }, exports);
  return exports;
}

function featureModule() {
  return load("../lib/points/feature.ts");
}

function memberModule(client) {
  return load("../lib/points/member.ts", {
    "@/lib/supabase/admin": { createAdminClient: () => client },
  });
}

function tx(overrides = {}) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    account_id: accountId,
    type: "grant",
    paid_amount: 0,
    free_amount: 1000,
    reason: "가입 축하",
    ref_type: "signup",
    created_at: "2026-12-29T04:25:00.000Z",
    created_by: "99999999-9999-4999-8999-999999999999",
    ...overrides,
  };
}

function mockDb({
  summary = {
    paid_balance: 3000,
    free_balance: 1000,
    expiring_amount: 500,
    next_expires_at: "2027-01-10T00:00:00.000Z",
  },
  summaryError = null,
  account = { id: accountId, user_id: memberId },
  accountError = null,
  transactions = [tx()],
  historyError = null,
} = {}) {
  const calls = [];
  const client = {
    rpc(name, args) {
      calls.push({ kind: "rpc", name, args });
      return Promise.resolve({
        data: summaryError ? null : [summary],
        error: summaryError,
      });
    },
    from(table) {
      const query = {
        table,
        filters: [],
        columns: "",
        orders: [],
        range: null,
      };
      const builder = {
        select(columns) {
          query.columns = columns;
          return builder;
        },
        eq(column, value) {
          query.filters.push([column, value]);
          return builder;
        },
        order(column, options) {
          query.orders.push([column, options]);
          return builder;
        },
        range(from, to) {
          query.range = [from, to];
          calls.push({ kind: "query", ...query });
          if (table === "point_transactions") {
            return Promise.resolve({
              data: historyError ? null : transactions,
              error: historyError,
            });
          }
          return builder;
        },
        maybeSingle() {
          calls.push({ kind: "query", ...query });
          if (table !== "point_accounts") {
            return Promise.resolve({ data: null, error: { message: "table" } });
          }
          const userFilter = query.filters.find(
            ([column]) => column === "user_id",
          );
          if (accountError) {
            return Promise.resolve({ data: null, error: accountError });
          }
          if (!account || userFilter?.[1] !== account.user_id) {
            return Promise.resolve({ data: null, error: null });
          }
          return Promise.resolve({ data: account, error: null });
        },
      };
      return builder;
    },
  };
  return { client, calls };
}

test("포인트 스위치는 1일 때만 켜진다", () => {
  const previous = process.env.POINTS_ENABLED;
  const { isPointsEnabled } = featureModule();
  try {
    delete process.env.POINTS_ENABLED;
    assert.equal(isPointsEnabled(), false);
    process.env.POINTS_ENABLED = "true";
    assert.equal(isPointsEnabled(), false);
    process.env.POINTS_ENABLED = "1";
    assert.equal(isPointsEnabled(), true);
  } finally {
    if (previous === undefined) delete process.env.POINTS_ENABLED;
    else process.env.POINTS_ENABLED = previous;
  }
});

test("잔액과 내역은 로그인 회원 계정으로만 읽고 관리자 id는 빼 둔다", async () => {
  const db = mockDb();
  const points = memberModule(db.client);
  const summary = await points.getMemberPointSummary(memberId);
  const history = await points.getMemberPointHistory(memberId, "1");
  assert.equal(summary.ok, true);
  assert.equal(summary.data.totalBalance, 4000);
  assert.equal(summary.data.paidBalance, 3000);
  assert.equal(summary.data.freeBalance, 1000);
  assert.equal(summary.data.expiringAmount, 500);
  assert.equal(history.ok, true);
  assert.equal(history.data.items.length, 1);
  assert.equal(history.data.items[0].typeLabel, "받음");
  assert.equal(history.data.items[0].amountLabel, "+1,000포인트");
  assert.equal(history.data.items[0].refLabel, "회원가입");
  assert.equal(history.data.items[0].reason, "가입 축하");
  assert.match(history.data.items[0].createdAtLabel, /2026년 12월 29일/);
  const rpc = db.calls.find((call) => call.kind === "rpc");
  assert.equal(rpc.name, "get_point_summary");
  assert.deepEqual(rpc.args, { p_user_id: memberId });
  const accountQuery = db.calls.find(
    (call) => call.kind === "query" && call.table === "point_accounts",
  );
  assert.deepEqual(accountQuery.filters, [["user_id", memberId]]);
  assert.equal(accountQuery.columns.includes("created_by"), false);
  const historyQuery = db.calls.find(
    (call) => call.kind === "query" && call.table === "point_transactions",
  );
  assert.deepEqual(historyQuery.filters, [["account_id", accountId]]);
  assert.equal(historyQuery.columns.includes("created_by"), false);
  assert.equal(historyQuery.columns.includes("request_key"), false);
  assert.deepEqual(historyQuery.range, [0, 20]);
});

test("다른 회원 계정과 내역은 조회 결과에 나오지 않는다", async () => {
  const db = mockDb({
    account: { id: otherAccountId, user_id: otherId },
    transactions: [
      tx({
        id: "44444444-4444-4444-8444-444444444444",
        account_id: otherAccountId,
        reason: "다른 회원 지급",
      }),
    ],
  });
  const points = memberModule(db.client);
  const history = await points.getMemberPointHistory(memberId, 1);
  assert.equal(history.ok, true);
  assert.deepEqual(history.data.items, []);
  const accountQuery = db.calls.find(
    (call) => call.kind === "query" && call.table === "point_accounts",
  );
  assert.deepEqual(accountQuery.filters, [["user_id", memberId]]);
  assert.equal(
    db.calls.some(
      (call) =>
        call.kind === "query" &&
        call.table === "point_transactions" &&
        call.filters.some(([, value]) => value === otherAccountId),
    ),
    false,
  );
});

test("계정이 없으면 잔액 0과 빈 내역이고 조회 실패는 0으로 바꾸지 않는다", async () => {
  const empty = memberModule(
    mockDb({
      summary: {
        paid_balance: 0,
        free_balance: 0,
        expiring_amount: 0,
        next_expires_at: null,
      },
      account: null,
      transactions: [],
    }).client,
  );
  const summary = await empty.getMemberPointSummary(memberId);
  const history = await empty.getMemberPointHistory(memberId, 1);
  assert.equal(summary.ok, true);
  assert.equal(summary.data.totalBalance, 0);
  assert.deepEqual(history.data.items, []);

  const failedSummary = memberModule(
    mockDb({ summaryError: { message: "down" } }).client,
  );
  const failedHistory = memberModule(
    mockDb({ historyError: { message: "down" } }).client,
  );
  assert.deepEqual(await failedSummary.getMemberPointSummary(memberId), {
    ok: false,
  });
  assert.deepEqual(await failedHistory.getMemberPointHistory(memberId, 1), {
    ok: false,
  });
});

test("사용과 만료 사유는 숨기고 나머지 이름과 부호를 맞춘다", async () => {
  const rows = [
    tx({
      id: "11111111-1111-4111-8111-111111111101",
      type: "spend",
      paid_amount: 200,
      free_amount: 300,
      reason: "spend",
      ref_type: "reservation",
    }),
    tx({
      id: "11111111-1111-4111-8111-111111111102",
      type: "restore",
      paid_amount: 200,
      free_amount: 0,
      reason: "예약 취소",
      ref_type: "saju_order",
    }),
    tx({
      id: "11111111-1111-4111-8111-111111111103",
      type: "revoke",
      paid_amount: 0,
      free_amount: 100,
      reason: "오지급 회수",
      ref_type: null,
    }),
    tx({
      id: "11111111-1111-4111-8111-111111111104",
      type: "expire",
      paid_amount: 50,
      free_amount: 0,
      reason: "expire",
      ref_type: null,
    }),
    tx({
      id: "11111111-1111-4111-8111-111111111105",
      type: "grant",
      paid_amount: 10000,
      free_amount: 0,
      reason: "충전",
      ref_type: "point_charge",
    }),
    tx({
      id: "11111111-1111-4111-8111-111111111106",
      type: "spend",
      paid_amount: 0,
      free_amount: 700,
      reason: "spend",
      ref_type: "saju_chat_order",
    }),
    tx({
      id: "11111111-1111-4111-8111-111111111107",
      type: "grant",
      paid_amount: 0,
      free_amount: 500,
      reason: "후기 감사",
      ref_type: "review",
    }),
  ];
  const points = memberModule(mockDb({ transactions: rows }).client);
  const history = await points.getMemberPointHistory(memberId, 1);
  assert.equal(history.ok, true);
  assert.deepEqual(
    history.data.items.map((item) => [
      item.typeLabel,
      item.amountLabel,
      item.refLabel,
      item.reason,
    ]),
    [
      ["사용", "-500포인트", "전화상담", null],
      ["돌려받음", "+200포인트", "AI 사주 결과지", "예약 취소"],
      ["회수", "-100포인트", null, "오지급 회수"],
      ["기간 만료", "-50포인트", null, null],
      ["받음", "+10,000포인트", "포인트 충전", "충전"],
      ["사용", "-700포인트", "AI 대화 상담권", null],
      ["받음", "+500포인트", "후기 작성", "후기 감사"],
    ],
  );
});

test("충전 환불과 환불 취소의 부호를 구분하고 내부 사유는 숨긴다", async () => {
  const rows = [
    tx({
      type: "refund",
      paid_amount: 30_000,
      free_amount: 900,
      reason: "관리자 전용 환불 사유",
      ref_type: "point_charge",
    }),
    tx({
      id: otherId,
      type: "refund_cancel",
      paid_amount: 30_000,
      free_amount: 900,
      reason: "포인트 충전 환불 취소",
      ref_type: "point_charge",
    }),
    tx({ id: accountId }),
  ];
  const points = memberModule(mockDb({ transactions: rows }).client);
  const history = await points.getMemberPointHistory(memberId, "1");
  assert.equal(history.ok, true);
  assert.deepEqual(
    history.data.items.map(({ typeLabel, amountLabel, refLabel, reason }) => [
      typeLabel,
      amountLabel,
      refLabel,
      reason,
    ]),
    [
      ["충전 환불", "-30,900포인트", "포인트 충전", null],
      ["환불 취소", "+30,900포인트", "포인트 충전", null],
      ["받음", "+1,000포인트", "회원가입", "가입 축하"],
    ],
  );
});

test("정말 모르는 거래 종류는 회원 내역의 조회 오류로 표시한다", async () => {
  for (const type of ["future_transaction", "constructor"]) {
    const points = memberModule(
      mockDb({ transactions: [tx(), tx({ type, id: otherId })] }).client,
    );
    assert.deepEqual(await points.getMemberPointHistory(memberId, "1"), {
      ok: false,
    });
  }
});

test("내역은 최근 순 20개씩 읽고 다음 쪽이 있는지 표시한다", async () => {
  const rows = Array.from({ length: 21 }, (_, index) =>
    tx({
      id: `11111111-1111-4111-8111-${String(index + 1).padStart(12, "0")}`,
      free_amount: index + 1,
      reason: `내역 ${index + 1}`,
    }),
  );
  const db = mockDb({ transactions: rows });
  const points = memberModule(db.client);
  const history = await points.getMemberPointHistory(memberId, "2");
  assert.equal(history.ok, true);
  assert.equal(history.data.page, 2);
  assert.equal(history.data.items.length, 20);
  assert.equal(history.data.hasNext, true);
  const historyQuery = db.calls.find(
    (call) => call.kind === "query" && call.table === "point_transactions",
  );
  assert.deepEqual(historyQuery.range, [20, 40]);
});

test("포인트 화면은 세션을 쓰고 충전 스위치가 켜졌을 때만 버튼을 둔다", () => {
  const page = read("../app/(site)/mypage/points/page.tsx");
  const loading = read("../app/(site)/mypage/points/loading.tsx");
  const mypage = read("../app/(site)/mypage/page.tsx");
  const history = read("../components/member-auth/point-history.tsx");
  const member = read("../lib/points/member.ts");
  const feature = read("../lib/points/feature.ts");

  assert.match(feature, /process\.env\.POINTS_ENABLED === "1"/);
  assert.match(page, /if \(!isPointsEnabled\(\)\) notFound\(\)/);
  assert.match(loading, /if \(!isPointsEnabled\(\)\) notFound\(\)/);
  assert.match(page, /gateMemberPage\(\)/);
  assert.match(page, /getMemberPointSummary\(member\.id\)/);
  assert.match(page, /getMemberPointHistory\(member\.id, page\)/);
  assert.equal(page.includes("searchParams.user"), false);
  assert.equal(page.includes("user_id"), false);
  assert.match(mypage, /isPointsEnabled\(\)/);
  assert.match(mypage, /getMemberPointOverview\(member\.id\)/);
  assert.match(mypage, /href="\/mypage\/points"/);
  assert.match(mypage, /pointsEnabled\s*\?/);
  assert.match(
    page,
    /isPointChargeEnabled\(\) && \(\s*<Button href="\/mypage\/points\/charge"/,
  );
  assert.doesNotMatch(mypage + history, /충전하기|충전 예정/);
  assert.match(history, /다음 쪽 보기/);
  assert.match(history, /30일 안에 끝나는 포인트/);
  assert.match(history, /이용 내역이 없어요/);
  assert.match(history, /포인트를 불러오지 못했어요/);
  assert.equal(member.includes("created_by"), false);
  assert.match(member, /createAdminClient/);
  assert.match(member, /\.eq\("user_id", memberId\)/);
  assert.match(member, /\.eq\("account_id", account\.accountId\)/);
  assert.equal(page.includes("export const dynamic"), false);
  assert.equal(page.includes("export const instant"), false);
});
