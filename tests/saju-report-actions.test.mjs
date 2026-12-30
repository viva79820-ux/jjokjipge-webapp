import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");

const orderId = "11111111-1111-4111-8111-111111111111";
const invalidOrderMessage = "주문을 확인해 주세요.";
const noAccessMessage =
  "결과지를 볼 수 있는 권한이 없어요. 내 정보에서 다시 찾아 주세요.";
const limitMessage =
  "지금은 결과지를 만들 수 없어요. 0507-1498-0232로 문의해 주세요.";
const statusMessage =
  "결과지 상태를 확인하지 못했어요. 잠시 뒤 다시 시도해 주세요.";
const missingOrderMessage = "주문을 찾지 못했어요.";
const memberId = "22222222-2222-4222-8222-222222222222";
const otherMemberId = "33333333-3333-4333-8333-333333333333";
const kcpConfirmation = { ok: false, code: "kcp", message: "포트원 결제 아님" };

function paidRow(overrides = {}) {
  return {
    user_id: null,
    payment_method: "kcp_test",
    payment_status: "paid",
    paid_at: "2026-12-03T00:00:00.000Z",
    expires_at: "2099-12-03T00:00:00.000Z",
    report_status: "ready",
    ...overrides,
  };
}

function loadTree(specifier, adapters = {}) {
  const cache = new Map();
  function resolveFile(name, parent) {
    const raw = name.startsWith("@/")
      ? new URL(`../${name.slice(2)}`, import.meta.url)
      : new URL(name, parent);
    const path = fileURLToPath(raw);
    const found = [path, `${path}.ts`, `${path}.tsx`, `${path}/index.ts`].find(
      (item) => existsSync(item) && statSync(item).isFile(),
    );
    if (!found) throw new Error(`Missing module: ${name}`);
    return found;
  }
  function instantiate(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const compiled = ts.transpileModule(readFileSync(filename, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    const commonjs = { exports: {} };
    cache.set(filename, commonjs);
    const parent = new URL(`file:///${filename.replaceAll("\\", "/")}`);
    new Function("require", "exports", "module", compiled)(
      (name) => {
        if (name in adapters) return adapters[name];
        if (name === "server-only") return {};
        if (name === "lunar-javascript") return require(name);
        if (name.startsWith("node:")) return require(name);
        if (name.startsWith(".") || name.startsWith("@/")) {
          return instantiate(resolveFile(name, parent));
        }
        throw new Error(`Unexpected dependency: ${name}`);
      },
      commonjs.exports,
      commonjs,
    );
    return commonjs.exports;
  }
  return instantiate(resolveFile(specifier, import.meta.url));
}

const state = {
  confirmResult: kcpConfirmation,
  access: true,
  generateResult: { ok: true, status: "ready" },
  generateImpl: null,
  dbResult: { data: paidRow(), error: null },
  userId: null,
  calls: [],
};

function reset(patch = {}) {
  state.confirmResult = kcpConfirmation;
  state.access = true;
  state.generateResult = { ok: true, status: "ready" };
  state.generateImpl = null;
  state.dbResult = { data: paidRow(), error: null };
  state.userId = null;
  state.calls = [];
  Object.assign(state, patch);
}

async function confirmSajuPayment(id) {
  state.calls.push({ fn: "confirm", orderId: id });
  return state.confirmResult;
}

async function grantSajuAccess(orderIds) {
  state.calls.push({ fn: "grant", orderIds: [...orderIds] });
}

async function hasSajuAccess(id) {
  state.calls.push({ fn: "access", orderId: id });
  return state.access;
}

async function generateSajuReport(id) {
  state.calls.push({ fn: "generate", orderId: id });
  if (state.generateImpl) return state.generateImpl(id);
  return state.generateResult;
}

function createAdminClient() {
  state.calls.push({ fn: "admin" });
  return {
    from(table) {
      return {
        select(columns) {
          return {
            eq(column, value) {
              return {
                maybeSingle() {
                  state.calls.push({
                    fn: "read",
                    table,
                    columns,
                    column,
                    value,
                  });
                  return Promise.resolve(state.dbResult);
                },
              };
            },
          };
        },
      };
    },
  };
}

const { finalizeSajuPayment, getSajuReportStatus, retrySajuReport } = loadTree(
  "../lib/ai-saju/report-actions.ts",
  {
    "server-only": {},
    "./order-actions": { confirmSajuPayment },
    "./access": { grantSajuAccess, hasSajuAccess },
    "./report": { generateSajuReport },
    "@/lib/supabase/admin": { createAdminClient },
    "@/lib/supabase/server": {
      async createClient() {
        return {
          auth: {
            async getUser() {
              return {
                data: { user: state.userId ? { id: state.userId } : null },
                error: null,
              };
            },
          },
        };
      },
    },
  },
);

function names() {
  return state.calls.map((call) => call.fn);
}

async function withConsole(run) {
  const logs = [];
  const methods = ["debug", "error", "info", "log", "warn"];
  const saved = new Map();
  for (const method of methods) {
    saved.set(method, console[method]);
    console[method] = (...args) => {
      logs.push([method, ...args]);
    };
  }
  try {
    await run();
  } finally {
    for (const [method, original] of saved) console[method] = original;
  }
  return logs;
}

test("결제 확인 실패 메시지는 그대로 돌려주고 권한과 생성을 부르지 않는다", async () => {
  const messages = [
    "결제가 아직 끝나지 않았어요.",
    "결제 금액이 주문과 달라요. 고객센터로 문의해 주세요.",
  ];
  for (const message of messages) {
    reset({ confirmResult: { ok: false, message } });
    const logs = await withConsole(async () => {
      assert.deepEqual(await finalizeSajuPayment(orderId), {
        ok: false,
        message,
      });
    });
    assert.deepEqual(names(), ["confirm"]);
    assert.deepEqual(logs, []);
  }
});

test("권한을 확인한 KCP 결제 주문은 새 쿠키 없이 결과지를 만든다", async () => {
  reset();
  const logs = await withConsole(async () => {
    assert.deepEqual(await finalizeSajuPayment(orderId), {
      ok: true,
      reportStatus: "ready",
    });
  });
  assert.deepEqual(names(), ["confirm", "access", "admin", "read", "generate"]);
  assert.equal(state.calls[0].orderId, orderId);
  assert.equal(state.calls[4].orderId, orderId);
  assert.deepEqual(logs, []);
});

test("이미 결제된 포트원 확인은 거절하고 기존 열람권으로는 결과지를 다시 만들 수 있다", async () => {
  const message = "포트원 결제 확인은 더 이상 지원하지 않아요.";
  reset({
    access: false,
    confirmResult: { ok: false, message },
    dbResult: {
      data: paidRow({ payment_method: "portone_test" }),
      error: null,
    },
    generateResult: { ok: true, status: "already_ready" },
  });
  assert.deepEqual(await finalizeSajuPayment(orderId), { ok: false, message });
  assert.deepEqual(names(), ["confirm"]);
  state.access = true;
  assert.deepEqual(await retrySajuReport(orderId), {
    ok: true,
    reportStatus: "ready",
  });
  assert.deepEqual(names(), ["confirm", "access", "admin", "read", "generate"]);
});

test("결과지 생성 결과는 준비·생성 중·실패로 나눈다", async () => {
  const cases = [
    [{ ok: true, status: "ready" }, "ready"],
    [{ ok: true, status: "already_ready" }, "ready"],
    [{ ok: false, error: "in_progress" }, "generating"],
    [{ ok: false, error: "ai_failed" }, "failed"],
    [{ ok: false, error: "not_found" }, "failed"],
    [{ ok: false, error: "not_paid" }, "failed"],
    [{ ok: false, error: "db_error" }, "failed"],
    [{ ok: false, error: "unsupported_product" }, "failed"],
    [{ ok: false, error: "invalid_output" }, "failed"],
    [{ ok: false, error: "limit_reached" }, "failed"],
  ];
  for (const [generateResult, reportStatus] of cases) {
    reset({ generateResult });
    await withConsole(async () => {
      assert.deepEqual(await finalizeSajuPayment(orderId), {
        ok: true,
        reportStatus,
      });
    });
    assert.deepEqual(names(), [
      "confirm",
      "access",
      "admin",
      "read",
      "generate",
    ]);
  }
});

test("결과지 생성이 예외면 실패로 돌려준다", async () => {
  reset({
    generateImpl() {
      throw new Error("010-1234-5678 홍길동");
    },
  });
  const logs = await withConsole(async () => {
    assert.deepEqual(await finalizeSajuPayment(orderId), {
      ok: true,
      reportStatus: "failed",
    });
  });
  assert.deepEqual(names(), ["confirm", "access", "admin", "read", "generate"]);
  const text = JSON.stringify(logs);
  assert.equal(text.includes("010-1234-5678"), false);
  assert.equal(text.includes("홍길동"), false);
  assert.deepEqual(logs, [
    ["error", "saju_report_action", { orderId, code: "unknown" }],
  ]);
});

test("권한이 없으면 상태를 읽지 않는다", async () => {
  reset({ access: false });
  assert.deepEqual(await getSajuReportStatus(orderId), {
    ok: false,
    message: noAccessMessage,
  });
  assert.deepEqual(names(), ["access"]);
});

test("권한이 있으면 결과지 상태만 읽는다", async () => {
  for (const reportStatus of ["none", "generating", "ready", "failed"]) {
    reset({
      dbResult: {
        data: paidRow({
          report_status: reportStatus,
          customer_name: "홍길동",
          customer_phone: "010-1234-5678",
        }),
        error: null,
      },
    });
    assert.deepEqual(await getSajuReportStatus(orderId), {
      ok: true,
      reportStatus,
    });
    assert.deepEqual(names(), ["access", "admin", "read"]);
    assert.equal(state.calls[2].table, "saju_orders");
    assert.equal(
      state.calls[2].columns,
      "user_id, payment_method, payment_status, paid_at, expires_at, personal_purged_at, report_status",
    );
    assert.equal(state.calls[2].column, "id");
    assert.equal(state.calls[2].value, orderId);
  }

  reset({ dbResult: { data: null, error: null } });
  const logs = await withConsole(async () => {
    assert.deepEqual(await getSajuReportStatus(orderId), {
      ok: false,
      message: missingOrderMessage,
    });
  });
  assert.deepEqual(logs, [
    ["error", "saju_report_action", { orderId, code: "not_found" }],
  ]);
});

test("상태 조회 오류는 코드만 로그에 남긴다", async () => {
  reset({
    dbResult: {
      data: null,
      error: {
        code: "42501",
        message: "010-9999-0000 홍길동",
        details: "1992-08-15",
      },
    },
  });
  const logs = await withConsole(async () => {
    assert.deepEqual(await getSajuReportStatus(orderId), {
      ok: false,
      message: statusMessage,
    });
  });
  const text = JSON.stringify(logs);
  assert.equal(text.includes("010-9999-0000"), false);
  assert.equal(text.includes("홍길동"), false);
  assert.equal(text.includes("1992-08-15"), false);
  assert.equal(text.includes(statusMessage), false);
  assert.deepEqual(logs, [
    ["error", "saju_report_action", { orderId, code: "42501" }],
  ]);

  reset({
    dbResult: {
      data: null,
      error: { code: "leak 010-9999-0000", message: "hidden" },
    },
  });
  const hidden = await withConsole(async () => {
    await getSajuReportStatus(orderId);
  });
  assert.equal(JSON.stringify(hidden).includes("010-9999-0000"), false);
  assert.deepEqual(hidden, [
    ["error", "saju_report_action", { orderId, code: "unknown" }],
  ]);
});

test("권한이 없으면 다시 만들지 않는다", async () => {
  reset({ access: false });
  assert.deepEqual(await retrySajuReport(orderId), {
    ok: false,
    message: noAccessMessage,
  });
  assert.deepEqual(names(), ["access"]);
});

test("한도에 걸리면 추가 결제 없이 문의 안내를 한다", async () => {
  reset({ generateResult: { ok: false, error: "limit_reached" } });
  let result;
  const logs = await withConsole(async () => {
    result = await retrySajuReport(orderId);
  });
  assert.deepEqual(result, { ok: false, message: limitMessage });
  assert.deepEqual(names(), ["access", "admin", "read", "generate"]);
  assert.equal(JSON.stringify(logs).includes("0507-1498-0232"), false);
  assert.deepEqual(logs, [
    ["error", "saju_report_action", { orderId, code: "limit_reached" }],
  ]);
});

test("다시 만들기도 같은 상태로 나눈다", async () => {
  const cases = [
    [
      { ok: true, status: "ready" },
      { ok: true, reportStatus: "ready" },
    ],
    [
      { ok: true, status: "already_ready" },
      { ok: true, reportStatus: "ready" },
    ],
    [
      { ok: false, error: "in_progress" },
      { ok: true, reportStatus: "generating" },
    ],
    [
      { ok: false, error: "ai_failed" },
      { ok: true, reportStatus: "failed" },
    ],
    [
      { ok: false, error: "db_error" },
      { ok: true, reportStatus: "failed" },
    ],
  ];
  for (const [generateResult, expected] of cases) {
    reset({ generateResult });
    await withConsole(async () => {
      assert.deepEqual(await retrySajuReport(orderId), expected);
    });
    assert.deepEqual(names(), ["access", "admin", "read", "generate"]);
  }
});

test("주문 아이디가 잘못되면 아무것도 부르지 않는다", async () => {
  const badIds = [
    "",
    "   ",
    "not-a-uuid",
    "11111111-1111-1111-1111-111111111111",
    "11111111-1111-4111-1111-111111111111",
    123,
    null,
    undefined,
  ];
  for (const bad of badIds) {
    reset();
    assert.deepEqual(await finalizeSajuPayment(bad), {
      ok: false,
      message: invalidOrderMessage,
    });
    assert.deepEqual(await getSajuReportStatus(bad), {
      ok: false,
      message: invalidOrderMessage,
    });
    assert.deepEqual(await retrySajuReport(bad), {
      ok: false,
      message: invalidOrderMessage,
    });
    assert.deepEqual(state.calls, []);
  }

  reset();
  await finalizeSajuPayment(`  ${orderId.toUpperCase()}  `);
  assert.equal(state.calls[0].orderId, orderId);
  assert.equal(state.calls[1].orderId, orderId);
  assert.equal(state.calls[4].orderId, orderId);
});

test("액션은 서버 전용이고 구간 설정을 두지 않는다", () => {
  const source = readFileSync(
    new URL("../lib/ai-saju/report-actions.ts", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  assert.match(source, /^"use server";/);
  assert.match(source, /import "server-only"/);
  assert.match(source, /confirmSajuPayment/);
  assert.doesNotMatch(source, /grantSajuAccess/);
  assert.match(source, /hasSajuAccess/);
  assert.match(source, /generateSajuReport/);
  assert.match(source, /createAdminClient/);
  assert.match(source, /from "\.\/order-actions"/);
  assert.match(source, /from "\.\/access"/);
  assert.match(source, /from "\.\/report"/);
  assert.match(source, /from "@\/lib\/supabase\/admin"/);
  assert.equal(source.includes("export const maxDuration"), false);
  assert.equal(source.includes("export const dynamic"), false);
  assert.equal(source.includes("export const revalidate"), false);
  assert.equal(source.includes("export const runtime"), false);
  assert.equal(source.includes("customer_name"), false);
  assert.equal(source.includes("customer_phone"), false);
  assert.equal(source.includes("lookup-"), false);
  assert.equal(source.includes("usage-log"), false);
  assert.equal(source.includes("@/lib/payments"), false);
  assert.equal(source.includes("@/lib/saju"), false);
  assert.equal(source.includes('@/lib/ai"'), false);
});

test("대기·취소·만료 주문은 쿠키가 있어도 상태를 주거나 다시 만들지 않는다", async () => {
  for (const changes of [
    { payment_status: "pending" },
    { payment_status: "cancelled" },
    { expires_at: new Date().toISOString() },
    { expires_at: null },
  ]) {
    reset({
      dbResult: {
        data: paidRow({ payment_method: "bank_transfer", ...changes }),
        error: null,
      },
    });
    assert.deepEqual(await getSajuReportStatus(orderId), {
      ok: false,
      message: noAccessMessage,
    });
    assert.deepEqual(await retrySajuReport(orderId), {
      ok: false,
      message: noAccessMessage,
    });
    assert.equal(names().includes("generate"), false);
  }
});

test("환불 주문은 권한이 있을 때만 환불로 알리고 다시 만들지 않는다", async () => {
  const refundedMessage = "환불이 끝난 주문이에요. 결과지는 열리지 않아요.";
  reset({
    dbResult: {
      data: paidRow({ payment_status: "refunded" }),
      error: null,
    },
  });
  assert.deepEqual(await getSajuReportStatus(orderId), {
    ok: false,
    message: refundedMessage,
    refunded: true,
  });
  assert.deepEqual(await retrySajuReport(orderId), {
    ok: false,
    message: refundedMessage,
    refunded: true,
  });
  assert.equal(names().includes("generate"), false);

  reset({
    access: false,
    dbResult: {
      data: paidRow({ payment_status: "refunded" }),
      error: null,
    },
  });
  assert.deepEqual(await getSajuReportStatus(orderId), {
    ok: false,
    message: noAccessMessage,
  });
  assert.deepEqual(await retrySajuReport(orderId), {
    ok: false,
    message: noAccessMessage,
  });

  reset({
    dbResult: {
      data: paidRow({ payment_status: "refunded" }),
      error: null,
    },
  });
  assert.deepEqual(await finalizeSajuPayment(orderId), {
    ok: false,
    message: noAccessMessage,
  });
});

test("유효한 무통장 회원 주문은 본인 세션으로만 상태 확인과 재생성이 된다", async () => {
  const dbResult = {
    data: paidRow({ user_id: memberId, payment_method: "bank_transfer" }),
    error: null,
  };
  reset({ dbResult, access: false, userId: memberId });
  assert.deepEqual(await getSajuReportStatus(orderId), {
    ok: true,
    reportStatus: "ready",
  });
  assert.deepEqual(await retrySajuReport(orderId), {
    ok: true,
    reportStatus: "ready",
  });

  reset({ dbResult, userId: otherMemberId });
  assert.deepEqual(await getSajuReportStatus(orderId), {
    ok: false,
    message: noAccessMessage,
  });
  assert.deepEqual(await retrySajuReport(orderId), {
    ok: false,
    message: noAccessMessage,
  });
  assert.equal(names().includes("generate"), false);
});

test("KCP 결과지 확인은 무통장 주문이나 만료된 결제에 쿠키를 발급하지 않는다", async () => {
  for (const changes of [
    { payment_method: "bank_transfer" },
    { expires_at: "2000-01-01T00:00:00Z" },
  ]) {
    reset({ dbResult: { data: paidRow(changes), error: null } });
    assert.deepEqual(await finalizeSajuPayment(orderId), {
      ok: false,
      message: noAccessMessage,
    });
    assert.deepEqual(names(), ["confirm", "access", "admin", "read"]);
  }
});

test("확정된 KCP 주문은 열람 권한으로 결과지를 만들고 실패하면 다시 시도한다", async () => {
  for (const paymentMethod of ["kcp_test", "kcp_live"]) {
    const row = paidRow({ payment_method: paymentMethod });
    reset({
      confirmResult: { ok: false, code: "kcp", message: "포트원 결제 아님" },
      dbResult: { data: row, error: null },
      generateResult: { ok: false, error: "ai_failed" },
    });
    await withConsole(async () => {
      assert.deepEqual(await finalizeSajuPayment(orderId), {
        ok: true,
        reportStatus: "failed",
      });
    });
    assert.deepEqual(names(), [
      "confirm",
      "access",
      "admin",
      "read",
      "generate",
    ]);
    assert.equal(row.payment_status, "paid");
    state.generateResult = { ok: true, status: "ready" };
    assert.deepEqual(await retrySajuReport(orderId), {
      ok: true,
      reportStatus: "ready",
    });
  }
});

test("KCP 주문 UUID만 알거나 아직 미결제면 열람 쿠키 발급과 생성을 하지 않는다", async () => {
  const confirmResult = { ok: false, code: "kcp", message: "포트원 결제 아님" };
  for (const [access, paymentStatus] of [
    [false, "paid"],
    [true, "pending"],
  ]) {
    reset({
      access,
      confirmResult,
      dbResult: {
        data: paidRow({
          payment_method: "kcp_live",
          payment_status: paymentStatus,
        }),
        error: null,
      },
    });
    assert.deepEqual(await finalizeSajuPayment(orderId), {
      ok: false,
      message: noAccessMessage,
    });
    assert.equal(names().includes("grant"), false);
    assert.equal(names().includes("generate"), false);
  }
});
