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
const tno = "T1234567890123";
const version = "2026-12-18T03:00:00.000Z";
const nextVersion = "2026-12-18T03:01:00.000Z";
const paidCard = {
  id,
  payment_status: "paid",
  payment_method: "kcp_test",
  updated_at: version,
  kcp_tno: tno,
  kcp_approval_started_at: version,
};
const pendingCard = {
  payment_status: "pending",
  kcp_tno: null,
  kcp_approval_started_at: null,
};
const approvalStarted =
  "결제 승인 처리 중이거나 확인이 필요한 주문입니다. 카드 결제 확인 메뉴에서 확인해 주세요.";
const saveFailed =
  "카드 결제는 취소됐지만 주문 상태를 저장하지 못했습니다. 새로고침 후 같은 버튼을 다시 눌러 주세요.";

function harness({
  row,
  env = "test",
  admin = { userId: id },
  cancel = async () => ({ ok: true, canceledAmount: null }),
  beforeWrite,
} = {}) {
  const stored = { ...paidCard, ...row };
  const events = [];
  const db = {
    from(table) {
      assert.equal(table, "saju_orders");
      const filters = {};
      let patch;
      return {
        select() {
          return this;
        },
        eq(key, value) {
          filters[key] = value;
          return this;
        },
        is(key, value) {
          assert.equal(key, "kcp_approval_started_at");
          assert.equal(value, null);
          return this.eq(key, value);
        },
        async maybeSingle() {
          events.push("read");
          assert.deepEqual(filters, { id });
          return { data: { ...stored }, error: null };
        },
        update(value) {
          patch = value;
          return this;
        },
        then(resolve, reject) {
          return Promise.resolve()
            .then(() => {
              events.push(["write", patch, filters]);
              const result = beforeWrite?.(stored);
              if (result) return result;
              if (
                Object.entries(filters).some(
                  ([key, value]) => stored[key] !== value,
                )
              )
                return { data: [], error: null };
              Object.assign(stored, patch, { updated_at: nextVersion });
              return { data: [{ id }], error: null };
            })
            .then(resolve, reject);
        },
      };
    },
  };
  const adapters = {
    "./auth": {
      async requireAdmin() {
        events.push("admin");
        return admin;
      },
    },
    "./saju-order-rules": rules,
    "next/cache": {
      revalidatePath: (path) => events.push(["revalidate", path]),
    },
    "@/lib/ai-saju/report": {
      generateSajuReport: () => assert.fail("Unexpected report generation"),
    },
    "@/lib/payments/kcp": {
      async cancelKcpPayment(request) {
        events.push(["kcp", request]);
        return cancel();
      },
    },
    "@/lib/supabase/admin": {
      createAdminClient: () => assert.fail("Unexpected service role access"),
    },
    "@/lib/supabase/server": {
      async createClient() {
        events.push("db");
        return db;
      },
    },
  };
  const actions = {};
  new Function("require", "exports", "process", compiled)(
    (name) => {
      assert.ok(Object.hasOwn(adapters, name), name);
      return adapters[name];
    },
    actions,
    { env: { KCP_ENV: env } },
  );
  function run(action, formVersion = stored.updated_at) {
    const form = new FormData();
    form.set("id", id);
    form.set("version", formVersion);
    form.set("action", action);
    form.set("tno", "T0000000000000");
    form.set("refundAmount", "100");
    return actions.changeSajuOrder({}, form);
  }
  return { run, stored, events };
}

for (const [env, response] of [
  ["test", { ok: true, canceledAmount: null }],
  ["live", { ok: false, code: "8133" }],
]) {
  test(`KCP ${env} 전액 취소 성공 또는 이미 취소됨을 확인한 뒤에만 상태를 바꾼다`, async () => {
    const payment_method = `kcp_${env}`;
    const h = harness({ env, row: { payment_method }, cancel: () => response });
    assert.equal((await h.run("refund_full")).success, true);
    assert.deepEqual(h.events, [
      "admin",
      "db",
      "read",
      ["kcp", { tno, reason: "AI 사주 결과지 전액 환불" }],
      [
        "write",
        { payment_status: "refunded" },
        {
          id,
          payment_status: "paid",
          updated_at: version,
          payment_method,
          kcp_tno: tno,
        },
      ],
      ["revalidate", "/admin/saju-orders"],
      ["revalidate", `/admin/saju-orders/${id}`],
    ]);
    assert.equal(h.stored.payment_status, "refunded");
    assert.equal(h.stored.kcp_tno, tno);
    assert.equal((await h.run("refund_full")).success, false);
    assert.equal(h.events.filter(([kind]) => kind === "kcp").length, 1);
  });
}

test("KCP 거절과 통신 예외는 주문을 갱신하지 않는다", async () => {
  for (const cancel of [
    () => ({ ok: false, code: "8099", message: "provider detail" }),
    () => {
      throw new Error("offline");
    },
  ]) {
    const h = harness({ cancel });
    const result = await h.run("refund_full");
    assert.equal(result.success, false);
    assert.match(result.message, /KCP 전액 취소를 확인하지 못했습니다/);
    assert.deepEqual(h.events.slice(3), [
      ["kcp", { tno, reason: "AI 사주 결과지 전액 환불" }],
    ]);
    assert.deepEqual(h.stored, paidCard);
  }
});

for (const [label, failWrite] of [
  ["DB 오류", () => ({ data: null, error: { code: "offline" } })],
  [
    "DB 연결 예외",
    () => {
      throw new Error("connection failed");
    },
  ],
  [
    "동시 변경",
    (row) => {
      row.updated_at = nextVersion;
    },
  ],
]) {
  test(`${label} 후 다시 시도하면 8133으로 환불 상태를 반영한다`, async (t) => {
    const log = t.mock.method(console, "error", () => {});
    let attempts = 0;
    const h = harness({
      cancel: () =>
        ++attempts === 1 ? { ok: true } : { ok: false, code: "8133" },
      beforeWrite: (row) => (attempts === 1 ? failWrite(row) : undefined),
    });
    assert.deepEqual(await h.run("refund_full"), {
      success: false,
      message: saveFailed,
    });
    assert.equal(h.stored.payment_status, "paid");
    assert.deepEqual(
      log.mock.calls.map((call) => call.arguments),
      [["saju-order-kcp-refund-save-failed", { id, tno }]],
    );
    assert.equal((await h.run("refund_full")).success, true);
    assert.equal(h.stored.payment_status, "refunded");
    assert.equal(attempts, 2);
  });
}

test("카드의 상태만 환불·부분 환불·거래번호 없는 전액 취소를 거절한다", async () => {
  for (const [action, options, formVersion] of [
    ["refund"],
    ["refund", { row: { payment_method: "kcp_live" } }],
    ["refund_partial"],
    ["refund_full", { row: { kcp_tno: null } }],
    ["refund_full", { row: { payment_method: "bank_transfer" } }],
    ["refund_full", { row: pendingCard }],
    ["refund_full", { env: "live" }],
    ["refund_full", {}, nextVersion],
  ]) {
    const h = harness(options);
    assert.equal((await h.run(action, formVersion)).success, false);
    assert.ok(
      h.events.every((event) => typeof event === "string"),
      action,
    );
  }
});

test("카드 대기 주문은 승인 시작 기록이 없을 때만 취소한다", async () => {
  for (const payment_method of ["kcp_test", "kcp_live"]) {
    const allowed = harness({ row: { ...pendingCard, payment_method } });
    assert.equal((await allowed.run("cancel")).success, true);
    assert.equal(allowed.stored.payment_status, "cancelled");
    assert.deepEqual(allowed.events[3], [
      "write",
      { payment_status: "cancelled" },
      {
        id,
        payment_status: "pending",
        updated_at: version,
        kcp_approval_started_at: null,
      },
    ]);

    const blocked = harness({
      row: { ...pendingCard, payment_method, kcp_approval_started_at: version },
    });
    assert.deepEqual(await blocked.run("cancel", nextVersion), {
      success: false,
      message: approvalStarted,
    });
    assert.deepEqual(blocked.events, ["admin", "db", "read"]);
    assert.equal(blocked.stored.payment_status, "pending");
  }
});

test("대기 주문을 읽은 뒤 카드 승인이 시작돼도 취소하지 않는다", async () => {
  const h = harness({
    row: pendingCard,
    beforeWrite(row) {
      row.kcp_approval_started_at = version;
    },
  });
  assert.deepEqual(await h.run("cancel"), {
    success: false,
    message: approvalStarted,
  });
  assert.equal(h.stored.payment_status, "pending");
});

test("무통장 주문의 취소와 수동 환불 표시는 실제 카드 취소를 하지 않는다", async () => {
  for (const [action, status, expected, message] of [
    ["cancel", "pending", "cancelled", "주문을 취소했습니다."],
    [
      "refund",
      "paid",
      "refunded",
      "환불 완료로 표시했습니다. 실제 환불은 이 화면에서 처리하지 않습니다.",
    ],
  ]) {
    const h = harness({
      row: {
        payment_method: "bank_transfer",
        payment_status: status,
        kcp_tno: null,
        kcp_approval_started_at: null,
      },
    });
    assert.deepEqual(await h.run(action), { success: true, message });
    assert.equal(h.stored.payment_status, expected);
    assert.equal(
      h.events.some((event) => event[0] === "kcp"),
      false,
    );
  }
});

test("관리자가 아니면 카드 환불과 취소에서 DB나 KCP에 접근하지 않는다", async () => {
  for (const action of ["refund_full", "refund", "cancel"]) {
    const h = harness({ admin: null });
    assert.deepEqual(await h.run(action), {
      success: false,
      message: "관리자 권한이 필요합니다.",
    });
    assert.deepEqual(h.events, ["admin"]);
  }
});
