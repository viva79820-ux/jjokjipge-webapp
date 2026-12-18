import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import ts from "typescript";

const memberId = "10000000-0000-4000-8000-000000000001";
const otherMemberId = "10000000-0000-4000-8000-000000000002";
const requestKey = "abcd0000-0000-4000-8000-000000000001";
const orderFailed = { ok: false, error: "order_failed" };

function compile(path) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  return new Function("require", "exports", "process", outputText);
}

const loadAction = compile("../lib/ai-saju/chat/pass-order-actions.ts");
const loadFeature = compile("../lib/ai-saju/feature.ts");
const loadCharacters = compile("../lib/ai-saju/chat/character-key.ts");
const loadAccount = compile("../lib/payments/bank-account.ts");
const loadAccountConfig = compile("../lib/bank-transfer-config.ts");
const loadOrder = compile("../lib/ai-saju/chat/bank-pass-order.ts");

function createOrderFixture() {
  const rows = new Map();
  const calls = [];
  const failures = new Set();
  const db = createSupabaseClient("http://127.0.0.1:1", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      async fetch(input, init) {
        const url = new URL(input);
        assert.equal(url.pathname, "/rest/v1/saju_chat_orders");
        const filters = Object.fromEntries(url.searchParams);
        calls.push({ method: init.method, filters });

        if (failures.has(init.method)) {
          return Response.json(
            { code: "42501", message: "내부 DB 오류", details: memberId },
            { status: 403 },
          );
        }

        let matching;
        if (init.method === "POST") {
          assert.equal(filters.on_conflict, "request_key");
          const prefer = new Headers(init.headers).get("prefer");
          assert.match(prefer, /resolution=ignore-duplicates/);
          const row = { id: randomUUID(), ...JSON.parse(init.body) };
          if (rows.has(row.request_key)) return Response.json([]);
          rows.set(row.request_key, row);
          matching = [row];
        } else {
          assert.equal(init.method, "GET");
          const { select, ...conditions } = filters;
          assert.ok(select);
          matching = [...rows.values()].filter((row) =>
            Object.entries(conditions).every(
              ([column, value]) => value === `eq.${row[column]}`,
            ),
          );
        }

        const columns = filters.select.split(",");
        return Response.json(
          matching.map((row) =>
            Object.fromEntries(columns.map((column) => [column, row[column]])),
          ),
        );
      },
    },
  });
  return { db, rows, calls, failures };
}

function createAction(
  fixture,
  {
    saju = "1",
    chat = "1",
    user = { id: memberId },
    authError = null,
    accountReady = true,
    kcpEnv,
  } = {},
) {
  const feature = {};
  loadFeature(() => ({}), feature, {
    env: { AI_SAJU_ENABLED: saju, AI_SAJU_CHAT_ENABLED: chat },
  });
  const characters = {};
  loadCharacters(() => ({}), characters);
  const config = {};
  loadAccountConfig(() => ({}), config);
  const account = {};
  loadAccount((name) => (name === "server-only" ? {} : config), account, {
    env: accountReady
      ? {
          BANK_TRANSFER_BANK_NAME: "모형은행",
          BANK_TRANSFER_ACCOUNT_NUMBER: "0000-0000",
          BANK_TRANSFER_ACCOUNT_HOLDER: "모형예금주",
        }
      : {},
  });

  let authCalls = 0;
  let adminCalls = 0;
  const adapters = {
    "server-only": {},
    "node:crypto": { randomUUID },
    "@/lib/ai-saju/feature": feature,
    "./character-key": characters,
    "@/lib/payments/bank-account": account,
    "@/lib/supabase/server": {
      async createClient() {
        return {
          auth: {
            async getUser() {
              authCalls += 1;
              return { data: { user }, error: authError };
            },
          },
        };
      },
    },
    "@/lib/supabase/admin": {
      createAdminClient() {
        adminCalls += 1;
        return fixture.db;
      },
    },
  };
  const action = {};
  const importAdapter = (name) => {
    assert.ok(Object.hasOwn(adapters, name), `Unexpected import: ${name}`);
    return adapters[name];
  };
  loadAction(importAdapter, action, { env: { KCP_ENV: kcpEnv } });
  const order = {};
  loadOrder(importAdapter, order);

  return {
    create: action.createSajuChatPassOrder,
    createKcp: action.createSajuChatKcpPassOrder,
    createBank: action.createSajuChatBankPassOrder,
    readBank: order.readSajuChatBankPassOrder,
    get authCalls() {
      return authCalls;
    },
    get adminCalls() {
      return adminCalls;
    },
  };
}

test("두 스위치가 모두 켜졌을 때만 주문할 수 있다", async () => {
  const fixture = createOrderFixture();
  for (const options of [{ saju: "0" }, { chat: "0" }]) {
    const action = createAction(fixture, options);
    assert.deepEqual(await action.create(requestKey), {
      ok: false,
      error: "disabled",
    });
    assert.equal(action.authCalls, 0);
    assert.equal(action.adminCalls, 0);
  }
  assert.equal(fixture.calls.length, 0);
});

test("잘못된 요청 키는 인증과 DB 호출 전에 거절한다", async () => {
  const fixture = createOrderFixture();
  const action = createAction(fixture);
  for (const value of [
    null,
    123,
    { requestKey },
    "not-a-uuid",
    `${requestKey}\n`,
    ` ${requestKey}`,
  ]) {
    assert.deepEqual(await action.create(value), {
      ok: false,
      error: "invalid_request",
    });
  }
  assert.equal(action.authCalls, 0);
  assert.equal(action.adminCalls, 0);
  assert.equal(fixture.calls.length, 0);
});

test("로그아웃, 인증 오류, 익명 세션은 주문할 수 없다", async () => {
  const fixture = createOrderFixture();
  for (const options of [
    { user: null },
    { authError: { message: "인증 오류" } },
    { user: { id: memberId, is_anonymous: true } },
  ]) {
    const action = createAction(fixture, options);
    assert.deepEqual(await action.create(requestKey), {
      ok: false,
      error: "login_required",
    });
    assert.equal(action.authCalls, 1);
    assert.equal(action.adminCalls, 0);
  }
  assert.equal(fixture.calls.length, 0);
});

test("서버가 회원, UUID, 결제 ID, 가격을 정해 대기 주문을 만든다", async () => {
  const fixture = createOrderFixture();
  const action = createAction(fixture);
  const result = await action.create(requestKey);

  assert.match(
    result.orderId,
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
  assert.deepEqual(result, {
    ok: true,
    orderId: result.orderId,
    paymentId: `saju-chat-${result.orderId}`,
    amount: 9_900,
    currency: "KRW",
  });
  assert.deepEqual(fixture.rows.get(requestKey), {
    id: result.orderId,
    user_id: memberId,
    request_key: requestKey,
    payment_id: result.paymentId,
    amount: 9_900,
    currency: "KRW",
    payment_method: "portone_test",
    payment_status: "pending",
  });
  assert.deepEqual(
    fixture.calls.map(({ method }) => method),
    ["POST"],
  );
});

test("같은 회원의 동시 요청과 재시도는 같은 대기 주문을 반환한다", async () => {
  const fixture = createOrderFixture();
  const action = createAction(fixture);
  const [first, concurrent] = await Promise.all([
    action.create(requestKey),
    action.create(requestKey.toUpperCase()),
  ]);
  assert.equal(first.ok, true);
  assert.deepEqual(concurrent, first);
  assert.deepEqual(await action.create(requestKey), first);
  assert.equal(fixture.rows.size, 1);
  assert.equal(
    fixture.calls.filter(({ method }) => method === "POST").length,
    3,
  );
  assert.deepEqual(
    fixture.calls.find(({ method }) => method === "GET").filters,
    {
      select: "id,payment_id,amount,currency",
      request_key: `eq.${requestKey}`,
      user_id: `eq.${memberId}`,
      payment_method: "eq.portone_test",
      payment_status: "eq.pending",
    },
  );
});

test("다른 회원이 같은 키로 동시에 주문하면 한 회원만 정보를 받는다", async () => {
  const fixture = createOrderFixture();
  const member = createAction(fixture);
  const other = createAction(fixture, { user: { id: otherMemberId } });
  const results = await Promise.all([
    member.create(requestKey),
    other.create(requestKey),
  ]);
  assert.equal(fixture.rows.size, 1);
  const saved = fixture.rows.get(requestKey);
  const winner = saved.user_id === memberId ? 0 : 1;
  assert.equal(results[winner].orderId, saved.id);
  assert.deepEqual(results[1 - winner], orderFailed);
});

test("종료된 주문과 회원 연결이 해제된 주문은 정보를 반환하지 않는다", async () => {
  const fixture = createOrderFixture();
  const action = createAction(fixture);
  const created = await action.create(requestKey);
  const saved = fixture.rows.get(requestKey);
  assert.equal(created.ok, true);

  for (const status of ["paid", "cancelled", "refunded"]) {
    saved.payment_status = status;
    assert.deepEqual(await action.create(requestKey), orderFailed);
    assert.equal(saved.payment_status, status);
  }
  saved.payment_status = "pending";
  saved.user_id = null;
  assert.deepEqual(await action.create(requestKey), orderFailed);
  assert.equal(fixture.rows.size, 1);
  assert.equal(fixture.rows.get(requestKey).id, created.orderId);
});

test("DB 저장 및 재조회 오류는 내부 정보를 반환하지 않는다", async () => {
  const fixture = createOrderFixture();
  const action = createAction(fixture);
  fixture.failures.add("POST");
  assert.deepEqual(await action.create(requestKey), orderFailed);
  assert.deepEqual(
    fixture.calls.map(({ method }) => method),
    ["POST"],
  );
  assert.equal(fixture.rows.size, 0);

  fixture.failures.clear();
  assert.equal((await action.create(requestKey)).ok, true);
  fixture.failures.add("GET");
  assert.deepEqual(await action.create(requestKey), orderFailed);
  assert.equal(fixture.calls.at(-1).method, "GET");
  assert.equal(fixture.rows.size, 1);
});

for (const kcpEnv of ["test", "live"]) {
  test(`KCP ${kcpEnv} 주문의 결제수단과 33자 주문번호를 서버가 정한다`, async () => {
    const fixture = createOrderFixture();
    const action = createAction(fixture, { kcpEnv });
    const result = await action.createKcp(requestKey);
    assert.match(result.orderNo, /^c[0-9a-f]{32}$/);
    assert.equal(result.orderNo.length, 33);
    assert.deepEqual(result, {
      ok: true,
      orderId: result.orderId,
      orderNo: `c${result.orderId.replaceAll("-", "")}`,
      amount: 9_900,
      productName: "AI 사주 대화 상담권",
    });
    assert.deepEqual(fixture.rows.get(requestKey), {
      id: result.orderId,
      user_id: memberId,
      request_key: requestKey,
      payment_id: result.orderNo,
      amount: 9_900,
      currency: "KRW",
      payment_method: `kcp_${kcpEnv}`,
      payment_status: "pending",
    });
  });
}

test("KCP 주문은 로그인 회원만 만들 수 있다", async () => {
  const fixture = createOrderFixture();
  for (const options of [
    { user: null },
    { user: { id: memberId, is_anonymous: true } },
    { authError: { message: "인증 오류" } },
  ]) {
    const action = createAction(fixture, { kcpEnv: "test", ...options });
    assert.deepEqual(await action.createKcp(requestKey), {
      ok: false,
      error: "login_required",
    });
    assert.equal(action.adminCalls, 0);
  }
  assert.deepEqual(fixture.calls, []);
});

test("KCP 환경이 올바르지 않으면 대기 주문을 저장하지 않는다", async () => {
  const fixture = createOrderFixture();
  for (const kcpEnv of [undefined, "", "invalid"]) {
    const action = createAction(fixture, { kcpEnv });
    assert.deepEqual(await action.createKcp(requestKey), {
      ok: false,
      error: "disabled",
    });
    assert.equal(action.adminCalls, 0);
  }
  assert.deepEqual(fixture.calls, []);
});

test("KCP 재시도는 같은 회원과 결제수단의 대기 주문만 반환한다", async () => {
  const fixture = createOrderFixture();
  const action = createAction(fixture, { kcpEnv: "test" });
  const [first, retry] = await Promise.all([
    action.createKcp(requestKey),
    action.createKcp(requestKey.toUpperCase()),
  ]);
  assert.equal(first.ok, true);
  assert.deepEqual(retry, first);
  for (const options of [
    { kcpEnv: "live" },
    { kcpEnv: "test", user: { id: otherMemberId } },
  ]) {
    assert.deepEqual(
      await createAction(fixture, options).createKcp(requestKey),
      orderFailed,
    );
  }
  assert.deepEqual(await action.create(requestKey), orderFailed);
  fixture.rows.get(requestKey).payment_status = "paid";
  assert.deepEqual(await action.createKcp(requestKey), orderFailed);
  assert.equal(fixture.rows.size, 1);
});

test("무통장 주문은 스위치가 꺼져 있거나 로그인 회원이 아니면 저장하지 않는다", async () => {
  const fixture = createOrderFixture();
  for (const [options, error] of [
    [{ saju: "0" }, "disabled"],
    [{ chat: "0" }, "disabled"],
    [{ user: null }, "login_required"],
    [{ user: { id: memberId, is_anonymous: true } }, "login_required"],
    [{ authError: { message: "인증 오류" } }, "login_required"],
  ]) {
    const action = createAction(fixture, options);
    assert.deepEqual(await action.createBank(requestKey, "고객", "mago"), {
      ok: false,
      error,
    });
    assert.equal(action.adminCalls, 0);
  }
  assert.equal(fixture.calls.length, 0);
});

test("무통장 주문은 요청 키, 캐릭터, 입금자명에 실제 입력을 요구한다", async () => {
  const fixture = createOrderFixture();
  const action = createAction(fixture);
  for (const args of [
    ["잘못된 키", "고객", "mago"],
    [requestKey, "고객", "없는 캐릭터"],
    [requestKey, "고객", ["mago"]],
  ]) {
    assert.deepEqual(await action.createBank(...args), {
      ok: false,
      error: "invalid_request",
    });
  }
  for (const invalid of [
    null,
    "",
    " \t ",
    "\u200b\u3164\u2800",
    "\u0300",
    "고\n객",
    "가".repeat(21),
  ]) {
    assert.deepEqual(await action.createBank(requestKey, invalid, "mago"), {
      ok: false,
      error: "invalid_depositor",
    });
  }
  assert.equal(fixture.calls.length, 0);
  for (const name of ["김", "가".repeat(20)]) {
    assert.equal(
      (await action.createBank(randomUUID(), name, "mago")).ok,
      true,
    );
  }
});

test("계좌 안내가 준비되지 않으면 새 무통장 주문은 접수하지 않는다", async () => {
  const fixture = createOrderFixture();
  const action = createAction(fixture, { accountReady: false });
  assert.deepEqual(await action.createBank(requestKey, "고객", "mago"), {
    ok: false,
    error: "account_unavailable",
  });
  assert.equal(fixture.rows.size, 0);
  assert.ok(fixture.calls.every(({ method }) => method === "GET"));
});

test("무통장 주문 금액과 기한을 서버가 정하고 동시 재시도가 값을 바꾸지 않는다", async () => {
  const fixture = createOrderFixture();
  const action = createAction(fixture);
  const [first, retry] = await Promise.all([
    action.createBank(requestKey, "  입금 고객  ", "mago", {
      amount: 1,
      currency: "USD",
    }),
    action.createBank(requestKey.toUpperCase(), "다른 이름", "todak"),
  ]);
  assert.equal(first.ok, true);
  assert.deepEqual(retry, first);
  const row = fixture.rows.get(requestKey);
  assert.equal(row.user_id, memberId);
  assert.equal(row.amount, 9_900);
  assert.equal(row.currency, "KRW");
  assert.equal(row.payment_method, "bank_transfer");
  assert.equal(row.payment_id, null);
  assert.equal(row.payment_status, "pending");
  assert.equal(row.depositor_name, "입금 고객");
  assert.equal(row.character_key, "mago");
  assert.equal(row.id, first.orderId);
  assert.equal(row.deposit_due_at, first.depositDueAt);
  assert.equal(
    Date.parse(row.deposit_due_at) - Date.parse(row.created_at),
    86_400_000,
  );

  row.payment_status = "paid";
  assert.deepEqual(
    await action.createBank(requestKey, "다른 이름", "todak"),
    first,
  );
  const unconfigured = createAction(fixture, { accountReady: false });
  assert.deepEqual(
    await unconfigured.createBank(requestKey, "입금 고객", "mago"),
    first,
  );
  assert.equal(fixture.rows.size, 1);
});

test("다른 회원과 비회원은 무통장 주문 정보를 볼 수 없다", async () => {
  const fixture = createOrderFixture();
  const member = createAction(fixture);
  const other = createAction(fixture, { user: { id: otherMemberId } });
  const guest = createAction(fixture, { user: null });
  const created = await member.createBank(requestKey, "고객", "mago");
  assert.deepEqual(
    await other.createBank(requestKey, "고객", "mago"),
    orderFailed,
  );
  assert.equal(await other.readBank(created.orderId), null);
  assert.equal(await guest.readBank(created.orderId), null);
  assert.equal(guest.adminCalls, 0);
  assert.equal((await member.readBank(created.orderId)).depositor_name, "고객");
  assert.deepEqual(fixture.calls.at(-1).filters, {
    select: "amount,depositor_name,deposit_due_at,character_key,payment_status",
    id: `eq.${created.orderId}`,
    user_id: `eq.${memberId}`,
    payment_method: "eq.bank_transfer",
  });
  assert.deepEqual(await member.create(requestKey), orderFailed);
  const legacy = await member.create(randomUUID());
  assert.equal(await member.readBank(legacy.orderId), null);
});
