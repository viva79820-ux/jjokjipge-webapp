import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const sourceUrl = new URL("../lib/payments/portone-client.ts", import.meta.url);
const source = readFileSync(sourceUrl, "utf8").replace(/\r\n/g, "\n");
const sdkName = "@portone/browser-sdk/v2";
const storeId = "store-test";
const channelKey = "channel-test";
const phone = "010-0000-0000";
const closedMessage = "사용자가 결제를 취소하였습니다.";

const storeEnv = "NEXT_PUBLIC_PORTONE_STORE_ID";
const channelEnv = "NEXT_PUBLIC_PORTONE_CHANNEL_KEY";

function loadModule(requestPayment) {
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const exports = {};
  new Function("require", "exports", compiled)((name) => {
    if (name !== sdkName) throw new Error(`Unexpected dependency: ${name}`);
    return { requestPayment };
  }, exports);
  return exports;
}

let envQueue = Promise.resolve();

function withEnv(values, run) {
  const task = envQueue.then(async () => {
    const previous = {
      store: process.env[storeEnv],
      channel: process.env[channelEnv],
    };
    if (values.store === undefined) delete process.env[storeEnv];
    else process.env[storeEnv] = values.store;
    if (values.channel === undefined) delete process.env[channelEnv];
    else process.env[channelEnv] = values.channel;
    try {
      return await run();
    } finally {
      if (previous.store === undefined) delete process.env[storeEnv];
      else process.env[storeEnv] = previous.store;
      if (previous.channel === undefined) delete process.env[channelEnv];
      else process.env[channelEnv] = previous.channel;
    }
  });
  envQueue = task.then(
    () => {},
    () => {},
  );
  return task;
}

function readyEnv() {
  return { store: storeId, channel: channelKey };
}

function input(overrides = {}) {
  return {
    paymentId: "saju-order-1",
    orderName: "연애·결혼 사주",
    amount: 39800,
    customerName: "상담사 A",
    customerPhone: phone,
    redirectUrl: "https://example.test/ai-saju/pay",
    ...overrides,
  };
}

test("the client module is not server-only", () => {
  assert.equal(/^import ["']server-only["']/m.test(source), false);
  assert.equal(/^["']use client["'];?$/m.test(source), false);
  assert.equal(source.includes("console."), false);
  assert.match(source, /process\.env\.NEXT_PUBLIC_PORTONE_STORE_ID/);
  assert.match(source, /process\.env\.NEXT_PUBLIC_PORTONE_CHANNEL_KEY/);
  assert.match(source, /finalizeSajuPayment/);
});

test("portoneClientConfig needs both public values", async () => {
  const { portoneClientConfig } = loadModule(async () => {
    throw new Error("sdk");
  });
  assert.deepEqual(await withEnv(readyEnv(), () => portoneClientConfig()), {
    storeId,
    channelKey,
  });
  assert.equal(
    await withEnv({ store: storeId }, () => portoneClientConfig()),
    null,
  );
  assert.equal(
    await withEnv({ channel: channelKey }, () => portoneClientConfig()),
    null,
  );
  assert.equal(
    await withEnv({ store: "  ", channel: channelKey }, () =>
      portoneClientConfig(),
    ),
    null,
  );
  assert.equal(await withEnv({}, () => portoneClientConfig()), null);
});

test("requestSajuPayment sends the documented card request", async () => {
  const calls = [];
  const { requestSajuPayment } = loadModule(async (request) => {
    calls.push(request);
    return {
      transactionType: "PAYMENT",
      txId: "tx-1",
      paymentId: request.paymentId,
    };
  });
  const result = await withEnv(readyEnv(), () => requestSajuPayment(input()));
  assert.deepEqual(result, { ok: true, paymentId: "saju-order-1" });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], {
    storeId,
    channelKey,
    paymentId: "saju-order-1",
    orderName: "연애·결혼 사주",
    totalAmount: 39800,
    currency: "KRW",
    payMethod: "CARD",
    redirectUrl: "https://example.test/ai-saju/pay",
    customer: {
      fullName: "상담사 A",
      phoneNumber: phone,
    },
  });
  assert.equal(Object.hasOwn(calls[0], "forceRedirect"), false);
});

test("상담권 카드 결제 요청에는 구매자 정보가 없고 복귀 주소가 있다", async () => {
  const calls = [];
  const { requestSajuChatPassPayment } = loadModule(async (request) => {
    calls.push(request);
    return { paymentId: request.paymentId };
  });
  const request = {
    paymentId: "saju-chat-order-1",
    orderName: "AI 사주 대화 상담권",
    amount: 9900,
    redirectUrl: "https://example.test/ai-saju/chat/pay/return?character=mago",
  };
  const result = await withEnv(readyEnv(), () =>
    requestSajuChatPassPayment(request),
  );
  assert.deepEqual(result, { ok: true, paymentId: request.paymentId });
  assert.deepEqual(calls, [
    {
      storeId,
      channelKey,
      paymentId: request.paymentId,
      orderName: request.orderName,
      totalAmount: request.amount,
      currency: "KRW",
      payMethod: "CARD",
      redirectUrl: request.redirectUrl,
    },
  ]);
});

test("결제 ID가 없는 응답은 결과지에서만 주문 ID로 보완한다", async () => {
  const { requestSajuPayment, requestSajuChatPassPayment } = loadModule(
    async () => ({}),
  );
  const request = input();
  await withEnv(readyEnv(), async () => {
    assert.deepEqual(await requestSajuChatPassPayment(request), {
      ok: false,
      reason: "failed",
    });
    assert.deepEqual(await requestSajuPayment(request), {
      ok: true,
      paymentId: request.paymentId,
    });
  });
});

test("a missing config does not call the sdk", async () => {
  let calls = 0;
  const { requestSajuPayment } = loadModule(async () => {
    calls += 1;
    return undefined;
  });
  const result = await withEnv({ store: storeId }, () =>
    requestSajuPayment(input()),
  );
  assert.deepEqual(result, { ok: false, reason: "config_missing" });
  assert.equal(calls, 0);
  assert.equal(JSON.stringify(result).includes(phone), false);
});

test("closing the window is cancelled", async () => {
  const { requestSajuPayment } = loadModule(async () => {
    return {
      transactionType: "PAYMENT",
      txId: "tx-1",
      paymentId: "saju-order-1",
      code: "UNCONFIRMED_CODE",
      message: closedMessage,
    };
  });
  const result = await withEnv(readyEnv(), () => requestSajuPayment(input()));
  assert.deepEqual(result, {
    ok: false,
    reason: "cancelled",
    message: closedMessage,
  });
});

test("another error code is failed", async () => {
  const { requestSajuPayment } = loadModule(async () => {
    return {
      transactionType: "PAYMENT",
      txId: "tx-1",
      paymentId: "saju-order-1",
      code: "PG_PROVIDER_ERROR",
      message: "한도가 부족해요",
    };
  });
  const result = await withEnv(readyEnv(), () => requestSajuPayment(input()));
  assert.deepEqual(result, {
    ok: false,
    reason: "failed",
    message: "한도가 부족해요",
  });
});

test("a thrown sdk error is failed and omits the phone", async () => {
  const { requestSajuPayment } = loadModule(async () => {
    throw new Error(`결제창을 열지 못했어요 ${phone}`);
  });
  const result = await withEnv(readyEnv(), () => requestSajuPayment(input()));
  assert.deepEqual(result, { ok: false, reason: "failed" });
});

test("an undefined sdk result is not success", async () => {
  const { requestSajuPayment } = loadModule(async () => undefined);
  const result = await withEnv(readyEnv(), () => requestSajuPayment(input()));
  assert.deepEqual(result, { ok: false, reason: "failed" });
});

test("parseSajuPaymentRedirect reads the documented query", () => {
  const { parseSajuPaymentRedirect } = loadModule(async () => undefined);
  const paid = new URLSearchParams("paymentId=saju-order-1");
  assert.deepEqual(parseSajuPaymentRedirect(paid), {
    paymentId: "saju-order-1",
    ok: true,
  });

  const failed = new URLSearchParams(
    "paymentId=saju-order-1&code=PG_PROVIDER_ERROR&message=한도가+부족해요&pgCode=CARD&pgMessage=raw",
  );
  assert.deepEqual(parseSajuPaymentRedirect(failed), {
    paymentId: "saju-order-1",
    ok: false,
    message: "한도가 부족해요",
  });

  assert.deepEqual(
    parseSajuPaymentRedirect({
      paymentId: ["saju-order-1", "other"],
      code: ["USER_CLOSED"],
      message: [closedMessage],
    }),
    {
      paymentId: "saju-order-1",
      ok: false,
      message: closedMessage,
    },
  );

  assert.deepEqual(parseSajuPaymentRedirect({}), {
    paymentId: "",
    ok: false,
  });

  assert.deepEqual(
    parseSajuPaymentRedirect({
      paymentId: "saju-order-1",
      txId: "tx-1",
      paymentToken: "token",
    }),
    { paymentId: "saju-order-1", ok: true },
  );
});
