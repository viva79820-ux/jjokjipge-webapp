import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as rules from "../lib/admin/reservation-rules.ts";

const source = readFileSync(
  new URL("../lib/admin/reservation-actions.ts", import.meta.url),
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
const version = "2026-12-29T04:00:00+00:00";
const cancelResult = {
  reservation_id: id,
  restored_amount: 8000,
  replayed: false,
};

function harness({
  admin = { userId: adminId },
  row,
  reply = { error: null, data: cancelResult },
} = {}) {
  const calls = [];
  const events = [];
  const invalidations = [];
  const unexpected = [];
  const reject = (name) => () => {
    unexpected.push(name);
    throw new Error(name);
  };
  const query = {
    select() {
      return this;
    },
    eq(key, value) {
      events.push([key, value]);
      return this;
    },
    returns() {
      return this;
    },
    async maybeSingle() {
      return {
        data: {
          payment_method: "points",
          status: "confirmed",
          updated_at: version,
          ...row,
        },
        error: null,
      };
    },
    update: reject("direct reservation update"),
  };
  const adapters = {
    "./auth": {
      async requireAdmin() {
        events.push("authorize");
        return admin;
      },
    },
    "./reservation-rules": rules,
    "next/cache": { revalidatePath: (path) => invalidations.push(path) },
    "@/lib/email/notify-reservation": {
      notifyReservationConfirmed: reject("confirmation mail"),
    },
    "@/lib/payments/kcp": { cancelKcpPayment: reject("KCP cancellation") },
    "@/lib/supabase/server": {
      async createClient() {
        events.push("session client");
        return {
          from(table) {
            events.push(table);
            return query;
          },
        };
      },
    },
    "@/lib/supabase/admin": {
      createAdminClient() {
        events.push("admin client");
        return {
          rpc(name, args) {
            calls.push([name, args]);
            return { single: async () => reply };
          },
        };
      },
    },
  };
  const exports = {};
  new Function("require", "exports", compiled)((name) => {
    if (!Object.hasOwn(adapters, name)) return reject(name)();
    return adapters[name];
  }, exports);

  return {
    calls,
    events,
    invalidations,
    async run(fields = {}) {
      const form = new FormData();
      for (const [key, value] of Object.entries({
        action: "refund_points",
        id,
        version,
        reason: " 고객 요청 ",
        ...fields,
      })) {
        if (value !== undefined) form.set(key, value);
      }
      const result = await exports.changeReservation({}, form);
      assert.deepEqual(unexpected, []);
      return result;
    },
  };
}

test("포인트 반환은 세션의 관리자 ID와 예약 ID, 정리한 사유만 RPC에 전달한다", async () => {
  const h = harness();
  const result = await h.run({
    adminId: id,
    p_admin_id: id,
    refundAmount: "1",
  });

  assert.deepEqual(h.events, [
    "authorize",
    "session client",
    "reservations",
    ["id", id],
    "admin client",
  ]);
  assert.deepEqual(h.calls, [
    [
      "cancel_point_reservation",
      {
        p_reservation_id: id,
        p_admin_id: adminId,
        p_cancel_reason: "고객 요청",
      },
    ],
  ]);
  assert.deepEqual(result, {
    success: true,
    message: "예약을 취소하고 8,000포인트를 돌려드렸습니다.",
  });
  assert.deepEqual(h.invalidations, [
    "/admin",
    "/admin/reservations",
    `/admin/reservations/${id}`,
  ]);
});

test("관리자가 아니거나 요청 형식이 잘못되면 예약을 조회하지 않는다", async () => {
  for (const [options, fields] of [
    [{ admin: null }, {}],
    [{}, { id: "invalid" }],
    [{}, { version: "invalid" }],
  ]) {
    const h = harness(options);
    assert.equal((await h.run(fields)).success, false);
    assert.deepEqual(h.events, ["authorize"]);
    assert.deepEqual(h.calls, []);
  }
});

test("잘못된 결제수단·예약 상태·사유와 카드 환불은 포인트 반환으로 처리하지 않는다", async () => {
  for (const [options, fields] of [
    [{ row: { payment_method: "bank_transfer" } }, {}],
    [{ row: { payment_method: "kcp_test" } }, {}],
    [{ row: { status: "pending_payment" } }, {}],
    [{ row: { status: "completed" } }, {}],
    [{}, { reason: undefined }],
    [{}, { reason: "  \t\n" }],
    [{}, { reason: "가".repeat(501) }],
    [{}, { action: "refund_full" }],
    [{}, { action: "refund_partial" }],
  ]) {
    const h = harness(options);
    assert.equal((await h.run(fields)).success, false);
    assert.ok(!h.events.includes("admin client"));
    assert.deepEqual(h.calls, []);
    assert.deepEqual(h.invalidations, []);
  }
});

test("다른 작업으로 바뀐 미취소 예약은 새로고침을 안내하고 RPC를 호출하지 않는다", async () => {
  for (const status of ["confirmed", "completed"]) {
    const h = harness({
      row: { status, updated_at: "2026-12-29T04:01:00+00:00" },
    });
    assert.deepEqual(await h.run(), {
      success: false,
      message: rules.conflictMessage,
    });
    assert.ok(!h.events.includes("admin client"));
    assert.deepEqual(h.calls, []);
    assert.deepEqual(h.invalidations, []);
  }
});

test("포인트 예약에 일반 취소를 요청하면 전용 버튼을 안내한다", async () => {
  const h = harness();
  assert.deepEqual(await h.run({ action: "cancel" }), {
    success: false,
    message:
      "포인트 결제 예약은 ‘취소하고 포인트 돌려주기’ 버튼으로 취소해 주세요.",
  });
  assert.deepEqual(h.calls, []);
  assert.deepEqual(h.invalidations, []);
});

test("포인트 예약도 기존과 같이 종료 시각 이후 완료할 수 있다", () => {
  const row = {
    status: "confirmed",
    payment_method: "points",
    starts_at: "2026-12-29T03:30:00+00:00",
    ends_at: version,
  };
  assert.ok(
    rules.transitionPatch(row, "complete", "", new Date(row.starts_at)).error,
  );
  const completed = rules.transitionPatch(
    row,
    "complete",
    "",
    new Date(version),
  );
  assert.equal(completed.patch?.status, "completed");
});

test("취소 직전 화면에서 다시 요청하면 DB의 기존 반환 결과를 표시한다", async () => {
  const h = harness({
    row: { status: "cancelled", updated_at: "2026-12-29T04:01:00+00:00" },
    reply: { error: null, data: { ...cancelResult, replayed: true } },
  });

  assert.deepEqual(await h.run(), {
    success: true,
    message: "이미 취소하고 포인트를 돌려준 예약입니다.",
  });
  assert.equal(h.calls.length, 1);
  assert.ok(h.invalidations.includes(`/admin/reservations/${id}`));
});

test("DB가 반환을 거절하면 성공 처리 없이 원인에 맞는 안내를 보여 준다", async () => {
  for (const [message, expected] of [
    ["POINT_ADMIN_REQUIRED", /관리자 권한/],
    ["POINT_INVALID_INPUT", /취소 사유/],
    ["POINT_RESERVATION_INVALID_STATE", /다른 작업으로 예약이 변경/],
    ["POINT_SPEND_NOT_FOUND", /포인트 결제 내역을 찾지 못해/],
    ["unexpected DB detail", /포인트 반환을 확인하지 못했습니다/],
  ]) {
    const h = harness({ reply: { data: null, error: { message } } });
    const result = await h.run();
    assert.equal(result.success, false);
    assert.match(result.message, expected);
    assert.ok(!result.message.includes(message));
    assert.deepEqual(h.invalidations, []);
  }
});
