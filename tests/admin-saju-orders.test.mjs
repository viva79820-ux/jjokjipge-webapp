import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const ts = createRequire(import.meta.url)("typescript");
const root = new URL("../", import.meta.url);
const read = (file) => readFileSync(new URL(file, root), "utf8");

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
const methods = ["portone_test", "bank_transfer"];
const actions = ["confirm", "cancel", "refund"];
const id = "11111111-1111-4111-8111-111111111111";
const version = "2026-12-03T00:00:00.000Z";

function allowed(status, method, action) {
  if (action === "confirm")
    return status === "pending" && method === "bank_transfer";
  if (action === "cancel") return status === "pending";
  if (action === "refund") return status === "paid";
  return false;
}

function formOf(values) {
  const form = new FormData();
  for (const [key, value] of Object.entries(values)) form.set(key, value);
  return form;
}

function harness({
  admin = { userId: id, email: "admin@example.invalid" },
  row = {
    payment_status: "pending",
    payment_method: "bank_transfer",
    updated_at: version,
  },
  readError = null,
  writeResult = { data: [{ id }], error: null },
  generateResult = { ok: false, error: "db_error" },
  generateError = null,
} = {}) {
  const calls = [];
  const order = [];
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
            : { data: row, error: null },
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
    "@/lib/supabase/server": {
      async createClient() {
        order.push("session");
        return client("session");
      },
    },
    "@/lib/supabase/admin": {
      createAdminClient() {
        order.push("service");
        return client("service");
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
  });
  return { ...action, calls, order };
}

async function at(iso, run) {
  const RealDate = Date;
  class FixedDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(iso);
      else super(...args);
    }
  }
  FixedDate.now = () => RealDate.parse(iso);
  FixedDate.parse = RealDate.parse;
  FixedDate.UTC = RealDate.UTC;
  globalThis.Date = FixedDate;
  try {
    return await run();
  } finally {
    globalThis.Date = RealDate;
  }
}

test("결제 상태 전환은 가능한 조합만 허용한다", () => {
  const now = new Date("2026-12-03T03:04:05.000Z");
  for (const status of statuses) {
    for (const method of methods) {
      for (const action of actions) {
        const result = rules.sajuOrderTransition(
          { payment_status: status, payment_method: method },
          action,
          now,
        );
        const ok = allowed(status, method, action);
        assert.equal(result.ok, ok, `${action} ${method} ${status}`);
        if (!ok) {
          assert.equal(typeof result.error, "string");
          continue;
        }
        if (action === "confirm") {
          assert.equal(result.expectStatus, "pending");
          assert.equal(result.patch.payment_status, "paid");
          assert.equal(result.patch.paid_at, now.toISOString());
          assert.equal(typeof result.patch.expires_at, "string");
        }
        if (action === "cancel") {
          assert.equal(result.expectStatus, "pending");
          assert.deepEqual(result.patch, { payment_status: "cancelled" });
        }
        if (action === "refund") {
          assert.equal(result.expectStatus, "paid");
          assert.deepEqual(result.patch, { payment_status: "refunded" });
        }
      }
    }
  }
  const unknown = rules.sajuOrderTransition(
    { payment_status: "pending", payment_method: "bank_transfer" },
    "ship",
    now,
  );
  assert.equal(unknown.ok, false);
});

test("입금 확인은 결제 시각과 1년 열람 기한을 함께 넣는다", () => {
  const leap = new Date("2028-02-29T00:00:00.000+09:00");
  const result = rules.sajuOrderTransition(
    { payment_status: "pending", payment_method: "bank_transfer" },
    "confirm",
    leap,
  );
  assert.equal(result.ok, true);
  assert.deepEqual(result.patch, {
    payment_status: "paid",
    paid_at: "2028-02-28T15:00:00.000Z",
    expires_at: "2029-02-27T15:00:00.000Z",
  });
  const end = new Date("2028-02-29T23:59:59.009+09:00");
  assert.equal(
    rules.addOneSeoulYear(end).toISOString(),
    "2029-02-28T14:59:59.009Z",
  );
  const march = new Date("2028-02-29T15:00:00.000Z");
  assert.equal(
    rules.addOneSeoulYear(march).toISOString(),
    "2029-02-28T15:00:00.000Z",
  );
  const ordinary = new Date("2026-05-10T08:30:00.000+09:00");
  assert.equal(
    rules.addOneSeoulYear(ordinary).toISOString(),
    "2027-05-09T23:30:00.000Z",
  );
});

test("입금 확인 액션은 대기 상태에 두 시각을 한 번에 조건부로 저장한다", async () => {
  await at("2028-02-29T00:00:00.000+09:00", async () => {
    const { changeSajuOrder, calls, order } = harness();
    const result = await changeSajuOrder(
      { success: false, message: "" },
      formOf({ id, action: "confirm", version }),
    );
    assert.equal(result.success, true);
    assert.deepEqual(order, ["admin", "session", "service"]);
    const write = calls.find((call) => call.kind === "write");
    assert.deepEqual(write.ops.find((op) => op[0] === "update")[1], {
      payment_status: "paid",
      paid_at: "2028-02-28T15:00:00.000Z",
      expires_at: "2029-02-27T15:00:00.000Z",
    });
    assert.deepEqual(
      write.ops.filter((op) => op[0] === "eq"),
      [
        ["eq", "id", id],
        ["eq", "payment_status", "pending"],
        ["eq", "updated_at", version],
        ["eq", "payment_method", "bank_transfer"],
      ],
    );
    assert.equal(
      calls.filter((call) => call[0] === "from" && call[1] === "service")
        .length,
      1,
    );
  });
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

test("취소와 환불은 결제 상태만 세션으로 바꾸고 입금 확인은 무통장 대기만 연다", async () => {
  const cancel = harness();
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

  const blocked = harness({
    row: {
      payment_status: "pending",
      payment_method: "portone_test",
      updated_at: version,
    },
  });
  const denied = await blocked.changeSajuOrder(
    { success: false, message: "" },
    formOf({ id, action: "confirm", version }),
  );
  assert.equal(denied.success, false);
  assert.deepEqual(blocked.order, ["admin", "session"]);
  assert.equal(
    blocked.calls.some((call) => call.kind === "write"),
    false,
  );
});

test("같은 입금 확인을 다시 누르면 한 번만 바뀐 것으로 본다", async () => {
  const { changeSajuOrder, calls } = harness({
    writeResult: { data: [], error: null },
  });
  const result = await changeSajuOrder(
    { success: false, message: "" },
    formOf({ id, action: "confirm", version }),
  );
  assert.equal(result.success, false);
  assert.equal(result.message, rules.sajuOrderConflictMessage);
  assert.equal(
    calls.some((call) => call[0] === "revalidate"),
    false,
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

test("이 화면의 오류는 관리자 메뉴 밖에 있고 메뉴 파일은 그대로다", () => {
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
  const menu = read("components/admin/menu-tabs.tsx");
  assert.equal(menu.includes("saju-orders"), false);
  assert.equal(menu.includes("/admin/saju-orders"), false);
  const hrefs = [...menu.matchAll(/\["[^"]+", "(\/admin[^"]*)"\]/g)].map(
    (match) => match[1],
  );
  assert.ok(hrefs.includes("/admin/orders"));
  assert.equal(hrefs.includes("/admin/saju-orders"), false);
});

const payments = ["pending", "paid", "cancelled", "refunded"];
const reportStatuses = ["none", "generating", "ready", "failed"];

test("결과지 버튼은 결제 완료이면서 없거나 실패한 주문만 보여 준다", () => {
  for (const payment of payments) {
    for (const report of reportStatuses) {
      const button = rules.sajuReportButton(payment, report);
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
