import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const ts = createRequire(import.meta.url)("typescript");
const root = new URL("../", import.meta.url);
const read = (file) =>
  readFileSync(new URL(file, root), "utf8").replace(/\r\n/g, "\n");

function load(file, adapters = {}) {
  const exports = {};
  const output = ts.transpileModule(read(file), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  new Function("require", "exports", output)((name) => {
    assert.ok(name in adapters, `${file}: ${name}`);
    return adapters[name];
  }, exports);
  return exports;
}

const rules = load("lib/admin/saju-order-rules.ts");
const statuses = ["pending", "paid", "cancelled", "refunded"];
const methods = ["portone_test", "portone_live", "bank_transfer"];
const id = "11111111-1111-4111-8111-111111111111";
const adminId = "22222222-2222-4222-8222-222222222222";
const version = "2026-12-03T00:00:00.000Z";

test("KCP 테스트·카드와 기존 포트원·무통장 결제 이름을 표시한다", () => {
  for (const [method, label] of Object.entries({
    kcp_test: "KCP 테스트",
    kcp_live: "KCP 카드",
    portone_test: "포트원 테스트",
    portone_live: "포트원 실결제",
    bank_transfer: "무통장",
  })) {
    assert.equal(rules.sajuLabel(rules.sajuPaymentMethodLabels, method), label);
  }
});

function formOf(values) {
  const form = new FormData();
  for (const [key, value] of Object.entries(values)) form.set(key, value);
  return form;
}

function harness({
  admin = { userId: adminId, email: "admin@example.invalid" },
  row = {
    payment_status: "pending",
    payment_method: "bank_transfer",
    updated_at: version,
  },
  readError = null,
  writeResult = { data: [{ id }], error: null },
  generateResult = { ok: true, status: "ready" },
  generateError = null,
} = {}) {
  const calls = [];
  const order = [];
  const callbacks = [];
  function query() {
    const ops = [];
    const api = {
      select(value) {
        ops.push(["select", value]);
        return api;
      },
      update(value) {
        ops.push(["update", value]);
        return api;
      },
      eq(key, value) {
        ops.push(["eq", key, value]);
        return api;
      },
      returns() {
        return api;
      },
      maybeSingle() {
        calls.push({ kind: "read", ops: ops.slice() });
        return Promise.resolve(
          readError
            ? { data: null, error: readError }
            : { data: row && { ...row }, error: null },
        );
      },
      then(resolve, reject) {
        calls.push({ kind: "write", ops: ops.slice() });
        return Promise.resolve(writeResult).then(resolve, reject);
      },
    };
    return api;
  }
  function client(label) {
    return {
      from(table) {
        calls.push(["from", label, table]);
        return query();
      },
    };
  }
  const action = load("lib/admin/saju-order-actions.ts", {
    "next/cache": {
      revalidatePath(path) {
        calls.push(["revalidate", path]);
      },
    },
    "next/server": {
      after(callback) {
        callbacks.push(callback);
      },
    },
    "@/lib/supabase/server": {
      async createClient() {
        order.push("session");
        return client("session");
      },
    },
    "@/lib/supabase/admin": {
      createAdminClient() {
        order.push("service");
        return {
          rpc(name, args) {
            calls.push(["rpc", name, args]);
            return {
              returns() {
                return this;
              },
              async single() {
                if (
                  row.payment_method !== "bank_transfer" ||
                  !["pending", "paid"].includes(row.payment_status)
                ) {
                  return { data: null, error: { code: "P0001" } };
                }
                const newlyPaid = row.payment_status === "pending";
                if (newlyPaid) {
                  row.payment_status = "paid";
                  row.updated_at = "2026-12-09T00:00:00.000Z";
                }
                return {
                  data: {
                    order_id: id,
                    payment_status: "paid",
                    newly_paid: newlyPaid,
                  },
                  error: null,
                };
              },
            };
          },
        };
      },
    },
    "./auth": {
      async requireAdmin() {
        order.push("admin");
        return admin;
      },
    },
    "./saju-order-rules": rules,
    "@/lib/ai-saju/report": {
      async generateSajuReport(orderId) {
        order.push("generate");
        calls.push(["generate", orderId]);
        if (generateError) throw generateError;
        return generateResult;
      },
    },
    "@/lib/payments/kcp": {
      cancelKcpPayment: () => assert.fail("Unexpected KCP cancellation"),
    },
  });
  return { ...action, calls, order, callbacks, row };
}

test("결제 상태 전환은 가능한 조합만 허용한다", () => {
  for (const status of statuses) {
    for (const method of methods) {
      for (const [action, requiredStatus, nextStatus] of [
        ["cancel", "pending", "cancelled"],
        ["refund", "paid", "refunded"],
      ]) {
        const result = rules.sajuOrderTransition(
          { payment_status: status, payment_method: method },
          action,
        );
        const ok = status === requiredStatus;
        assert.equal(result.ok, ok, `${action} ${method} ${status}`);
        if (!ok) {
          assert.equal(typeof result.error, "string");
          continue;
        }
        assert.equal(result.expectStatus, requiredStatus);
        assert.deepEqual(result.patch, { payment_status: nextStatus });
      }
    }
  }
  const unknown = rules.sajuOrderTransition(
    { payment_status: "pending", payment_method: "bank_transfer" },
    "ship",
  );
  assert.equal(unknown.ok, false);
});

function confirm(run, values = {}) {
  return run.changeSajuOrder(
    { success: false, message: "" },
    formOf({ id, action: "confirm", version, ...values }),
  );
}

test("기한이 지난 무통장 대기도 담당 관리자 ID로 확인하고 응답 뒤 결과지를 한 번 만든다", async () => {
  const run = harness({
    row: {
      payment_status: "pending",
      payment_method: "bank_transfer",
      deposit_due_at: "2026-12-01T00:00:00.000Z",
      updated_at: version,
    },
  });
  const result = await confirm(run, { p_admin_id: id });
  assert.equal(result.success, true);
  assert.equal(run.row.payment_status, "paid");
  assert.deepEqual(run.order, ["admin", "session", "service"]);
  assert.deepEqual(
    run.calls.filter((call) => call[0] === "rpc"),
    [
      [
        "rpc",
        "confirm_saju_order_deposit",
        { p_order_id: id, p_admin_id: adminId },
      ],
    ],
  );
  assert.equal(run.callbacks.length, 1);
  await run.callbacks[0]();
  assert.deepEqual(
    run.calls.filter((call) => call[0] === "generate"),
    [["generate", id]],
  );
});

test("권한이 없으면 주문을 읽거나 고치지 않는다", async () => {
  const { changeSajuOrder, calls, order } = harness({ admin: null });
  const result = await changeSajuOrder(
    { success: false, message: "" },
    formOf({ id, action: "confirm", version }),
  );
  assert.equal(result.success, false);
  assert.deepEqual(order, ["admin"]);
  assert.deepEqual(calls, []);
});

test("포트원 주문의 취소와 환불은 기존 세션 경로에서 결제 상태만 바꾼다", async () => {
  const cancel = harness({
    row: {
      payment_status: "pending",
      payment_method: "portone_test",
      updated_at: version,
    },
  });
  const cancelled = await cancel.changeSajuOrder(
    { success: false, message: "" },
    formOf({ id, action: "cancel", version }),
  );
  assert.equal(cancelled.success, true);
  assert.deepEqual(cancel.order, ["admin", "session"]);
  const cancelWrite = cancel.calls.find((call) => call.kind === "write");
  assert.deepEqual(cancelWrite.ops.find((op) => op[0] === "update")[1], {
    payment_status: "cancelled",
  });

  const refund = harness({
    row: {
      payment_status: "paid",
      payment_method: "portone_test",
      updated_at: version,
    },
  });
  const refunded = await refund.changeSajuOrder(
    { success: false, message: "" },
    formOf({ id, action: "refund", version }),
  );
  assert.equal(refunded.success, true);
  assert.deepEqual(refund.order, ["admin", "session"]);
  const refundWrite = refund.calls.find((call) => call.kind === "write");
  assert.deepEqual(
    refundWrite.ops.filter((op) => op[0] === "eq"),
    [
      ["eq", "id", id],
      ["eq", "payment_status", "paid"],
      ["eq", "updated_at", version],
    ],
  );

  assert.equal(cancel.callbacks.length, 0);
  assert.equal(refund.callbacks.length, 0);
});

test("포트원 주문의 입금 확인은 서비스 권한을 쓰기 전에 거절한다", async () => {
  for (const payment_method of ["portone_test", "portone_live"]) {
    const run = harness({
      row: { payment_method, payment_status: "pending", updated_at: version },
    });
    assert.equal((await confirm(run)).success, false);
    assert.deepEqual(run.order, ["admin", "session"]);
    assert.equal(run.callbacks.length, 0);
  }
});

test("취소·환불 주문의 입금 확인은 거절되고 결과지도 만들지 않는다", async () => {
  for (const payment_status of ["cancelled", "refunded"]) {
    const run = harness({
      row: {
        payment_status,
        payment_method: "bank_transfer",
        updated_at: version,
      },
    });
    assert.equal((await confirm(run)).success, false);
    assert.equal(run.row.payment_status, payment_status);
    assert.equal(run.calls.filter((call) => call[0] === "rpc").length, 1);
    assert.equal(run.callbacks.length, 0);
  }
});

test("동시 입금 확인과 이전 화면에서의 재요청은 결과지를 한 번만 예약한다", async () => {
  const run = harness();
  const results = await Promise.all([confirm(run), confirm(run)]);
  assert.ok(results.every((result) => result.success));
  assert.deepEqual(await confirm(run), {
    success: true,
    message: "이미 입금이 확인된 주문입니다.",
  });
  assert.equal(run.callbacks.length, 1);
  assert.equal(run.calls.filter((call) => call[0] === "rpc").length, 3);
});

test("입금 확인 후 결과지 생성이 예외로 끝나도 결제는 확정 상태다", async (t) => {
  t.mock.method(console, "error", () => {});
  const run = harness({ generateError: new Error("interrupted") });
  assert.equal((await confirm(run)).success, true);
  await run.callbacks[0]();
  assert.equal(run.row.payment_status, "paid");
  assert.equal((await confirm(run)).message, "이미 입금이 확인된 주문입니다.");
  assert.equal(run.callbacks.length, 1);
});

test("주문 목록과 상세는 기한에 따라 무통장 입금 상태를 표시한다", () => {
  const due = "2026-12-09T09:00:00+09:00";
  const now = Date.parse(due);
  const row = { payment_method: "bank_transfer", deposit_due_at: due };
  for (const [payment_status, time, label] of [
    ["pending", now - 1, "입금 대기"],
    ["pending", now, "입금 기한 지남"],
    ["paid", now, "입금 확인"],
    ["cancelled", now, "취소"],
    ["refunded", now, "환불"],
  ]) {
    assert.equal(
      rules.sajuPaymentStatusLabel({ ...row, payment_status }, time),
      label,
    );
  }
  const pending = { ...row, payment_status: "pending" };
  assert.equal(
    rules.sajuPaymentStatusLabel({ ...pending, deposit_due_at: null }, now),
    "입금 대기",
  );
  assert.equal(
    rules.sajuPaymentStatusLabel(
      { ...pending, payment_method: "portone_test" },
      now,
    ),
    "대기",
  );
});

test("서버 액션은 관리자 확인을 데이터베이스보다 먼저 한다", () => {
  const source = read("lib/admin/saju-order-actions.ts");
  const start = source.indexOf("export async function changeSajuOrder");
  assert.ok(start >= 0);
  const body = source.slice(start);
  const guard = body.search(/requireAdmin\s*\(/);
  const later = body.search(
    /createAdminClient\s*\(|createClient\s*\(|\.from\s*\(/,
  );
  assert.ok(guard >= 0);
  assert.ok(later > guard);
  const reader = read("lib/admin/saju-orders.ts");
  for (const name of [
    "getSajuOrderList",
    "getSajuOrderDetail",
    "getSajuReport",
  ]) {
    const fn = reader.slice(reader.indexOf(`export async function ${name}`));
    const next = fn.slice(1).search(/\nexport async function /);
    const chunk = next === -1 ? fn : fn.slice(0, next + 1);
    const check = chunk.search(/requireAdmin\s*\(/);
    const query = chunk.search(/createClient\s*\(|\.from\s*\(/);
    assert.ok(check >= 0 && check < query, name);
  }
  assert.equal(reader.includes("createAdminClient"), false);
  assert.match(reader, /throw new Error\("AI 사주 주문/);
  assert.equal(rules.SAJU_ORDER_PAGE_SIZE, 50);
});

test("목록 검색은 주문번호와 연락처만 받는다", () => {
  assert.deepEqual(rules.sajuOrderLookup("01012345678"), {
    kind: "phone",
    phone: "010-1234-5678",
  });
  assert.deepEqual(rules.sajuOrderLookup("a-20261203-0001"), {
    kind: "orderNo",
    orderNo: "A-20261203-0001",
  });
  assert.equal(rules.sajuOrderLookup("A-20261203-0000"), null);
  const filters = rules.parseSajuOrderFilters({
    status: "pending",
    q: "010-1234-5678",
  });
  assert.equal(filters.page, 1);
  assert.equal(
    rules.sajuOrderListUrl(filters, 2),
    "/admin/saju-orders?status=pending&q=010-1234-5678&page=2",
  );
  assert.equal(rules.parseSajuOrderFilters({ status: "shipped" }), null);
  assert.equal(rules.parseSajuOrderFilters({ q: "홍길동" }), null);
  const birth = rules.readBirthInput({
    calendar: "lunar",
    year: 1990,
    month: 1,
    day: 2,
    isLeapMonth: true,
    hour: null,
    minute: null,
  });
  assert.deepEqual(birth, {
    calendar: "음력",
    date: "1990-01-02",
    leapMonth: "예",
    time: "시간 모름",
  });
  const chart = rules.readChart({
    year: { stem: "甲", branch: "子" },
    month: { stem: "乙", branch: "丑" },
    day: { stem: "丙", branch: "寅" },
    hour: null,
    elements: { wood: 1, fire: 1, earth: 2, metal: 1, water: 1 },
  });
  assert.equal(chart.hour, "시간 모름");
  assert.equal(chart.elements, "목 1, 화 1, 토 2, 금 1, 수 1");
});

test("이 화면의 오류는 관리자 메뉴 밖에 있고 메뉴에 /admin/saju-orders가 있다", () => {
  const layout = read("app/admin/(panel)/layout.tsx");
  const menuAt = layout.indexOf("<AdminMenuTabs");
  const mainAt = layout.indexOf("<main");
  assert.ok(menuAt >= 0 && mainAt > menuAt);
  assert.match(layout, /\{children\}/);
  const error = read("app/admin/(panel)/saju-orders/error.tsx");
  assert.match(error, /"use client"/);
  assert.match(error, /reset/);
  const list = read("app/admin/(panel)/saju-orders/page.tsx");
  const detail = read("app/admin/(panel)/saju-orders/[id]/page.tsx");
  const controls = read("components/admin/saju-order-controls.tsx");
  for (const source of [list, detail, error, controls]) {
    assert.equal(
      /export const (dynamic|revalidate|runtime|instant|maxDuration)/.test(
        source,
      ),
      false,
    );
  }
  assert.equal(list.includes("try"), false);
  assert.equal(detail.includes("try"), false);
  assert.match(detail, /회원/);
  assert.match(detail, /비회원/);
  assert.match(detail, /열람 기한/);
  assert.equal(detail.includes("결과지 생성"), false);
  assert.equal(controls.includes("결과지 생성"), false);
  assert.equal(controls.includes("재생성"), false);
  assert.match(controls, /실제 환불은 이 화면에서 하지 않습니다/);
  assert.match(
    controls,
    /포트원 테스트 결제 · 실제 청구 없음 · 환불할 금액 없음/,
  );
  assert.match(
    controls,
    /paymentStatus === "paid"\s*&&\s*!isKcp\s*&&\s*!legacyPortoneTest\s*&&\s*!canRefundPoints/,
  );
  const menu = read("components/admin/menu-tabs.tsx");
  assert.equal(menu.includes("/admin/saju-orders"), true);
  const hrefs = [...menu.matchAll(/\["[^"]+", "(\/admin[^"]*)"\]/g)].map(
    (match) => match[1],
  );
  assert.ok(hrefs.includes("/admin/orders"));
  assert.ok(hrefs.includes("/admin/saju-orders"));
});

const payments = ["pending", "paid", "cancelled", "refunded"];
const reportStatuses = ["none", "generating", "ready", "failed"];

test("포트원 결과지 버튼은 결제 완료이면서 없거나 실패한 주문만 보여 준다", () => {
  for (const payment of payments) {
    for (const report of reportStatuses) {
      const button = rules.sajuReportButton(payment, report, "portone_test");
      if (payment === "paid" && report === "none") {
        assert.deepEqual(button, { label: "결과지 만들기", again: false });
      } else if (payment === "paid" && report === "failed") {
        assert.deepEqual(button, {
          label: "결과지 다시 만들기",
          again: true,
        });
      } else assert.equal(button, null, `${payment} ${report}`);
    }
  }
  assert.equal(rules.sajuReportButton("paid", "shipped"), null);
  assert.equal(rules.sajuReportButton("unknown", "none"), null);
});

test("입금 확인된 주문은 결과지가 없거나 생성이 끊긴 경우에도 다시 만들 수 있다", () => {
  for (const status of ["none", "generating", "failed"]) {
    assert.deepEqual(rules.sajuReportButton("paid", status, "bank_transfer"), {
      label: "결과지 다시 만들기",
      again: true,
    });
  }
  assert.equal(rules.sajuReportButton("paid", "ready", "bank_transfer"), null);
  assert.equal(
    rules.sajuReportButton("pending", "none", "bank_transfer"),
    null,
  );
});

test("결과지 다시 만들기는 관리자 확인 뒤에 생성하고 결과 문구를 돌려준다", async () => {
  const failure = "결과지를 만들지 못했어요. 잠시 뒤 다시 시도해 주세요.";
  const cases = [
    [{ ok: true, status: "ready" }, true, "결과지가 준비됐어요."],
    [{ ok: true, status: "already_ready" }, true, "결과지가 준비됐어요."],
    [
      { ok: false, error: "in_progress" },
      false,
      "지금 만드는 중이에요. 잠시 뒤 새로 고침해 주세요.",
    ],
    [
      { ok: false, error: "limit_reached" },
      false,
      "이번 달 AI 사용 한도에 닿았어요. 한도를 확인해 주세요.",
    ],
    [
      { ok: false, error: "not_paid" },
      false,
      "결제 완료된 주문만 만들 수 있어요.",
    ],
    [{ ok: false, error: "not_found" }, false, failure],
    [{ ok: false, error: "unsupported_product" }, false, failure],
    [{ ok: false, error: "ai_failed" }, false, failure],
    [{ ok: false, error: "invalid_output" }, false, failure],
    [{ ok: false, error: "db_error" }, false, failure],
    [{ ok: true, status: "generating" }, false, failure],
  ];
  for (const [generateResult, success, message] of cases) {
    const run = harness({ generateResult });
    const result = await run.retrySajuReport(id);
    assert.equal(result.success, success, message);
    assert.equal(result.message, message);
    assert.deepEqual(run.order, ["admin", "generate"]);
    assert.deepEqual(
      run.calls.filter((call) => call[0] === "revalidate"),
      [
        ["revalidate", "/admin/saju-orders"],
        ["revalidate", `/admin/saju-orders/${id}`],
      ],
    );
  }

  const denied = harness({ admin: null });
  const blocked = await denied.retrySajuReport(id);
  assert.equal(blocked.success, false);
  assert.equal(blocked.message, "관리자 권한이 필요합니다.");
  assert.deepEqual(denied.order, ["admin"]);
  assert.equal(
    denied.calls.some((call) => call[0] === "generate"),
    false,
  );

  const invalid = harness();
  const rejected = await invalid.retrySajuReport("not-an-order");
  assert.equal(rejected.success, false);
  assert.equal(rejected.message, failure);
  assert.deepEqual(invalid.order, ["admin"]);

  const thrown = harness({ generateError: new Error("down") });
  const failed = await thrown.retrySajuReport(id);
  assert.equal(failed.success, false);
  assert.equal(failed.message, failure);
  assert.equal(
    thrown.calls.some((call) => call[0] === "revalidate"),
    false,
  );

  const source = read("lib/admin/saju-order-actions.ts");
  const start = source.indexOf("export async function retrySajuReport");
  assert.ok(start >= 0);
  const body = source.slice(start);
  const guard = body.search(/requireAdmin\s*\(/);
  const later = body.search(/generateSajuReport\s*\(/);
  assert.ok(guard >= 0 && later > guard);
  assert.equal(/export const maxDuration/.test(source), false);
  const controls = read("components/admin/saju-order-controls.tsx");
  assert.match(controls, /retrySajuReport/);
  assert.match(controls, /만드는 중…/);
  assert.match(controls, /sajuReportButton\(/);
  assert.equal(controls.includes("customer_phone"), false);
  assert.equal(controls.includes("customer_name"), false);
});

test("결과지 칸은 연락처를 다시 보여 주지 않는다", () => {
  const detail = read("app/admin/(panel)/saju-orders/[id]/page.tsx");
  const start = detail.indexOf('title: "결과지"');
  const end = detail.indexOf('title: "동의"', start);
  assert.ok(start >= 0 && end > start);
  const block = detail.slice(start, end);
  assert.match(block, /아직 없음/);
  assert.match(block, /formatTime\(report\.createdAt\)/);
  assert.match(block, /report\.title/);
  assert.match(block, /report\.summary/);
  assert.equal(block.includes("customer_phone"), false);
  assert.equal(block.includes("customer_name"), false);
  assert.equal(block.includes("birth_input"), false);
  assert.equal(block.includes("sections"), false);
  const reader = read("lib/admin/saju-orders.ts");
  const columns = reader.match(/const reportColumns =\s*"([^"]+)"/);
  assert.ok(columns);
  assert.equal(columns[1].includes("customer"), false);
  assert.equal(columns[1].includes("phone"), false);
  assert.equal(columns[1].includes("birth"), false);
  assert.match(columns[1], /prompt_version/);
  assert.match(columns[1], /content/);
  const summary = "가".repeat(100);
  const view = rules.readSajuReport({
    created_at: "2026-12-03T00:00:00.000Z",
    provider: "mock",
    model: "mock-report",
    input_tokens: 11,
    output_tokens: 22,
    cost_usd: "0.123456",
    prompt_version: "report-v1",
    customer_phone: "010-9999-0000",
    customer_name: "홍길동",
    content: {
      title: "연애운 제목",
      summary: `${summary}010-1234-5678`,
      sections: [{ body: "010-5555-5555" }],
      closing: "010-0000-0000",
    },
  });
  assert.equal(view.summary, summary);
  assert.equal(view.title, "연애운 제목");
  assert.equal(view.cost, "0.1235달러");
  assert.equal(view.inputTokens, 11);
  assert.equal(view.outputTokens, 22);
  assert.equal(view.provider, "mock");
  assert.equal(view.model, "mock-report");
  assert.equal(view.promptVersion, "report-v1");
  assert.equal(JSON.stringify(view).includes("010"), false);
  assert.equal(JSON.stringify(view).includes("홍길동"), false);
  assert.equal(Object.hasOwn(view, "content"), false);
  const noCost = rules.readSajuReport({
    created_at: "2026-12-03T00:00:00.000Z",
    provider: "openai",
    model: "gpt-test",
    input_tokens: 0,
    output_tokens: 0,
    cost_usd: null,
    prompt_version: "report-v1",
    content: { title: "제목", summary: "짧은 요약" },
  });
  assert.equal(noCost.cost, "없음");
  assert.equal(rules.readSajuReport({ provider: "other" }), null);
});

test("포인트 결과지 주문 금액은 목록과 상세에서 포인트로 보인다", () => {
  const cards = read("components/admin/saju-order-cards.tsx");
  const detail = read("app/admin/(panel)/saju-orders/[id]/page.tsx");
  const list = read("app/admin/(panel)/saju-orders/page.tsx");
  assert.match(
    cards,
    /function orderAmountLabel\([\s\S]*paymentMethod === "points"[\s\S]*toLocaleString\("ko-KR"\)\}포인트[\s\S]*return formatWon\(amount\)/,
  );
  assert.equal(
    cards.match(/orderAmountLabel\(row\.amount, row\.payment_method\)/g)
      ?.length,
    2,
  );
  assert.equal(cards.includes("formatWon(row.amount)"), false);
  assert.match(
    detail,
    /row\.payment_method === "points"\s*\?\s*`\$\{row\.amount\.toLocaleString\("ko-KR"\)\}포인트`\s*:\s*formatWon\(row\.amount\)/,
  );
  assert.match(
    list,
    /총 \{result\.count\}건 · 페이지당 \{SAJU_ORDER_PAGE_SIZE\}건/,
  );
  assert.match(list, /name="status"/);
  assert.match(list, /aria-label="AI 사주 주문 목록 페이지"/);
  assert.equal(list.includes("export const dynamic"), false);
  assert.equal(detail.includes("export const dynamic"), false);
});
