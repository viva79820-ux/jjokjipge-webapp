import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as rules from "../lib/admin/saju-order-rules.ts";

const source = readFileSync(
  new URL("../lib/admin/saju-order-actions.ts", import.meta.url),
  "utf8",
);
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;

const id = "11111111-1111-4111-8111-111111111111";
const adminId = "22222222-2222-4222-8222-222222222222";
const version = "2026-12-29T04:00:00.000Z";
const newerVersion = "2026-12-29T04:01:00.000Z";
const denied = "관리자 권한이 필요합니다.";
const conflict =
  "다른 작업으로 주문이 변경됐습니다. 새로고침 후 다시 확인해 주세요.";
const replayed = "이미 환불하고 포인트를 돌려준 주문입니다.";

function harness({ row, role = "admin", rpcError, dropReply = false } = {}) {
  const stored = {
    payment_method: "points",
    payment_status: "paid",
    report_status: "failed",
    updated_at: version,
    ...row,
  };
  const events = [];
  const restored = { paid: 0, free: 0 };
  const adapters = {
    "./auth": {
      async requireAdmin() {
        events.push("admin");
        if (role === "guest") throw new Error("admin-login-redirect");
        return role === "admin" ? { userId: adminId } : null;
      },
    },
    "./saju-order-rules": rules,
    "next/cache": {
      revalidatePath: (path) => events.push(["revalidate", path]),
    },
    "@/lib/ai-saju/report": {
      async generateSajuReport(orderId) {
        events.push(["report", orderId]);
        return { ok: true, status: "ready" };
      },
    },
    "@/lib/payments/kcp": {
      cancelKcpPayment: () => assert.fail("포인트는 카드 취소를 쓰지 않는다."),
    },
    "@/lib/supabase/server": {
      async createClient() {
        events.push("session");
        return {
          from(table) {
            assert.equal(table, "saju_orders");
            return {
              select() {
                return this;
              },
              eq(key, value) {
                assert.deepEqual([key, value], ["id", id]);
                return this;
              },
              async maybeSingle() {
                events.push("read");
                return { data: { ...stored }, error: null };
              },
            };
          },
        };
      },
    },
    "@/lib/supabase/admin": {
      createAdminClient() {
        events.push("service");
        return {
          rpc(name, args) {
            events.push(["rpc", name, args]);
            return {
              returns() {
                return this;
              },
              async single() {
                if (rpcError)
                  return { data: null, error: { message: rpcError } };
                const replayed = stored.payment_status === "refunded";
                if (!replayed) {
                  restored.paid += 15_000;
                  restored.free += 4_900;
                  stored.payment_status = "refunded";
                  stored.updated_at = newerVersion;
                  if (dropReply) throw new Error("응답 끊김");
                }
                return {
                  data: { order_id: id, restored_amount: 19_900, replayed },
                  error: null,
                };
              },
            };
          },
        };
      },
    },
  };
  const actions = {};
  new Function("require", "exports", compiled)((name) => {
    assert.ok(Object.hasOwn(adapters, name), name);
    return adapters[name];
  }, actions);

  function run(action = "refund_points", formVersion = version) {
    const form = new FormData();
    form.set("id", id);
    form.set("action", action);
    form.set("version", formVersion);
    form.set("p_admin_id", id);
    form.set("refundAmount", "100");
    return actions.changeSajuOrder({}, form);
  }
  return {
    run,
    retry: () => actions.retrySajuReport(id),
    stored,
    events,
    restored,
  };
}

test("비로그인은 로그인으로 보내고 일반 회원은 주문이나 원장에 접근하지 못한다", async () => {
  const guest = harness({ role: "guest" });
  const member = harness({ role: "user" });
  await assert.rejects(guest.run(), /admin-login-redirect/);
  assert.deepEqual(await member.run(), { success: false, message: denied });
  assert.deepEqual(guest.events, ["admin"]);
  assert.deepEqual(member.events, ["admin"]);
});

test("동시 전액 환불은 관리자 세션 ID만 보내고 포인트를 종류별로 한 번 되돌린다", async () => {
  const h = harness();
  const results = await Promise.all([h.run(), h.run()]);
  assert.deepEqual(results, [
    { success: true, message: "환불하고 포인트를 돌려줬습니다." },
    { success: true, message: replayed },
  ]);
  assert.equal(h.stored.payment_status, "refunded");
  assert.deepEqual(h.restored, { paid: 15_000, free: 4_900 });
  const rpc = [
    "rpc",
    "refund_point_saju_order",
    { p_order_id: id, p_admin_id: adminId },
  ];
  assert.deepEqual(
    h.events.filter((event) => Array.isArray(event) && event[0] === "rpc"),
    [rpc, rpc],
  );
  assert.deepEqual(
    h.events.filter(
      (event) => Array.isArray(event) && event[0] === "revalidate",
    ),
    [
      ["revalidate", "/admin/saju-orders"],
      ["revalidate", `/admin/saju-orders/${id}`],
      ["revalidate", "/admin/saju-orders"],
      ["revalidate", `/admin/saju-orders/${id}`],
    ],
  );
});

test("복원 후 응답을 잃어도 같은 화면에서 중복으로 돌려주지 않는다", async () => {
  const h = harness({ dropReply: true });
  assert.deepEqual(await h.run(), {
    success: false,
    message:
      "포인트 환불 결과를 확인하지 못했습니다. 같은 버튼을 다시 눌러 확인해 주세요.",
  });
  const beforeRetry = h.events.length;
  assert.deepEqual(await h.run(), { success: true, message: replayed });
  assert.deepEqual(h.events.slice(beforeRetry, beforeRetry + 3), [
    "admin",
    "session",
    "read",
  ]);
  assert.equal(h.events.includes("service", beforeRetry), false);
  assert.deepEqual(h.restored, { paid: 15_000, free: 4_900 });
});

test("이미 환불된 주문은 이전 버전에서도 성공 안내만 표시한다", async () => {
  const h = harness({
    row: { payment_status: "refunded", updated_at: newerVersion },
  });
  assert.deepEqual(await h.run(), { success: true, message: replayed });
  assert.equal(h.events.includes("service"), false);
});

test("다른 관리자가 화면을 연 뒤 주문을 바꾸면 새로고침을 안내한다", async () => {
  const h = harness({
    row: { updated_at: newerVersion, report_status: "ready" },
  });
  assert.deepEqual(await h.run(), { success: false, message: conflict });
  assert.deepEqual(h.events, ["admin", "session", "read"]);
});

test("예전 환불 완료 표시는 이전 화면에서도 포인트 환불 버튼을 안내한다", async () => {
  const h = harness({ row: { updated_at: newerVersion } });
  assert.deepEqual(await h.run("refund"), {
    success: false,
    message: "포인트 주문은 ‘환불하고 포인트 돌려주기’로 처리해 주세요.",
  });
  assert.deepEqual(h.events, ["admin", "session", "read"]);
});

test("포인트 전액 환불은 다른 결제 방식이나 완료되지 않은 결제를 건드리지 않는다", async () => {
  for (const row of [
    { payment_method: "bank_transfer" },
    { payment_method: "kcp_test" },
    { payment_method: "portone_live", payment_status: "refunded" },
    { payment_status: "pending" },
  ]) {
    const h = harness({ row });
    assert.deepEqual(await h.run(), {
      success: false,
      message: "결제 완료된 포인트 주문만 환불할 수 있습니다.",
    });
    assert.deepEqual(h.events, ["admin", "session", "read"]);
  }
});

test("환불 함수의 오류별로 안내하고 성공으로 표시하지 않는다", async () => {
  for (const [rpcError, message] of [
    ["POINT_ADMIN_REQUIRED", denied],
    ["POINT_SAJU_ORDER_INVALID_STATE", conflict],
    [
      "POINT_SPEND_NOT_FOUND",
      "사용한 포인트 내역을 찾지 못했습니다. 포인트 내역을 확인해 주세요.",
    ],
    ["other database error", rules.sajuPointRefundRetryMessage],
  ]) {
    const h = harness({ rpcError });
    assert.deepEqual(await h.run(), { success: false, message });
    assert.equal(h.stored.payment_status, "paid");
    assert.deepEqual(h.restored, { paid: 0, free: 0 });
  }
});

test("포인트 라벨과 결제 완료 주문의 결과지 다시 만들기를 지원한다", async () => {
  assert.equal(
    rules.sajuLabel(rules.sajuPaymentMethodLabels, "points"),
    "포인트",
  );
  for (const status of ["none", "generating", "failed"]) {
    assert.deepEqual(rules.sajuReportButton("paid", status, "points"), {
      label: "결과지 다시 만들기",
      again: true,
    });
  }
  assert.equal(rules.sajuReportButton("paid", "ready", "points"), null);
  assert.equal(rules.sajuReportButton("refunded", "failed", "points"), null);
  const h = harness();
  assert.deepEqual(await h.retry(), {
    success: true,
    message: "결과지가 준비됐어요.",
  });
  assert.deepEqual(h.events.slice(0, 2), ["admin", ["report", id]]);
});
