import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const ts = createRequire(import.meta.url)("typescript");
const root = new URL("../", import.meta.url);
const read = (file) => readFileSync(new URL(file, root), "utf8").replace(/\r\n/g, "\n");

function load(file) {
  const exports = {};
  const output = ts.transpileModule(read(file), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  new Function("require", "exports", output)(() => {
    throw new Error(`unexpected import in ${file}`);
  }, exports);
  return exports;
}

function functionBody(source, name) {
  const start = source.search(
    new RegExp(`(?:export\\s+)?async function ${name}\\b`),
  );
  assert.ok(start >= 0, name);
  const rest = source.slice(start);
  const next = rest.slice(1).search(/\n(?:export\s+)?(?:async\s+)?function\s+/);
  return next === -1 ? rest : rest.slice(0, next + 1);
}

const rules = load("lib/admin/ai-usage-rules.ts");
const usageLog = read("lib/ai-saju/usage-log.ts");
const defaultLimit = Number(
  usageLog.match(/const defaultMonthlyLimitUsd = (\d+(?:\.\d+)?);/)[1],
);
const now = new Date("2026-12-15T03:00:00.000Z");

function row(overrides) {
  return {
    kind: "report",
    ok: true,
    cost_usd: "1.000000",
    created_at: "2026-12-15T00:00:00.000Z",
    ...overrides,
  };
}

test("한국 달력 12월 1일 0시와 12월 31일 23시 59분은 그 달에 들어간다", () => {
  const opening = rules.seoulMonthRange(new Date("2026-12-01T00:00:00+09:00"));
  const closing = rules.seoulMonthRange(new Date("2026-12-31T23:59:59+09:00"));
  assert.equal(opening.start, "2026-11-30T15:00:00.000Z");
  assert.equal(opening.end, "2026-12-31T15:00:00.000Z");
  assert.deepEqual(closing, opening);
  assert.equal(
    rules.seoulMonthRange(new Date("2027-01-01T00:00:00+09:00")).start,
    opening.end,
  );
  const totals = rules.summarizeMonth(
    [
      row({
        cost_usd: "9.000000",
        created_at: "2026-11-30T14:59:59.999Z",
      }),
      row({
        cost_usd: "2.000000",
        created_at: "2026-11-30T15:00:00.000Z",
      }),
      row({
        kind: "chat",
        ok: false,
        cost_usd: null,
        created_at: "2026-12-31T14:59:00.000Z",
      }),
      row({
        kind: "eval",
        cost_usd: "4.000000",
        created_at: "2026-12-31T15:00:00.000Z",
      }),
    ],
    now,
    defaultLimit,
  );
  assert.equal(totals.monthLabel, "2026년 12월");
  assert.equal(rules.formatUsd(totals.costUsd), "$2.00");
  assert.equal(totals.byDay.length, 2);
  assert.deepEqual(totals.byDay[0], {
    date: "2026-12-01",
    calls: 1,
    costUsd: totals.byDay[0].costUsd,
  });
  assert.equal(rules.formatUsd(totals.byDay[0].costUsd), "$2.00");
  assert.equal(totals.byDay[1].date, "2026-12-31");
  assert.equal(totals.byDay[1].calls, 1);
  assert.equal(rules.formatUsd(totals.byDay[1].costUsd), "$0.00");
  assert.equal(
    rules.formatSeoulDateTime("2026-11-30T15:00:00.000Z"),
    "2026-12-01 00:00:00",
  );
  assert.equal(
    rules.formatSeoulDateTime("2026-12-31T14:59:59.000Z"),
    "2026-12-31 23:59:59",
  );
});

test("종류별 합계와 빈 비용은 0으로 더하고 화면에는 줄표를 쓴다", () => {
  const totals = rules.summarizeMonth(
    [
      row({ kind: "report", ok: true, cost_usd: "1.500000" }),
      row({ kind: "report", ok: false, cost_usd: null }),
      row({ kind: "chat", ok: true, cost_usd: null }),
      row({ kind: "eval", ok: true, cost_usd: "0.250000" }),
      row({
        kind: "eval",
        ok: true,
        cost_usd: "0.250000",
        created_at: "2026-12-16T00:00:00.000Z",
      }),
    ],
    now,
    defaultLimit,
  );
  const byKind = Object.fromEntries(
    totals.byKind.map((item) => [item.kind, item]),
  );
  assert.equal(byKind.report.calls, 2);
  assert.equal(byKind.report.success, 1);
  assert.equal(byKind.report.failure, 1);
  assert.equal(rules.formatUsd(byKind.report.costUsd), "$1.50");
  assert.equal(byKind.chat.calls, 1);
  assert.equal(byKind.chat.success, 1);
  assert.equal(byKind.chat.failure, 0);
  assert.equal(rules.formatUsd(byKind.chat.costUsd), "$0.00");
  assert.equal(byKind.eval.calls, 2);
  assert.equal(rules.formatUsd(byKind.eval.costUsd), "$0.50");
  assert.equal(totals.missingCostCount, 2);
  assert.equal(rules.formatUsd(totals.costUsd), "$2.00");
  assert.equal(rules.costMicro(null), 0);
  assert.equal(rules.formatUsd(null), "—");
  assert.throws(() => rules.costMicro("없음"));
  const recent = rules.presentRecent(
    [
      {
        ...row({ cost_usd: null, ok: true }),
        id: 7,
        order_id: null,
        provider: "mock",
        model: "mock",
        error_code: null,
        input_tokens: 3,
        output_tokens: 4,
        latency_ms: 1500,
        prompt_version: null,
      },
    ],
    {},
  );
  assert.equal(recent[0].costLabel, "—");
  assert.equal(recent[0].costUsd, null);
  assert.equal(recent[0].latencySeconds, "1.5");
  assert.equal(recent[0].kindLabel, "결과지");
});

test("한도에 닿았는지는 usage-log의 기본 한도로 판정한다", () => {
  assert.equal(defaultLimit, 50);
  assert.match(
    usageLog,
    /spent >= costToMicro\(readMonthlyLimitUsd\(\)\.toFixed\(6\)\)/,
  );
  assert.equal(rules.parseMonthlyLimitUsd(undefined), defaultLimit);
  assert.equal(rules.parseMonthlyLimitUsd(""), defaultLimit);
  assert.equal(rules.parseMonthlyLimitUsd("없음"), defaultLimit);
  assert.equal(rules.parseMonthlyLimitUsd(" 50 "), 50);
  assert.equal(
    rules.monthlyLimitReached(rules.costMicro("50.000000"), defaultLimit),
    true,
  );
  assert.equal(
    rules.monthlyLimitReached(rules.costMicro("49.999999"), defaultLimit),
    false,
  );
  const reached = rules.summarizeMonth(
    [row({ cost_usd: "50.000000" })],
    now,
    rules.parseMonthlyLimitUsd(undefined),
  );
  const under = rules.summarizeMonth(
    [row({ cost_usd: "49.999999" }), row({ cost_usd: null })],
    now,
    defaultLimit,
  );
  assert.equal(reached.limitReached, true);
  assert.equal(reached.limitUsd, defaultLimit);
  assert.equal(under.limitReached, false);
  assert.equal(rules.formatUsd(under.costUsd), "$49.999999");
  assert.equal(rules.usageBarPercent(25, defaultLimit), 50);
  assert.equal(rules.usageBarPercent(50, defaultLimit), 100);
  assert.equal(rules.usageBarPercent(75, defaultLimit), 100);
});

test("화면은 권한 확인 뒤에 읽고 개인정보 칸을 두지 않는다", () => {
  const page = read("app/admin/(panel)/ai-usage/page.tsx");
  const body = functionBody(page, "AiUsage");
  const guard = body.search(/gateAdminPage\s*\(/);
  const load = body.search(/getAiUsageSummary\s*\(/);
  assert.ok(guard >= 0 && load >= 0 && guard < load);
  const gate = functionBody(
    read("components/admin/admin-skeleton.tsx"),
    "gateAdminPage",
  );
  assert.match(gate, /requireAdmin\s*\(/);
  const source = read("lib/admin/ai-usage.ts");
  const reader = functionBody(source, "getAiUsageSummary");
  const admin = reader.search(/requireAdmin\s*\(/);
  const client = reader.search(/createAdminClient\s*\(/);
  const month = reader.search(/readMonthRows\s*\(/);
  const recent = reader.search(/readRecentRows\s*\(/);
  const orders = reader.search(/readOrderNumbers\s*\(/);
  assert.ok(admin >= 0 && client >= 0 && month >= 0);
  assert.ok(
    admin < client && admin < month && admin < recent && admin < orders,
  );
  assert.ok(source.search(/requireAdmin\s*\(/) < source.search(/\.from\s*\(/));
  assert.match(reader, /getMonthlyCostUsd\s*\(/);
  assert.match(reader, /isMonthlyLimitReached\s*\(/);
  assert.match(reader, /AI_MONTHLY_LIMIT_USD/);
  assert.match(read("lib/admin/ai-usage.ts"), /\.select\("id,order_no"\)/);
  const screen = [
    page,
    read("components/admin/ai-usage-view.tsx"),
    read("lib/admin/ai-usage.ts"),
    read("lib/admin/ai-usage-rules.ts"),
  ].join("\n");
  assert.doesNotMatch(screen, /customer_name|customer_phone|birth/);
  assert.match(
    read("components/admin/ai-usage-view.tsx"),
    /이번 달 한도에 닿아 새 결과지를 만들지 않아요/,
  );
  assert.doesNotMatch(page, /export const (dynamic|revalidate|runtime)/);
});

test("관리자 메뉴에 AI 사용량이 AI 사주 주문 옆에 있다", () => {
  const source = read("components/admin/menu-tabs.tsx");
  const entries = [...source.matchAll(/\["([^"]+)", "([^"]+)"\]/g)].map(
    (match) => [match[1], match[2]],
  );
  const labels = entries.map(([label]) => label);
  const product = labels.indexOf("AI 사주 상품");
  const order = labels.indexOf("AI 사주 주문");
  const usage = labels.indexOf("AI 사용량");
  assert.ok(product >= 0);
  assert.equal(order, product + 1);
  assert.equal(usage, order + 1);
  assert.deepEqual(entries[usage], ["AI 사용량", "/admin/ai-usage"]);
  assert.equal(labels.filter((label) => label === "AI 사용량").length, 1);
});

test("최근 호출은 주문번호 링크에 필요한 번호만 붙인다", () => {
  const orderId = "11111111-1111-4111-8111-111111111111";
  const calls = rules.presentRecent(
    [
      {
        ...row({ kind: "chat", ok: false, cost_usd: null }),
        id: 3,
        order_id: orderId,
        provider: "openai",
        model: "gpt-6.2-sol",
        error_code: "timeout",
        input_tokens: 11,
        output_tokens: 0,
        latency_ms: 50,
        prompt_version: "report-v2",
      },
    ],
    { [orderId]: "A-20261215-0001" },
  );
  assert.equal(calls[0].orderId, orderId);
  assert.equal(calls[0].orderNo, "A-20261215-0001");
  assert.equal(calls[0].errorCode, "timeout");
  assert.equal(calls[0].latencySeconds, "0.05");
  assert.equal(calls[0].promptVersion, "report-v2");
  assert.equal(calls[0].atLabel, "2026-12-15 09:00:00");
  assert.equal(Object.hasOwn(calls[0], "customer_name"), false);
});
