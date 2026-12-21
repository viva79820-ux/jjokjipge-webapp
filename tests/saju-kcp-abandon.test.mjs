import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const ts = createRequire(import.meta.url)("typescript");
const compiled = ts.transpileModule(
  readFileSync(
    new URL("../lib/ai-saju/kcp-abandon.ts", import.meta.url),
    "utf8",
  ),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;

const id = "40000000-0000-4000-8000-000000000001";
const requestKey = "40000000-0000-4000-8000-000000000002";
const memberId = "40000000-0000-4000-8000-000000000003";
const anotherId = "40000000-0000-4000-8000-000000000004";
const startedAt = "2026-12-21T04:50:00Z";
const failed = { order: id, result: "failed", code: "cancelled" };

function fixture({
  values = {},
  cookie = requestKey,
  user = { id: memberId },
  approvalWins = false,
} = {}) {
  const row = {
    id,
    request_key: requestKey,
    user_id: memberId,
    payment_method: "kcp_test",
    payment_status: "pending",
    kcp_tno: null,
    kcp_approval_started_at: null,
    ...values,
  };
  const updates = [];
  const modules = {
    "server-only": {},
    "next/server": { connection: async () => undefined },
    "next/headers": {
      cookies: async () => ({
        get: (name) =>
          name === `saju_kcp_checkout_${id}` && cookie
            ? { value: cookie }
            : undefined,
      }),
    },
    "@/lib/supabase/server": {
      createClient: async () => ({
        auth: { getUser: async () => ({ data: { user }, error: null }) },
      }),
    },
    "@/lib/supabase/admin": {
      createAdminClient: () => ({
        from: (table) => ({
          update(patch) {
            const filters = {};
            const query = {
              eq(column, value) {
                filters[column] = ["eq", value];
                return query;
              },
              in(column, values) {
                filters[column] = ["in", values];
                return query;
              },
              is(column, value) {
                filters[column] = ["is", value];
                return query;
              },
              select(columns) {
                assert.equal(columns, "id");
                return query;
              },
              async maybeSingle() {
                updates.push({ table, patch, filters });
                if (approvalWins) row.kcp_approval_started_at = startedAt;
                const match = Object.entries(filters).every(
                  ([column, [op, value]]) =>
                    op === "in"
                      ? value.includes(row[column])
                      : row[column] === value,
                );
                if (!match) return { data: null, error: null };
                Object.assign(row, patch);
                return { data: { id: row.id }, error: null };
              },
            };
            return query;
          },
        }),
      }),
    },
  };
  const exports = {};
  new Function("require", "exports", compiled)((name) => {
    assert.ok(Object.hasOwn(modules, name), name);
    return modules[name];
  }, exports);
  return { abandon: exports.abandonSajuKcpOrder, row, updates };
}

for (const [kind, table, owner] of [
  ["report", "saju_orders", { request_key: ["eq", requestKey] }],
  ["chat", "saju_chat_orders", { user_id: ["eq", memberId] }],
]) {
  const label = kind === "report" ? "결과지" : "상담권";
  test(`${label}: 일치하는 카드 대기 주문만 한 번의 갱신으로 취소한다`, async () => {
    for (const payment_method of ["kcp_test", "kcp_live"]) {
      const { abandon, row, updates } = fixture({ values: { payment_method } });
      assert.equal(await abandon(kind, failed), true);
      assert.equal(row.payment_status, "cancelled");
      assert.deepEqual(updates, [
        {
          table,
          patch: { payment_status: "cancelled" },
          filters: {
            id: ["eq", id],
            ...owner,
            payment_method: ["in", ["kcp_test", "kcp_live"]],
            payment_status: ["eq", "pending"],
            kcp_tno: ["is", null],
            kcp_approval_started_at: ["is", null],
          },
        },
      ]);
    }
  });

  for (const [reason, values] of [
    ["승인 시작", { kcp_approval_started_at: startedAt }],
    ["거래번호 있음", { kcp_tno: "fixture-tno" }],
    ["무통장", { payment_method: "bank_transfer" }],
    ["포트원", { payment_method: "portone_test" }],
    ["결제 완료", { payment_status: "paid" }],
    ["이미 취소", { payment_status: "cancelled" }],
  ]) {
    test(`${label}: ${reason} 주문은 그대로 둔다`, async () => {
      const { abandon, row } = fixture({ values });
      const before = { ...row };
      assert.equal(await abandon(kind, failed), false);
      assert.deepEqual(row, before);
    });
  }

  test(`${label}: 갱신 시점에 승인이 먼저 선점한 주문은 그대로 둔다`, async () => {
    const { abandon, row } = fixture({ approvalWins: true });
    assert.equal(await abandon(kind, failed), false);
    assert.equal(row.kcp_approval_started_at, startedAt);
    assert.equal(row.payment_status, "pending");
  });
}

test("결과지 쿠키가 없거나 다른 주문의 것이면 취소하지 않는다", async () => {
  for (const cookie of [null, anotherId]) {
    const { abandon, row } = fixture({ cookie });
    assert.equal(await abandon("report", failed), false);
    assert.equal(row.payment_status, "pending");
  }
});

test("상담권은 다른 회원·비회원·익명 사용자로 취소하지 않는다", async () => {
  for (const user of [
    { id: anotherId },
    null,
    { id: memberId, is_anonymous: true },
  ]) {
    const { abandon, row } = fixture({ user });
    assert.equal(await abandon("chat", failed), false);
    assert.equal(row.payment_status, "pending");
  }
});

test("성공 복귀나 잘못된 주문 주소는 갱신을 시도하지 않는다", async () => {
  const { abandon, updates } = fixture();
  for (const query of [
    { order: id, result: "paid" },
    { ...failed, order: "invalid" },
    { ...failed, order: [id, anotherId] },
    { ...failed, result: ["failed", "paid"] },
    { ...failed, code: ["cancelled", "invalid"] },
  ]) {
    for (const kind of ["report", "chat"]) {
      assert.equal(await abandon(kind, query), false);
    }
  }
  assert.deepEqual(updates, []);
});
