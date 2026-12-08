import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const member = { id: "10000000-0000-4000-8000-000000000001" };
const otherMember = { id: "10000000-0000-4000-8000-000000000002" };
const orderId = "20000000-0000-4000-8000-000000000001";
const paymentId = `saju-chat-${orderId}`;
const dbUrl = "https://chat-pass-history.example.test";

function model({ user = member, authError = null, readError = false } = {}) {
  const ownPass = {
    id: "own-pass",
    user_id: member.id,
    order_id: orderId,
    payment_id: paymentId,
    paid_at: "2026-12-01T00:00:00Z",
    expires_at: "2099-01-01T00:00:00Z",
    questions_total: 10,
    questions_used: 3,
    payment_status: "paid",
  };
  const passes = [
    ownPass,
    { ...ownPass, id: "expired", expires_at: "2026-12-02T00:00:00Z" },
    { ...ownPass, id: "refunded", payment_status: "refunded" },
    { ...ownPass, id: "used", questions_used: 10, order_id: null },
    { ...ownPass, id: "others-pass", user_id: otherMember.id },
  ];
  const calls = [];
  const db = createClient(dbUrl, "fixture-key", {
    global: {
      async fetch(input, init) {
        calls.push("read");
        const url = new URL(input);
        assert.equal(url.origin, dbUrl);
        assert.equal(url.pathname, "/rest/v1/saju_chat_passes");
        assert.equal(init.method, "GET");
        assert.equal(url.searchParams.get("user_id"), `eq.${user.id}`);
        const columns = url.searchParams.get("select").split(",");
        assert.ok(columns.includes("order_id"));
        assert.ok(!columns.includes("payment_id"));
        if (readError) return Response.json({}, { status: 500 });
        return Response.json(
          passes
            .filter(
              (row) => `eq.${row.user_id}` === url.searchParams.get("user_id"),
            )
            .map((row) =>
              Object.fromEntries(columns.map((key) => [key, row[key]])),
            ),
        );
      },
    },
  });

  const source = readFileSync(
    new URL("../lib/ai-saju/chat/pass-history.ts", import.meta.url),
    "utf8",
  );
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const adapters = {
    "server-only": {},
    "@/lib/supabase/server": {
      async createClient() {
        return {
          auth: {
            async getUser() {
              calls.push("auth");
              return { data: { user }, error: authError };
            },
          },
        };
      },
    },
    "@/lib/supabase/admin": {
      createAdminClient() {
        calls.push("admin");
        return db;
      },
    },
  };
  const exports = {};
  new Function("require", "exports", compiled)((name) => {
    assert.ok(Object.hasOwn(adapters, name), name);
    return adapters[name];
  }, exports);
  return { load: exports.loadChatPassHistory, calls };
}

test("회원별 상담권, 주문 UUID, 상태별 남은 질문만 반환한다", async () => {
  const { load, calls } = model();
  const result = await load();
  assert.equal(result.kind, "list");
  assert.deepEqual(calls, ["auth", "admin", "read"]);
  assert.deepEqual(
    result.items.map(({ id, status, remaining }) => [id, status, remaining]),
    [
      ["own-pass", "사용 가능", 7],
      ["expired", "만료", 0],
      ["refunded", "환불", 0],
      ["used", "사용 완료", 0],
    ],
  );
  assert.equal(result.items[0].orderId, orderId);
  assert.equal(result.items[0].paidAt, "2026-12-01T00:00:00Z");
  assert.equal(result.items[0].expiresAt, "2099-01-01T00:00:00Z");
  assert.equal(result.items[3].orderId, null);
  assert.ok(!JSON.stringify(result).includes(paymentId));

  const otherResult = await model({ user: otherMember }).load();
  assert.equal(otherResult.kind, "list");
  assert.deepEqual(
    otherResult.items.map(({ id }) => id),
    ["others-pass"],
  );
});

test("미로그인·익명 세션·인증 오류는 상담권을 조회하지 않는다", async () => {
  for (const session of [
    {
      user: null,
      authError: { name: "AuthSessionMissingError" },
      kind: "login",
    },
    { user: { ...member, is_anonymous: true }, kind: "login" },
    { authError: { name: "AuthRetryableFetchError" }, kind: "error" },
  ]) {
    const { load, calls } = model(session);
    assert.deepEqual(await load(), { kind: session.kind });
    assert.deepEqual(calls, ["auth"]);
  }
});

test("상담권 조회 오류는 빈 목록으로 표시하지 않는다", async () => {
  const { load } = model({ readError: true });
  assert.deepEqual(await load(), { kind: "error" });
});
