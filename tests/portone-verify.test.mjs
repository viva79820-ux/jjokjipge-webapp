import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const sourceUrl = new URL("../lib/payments/portone.ts", import.meta.url);
const source = readFileSync(sourceUrl, "utf8").replace(/\r\n/g, "\n");
const secret = "fixture-portone-secret";
const paidAt = "2026-12-03T04:00:00.000Z";
const chatPaymentId = "saju-chat-stored/order";

function loadModule(file, adapters) {
  const compiled = ts.transpileModule(
    readFileSync(new URL(file, import.meta.url), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  const exports = {};
  new Function("require", "exports", compiled)((name) => {
    if (!(name in adapters)) throw new Error(`Unexpected dependency: ${name}`);
    return adapters[name];
  }, exports);
  return exports;
}

const {
  sajuPaymentId,
  getPortonePayment,
  verifyPortonePaid,
  verifySajuChatFullRefund,
} = loadModule("../lib/payments/portone.ts", { "server-only": {} });

function envWithSecret() {
  return { PORTONE_API_SECRET: secret };
}

function paymentBody(overrides = {}) {
  return {
    status: "PAID",
    amount: { total: 39800, paid: 1 },
    currency: "KRW",
    paidAt,
    ...overrides,
  };
}

function refundBody(overrides = {}) {
  return {
    id: chatPaymentId,
    status: "CANCELLED",
    currency: "KRW",
    amount: { total: 9_900, cancelled: 9_900 },
    ...overrides,
  };
}

function jsonResponse(status, body, options = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    async json() {
      if (options.jsonError) throw options.jsonError;
      return body;
    },
    body: {
      async cancel() {
        options.cancelled = true;
      },
    },
  };
}

function deps(fetchImpl, env = envWithSecret()) {
  return { fetchImpl, env };
}

test("sajuPaymentId ties one order to one payment", () => {
  assert.equal(sajuPaymentId("order-1"), "saju-order-1");
  assert.match(source, /^import "server-only";/);
  assert.match(source, /const portoneTimeoutMs = 10_000;/);
  assert.match(source, /AbortSignal\.timeout\(portoneTimeoutMs\)/);
});

test("a missing secret does not call fetch", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    throw new Error("fetch should not run");
  };
  for (const env of [{}, { PORTONE_API_SECRET: "   " }]) {
    const result = await getPortonePayment(
      "saju-order-1",
      deps(fetchImpl, env),
    );
    assert.deepEqual(result, { ok: false, error: "config_missing" });
  }
  assert.equal(calls, 0);
});

test("the lookup uses the PortOne V2 payment URL and header", async () => {
  const paymentId = sajuPaymentId("ord/1");
  let seenUrl = "";
  let seenInit = null;
  const result = await verifyPortonePaid(
    paymentId,
    39800,
    deps(async (url, init) => {
      seenUrl = String(url);
      seenInit = init;
      return jsonResponse(200, paymentBody());
    }),
  );
  assert.equal(paymentId, "saju-ord/1");
  assert.equal(seenUrl, "https://api.portone.io/payments/saju-ord%2F1");
  assert.equal(seenInit.method, "GET");
  assert.equal(seenInit.headers.Authorization, `PortOne ${secret}`);
  assert.equal(seenUrl.includes(secret), false);
  assert.deepEqual(result, { ok: true, paidAt });
});

test("PAID with the same KRW amount is accepted", async () => {
  const fetchImpl = async () => jsonResponse(200, paymentBody());
  const loaded = await getPortonePayment("saju-order-1", deps(fetchImpl));
  assert.deepEqual(loaded, {
    ok: true,
    status: "PAID",
    amountTotal: 39800,
    currency: "KRW",
    paidAt,
  });
  const verified = await verifyPortonePaid(
    "saju-order-1",
    39800,
    deps(fetchImpl),
  );
  assert.deepEqual(verified, { ok: true, paidAt });
});

test("a different amount is never accepted", async () => {
  const result = await verifyPortonePaid(
    "saju-order-1",
    39800,
    deps(async () =>
      jsonResponse(200, paymentBody({ amount: { total: 1000, paid: 39800 } })),
    ),
  );
  assert.deepEqual(result, { ok: false, reason: "amount_mismatch" });
  assert.equal(JSON.stringify(result).includes(secret), false);
});

test("a status other than PAID is not paid", async () => {
  for (const status of ["READY", "PARTIAL_CANCELLED", "CANCELLED"]) {
    const result = await verifyPortonePaid(
      "saju-order-1",
      39800,
      deps(async () => jsonResponse(200, paymentBody({ status }))),
    );
    assert.deepEqual(result, { ok: false, reason: "not_paid" });
  }
});

test("a currency other than KRW is rejected", async () => {
  const result = await verifyPortonePaid(
    "saju-order-1",
    39800,
    deps(async () => jsonResponse(200, paymentBody({ currency: "USD" }))),
  );
  assert.deepEqual(result, { ok: false, reason: "currency_mismatch" });
});

test("404 is not found and the body is not returned", async () => {
  const result = await verifyPortonePaid(
    "saju-missing",
    39800,
    deps(async () =>
      jsonResponse(
        404,
        { secret },
        {
          jsonError: new Error(`body ${secret}`),
        },
      ),
    ),
  );
  assert.deepEqual(result, { ok: false, reason: "not_found" });
  assert.equal(JSON.stringify(result).includes(secret), false);
});

test("500 is an http error without the response body", async () => {
  const result = await getPortonePayment(
    "saju-order-1",
    deps(async () => {
      throw new Error(`network ${secret}`);
    }),
  );
  const httpError = await getPortonePayment(
    "saju-order-1",
    deps(async () =>
      jsonResponse(500, null, { jsonError: new Error(`body ${secret}`) }),
    ),
  );
  assert.deepEqual(result, { ok: false, error: "http_error" });
  assert.deepEqual(httpError, { ok: false, error: "http_error" });
  assert.equal(JSON.stringify(result).includes(secret), false);
  assert.equal(JSON.stringify(httpError).includes(secret), false);
});

test("invalid JSON and a payment missing amount.total are invalid", async () => {
  const invalidJson = await getPortonePayment(
    "saju-order-1",
    deps(async () =>
      jsonResponse(200, null, {
        jsonError: new SyntaxError(`bad json ${secret}`),
      }),
    ),
  );
  const missingAmount = await verifyPortonePaid(
    "saju-order-1",
    39800,
    deps(async () =>
      jsonResponse(200, { status: "PAID", currency: "KRW", paidAt }),
    ),
  );
  const stringAmount = await verifyPortonePaid(
    "saju-order-1",
    39800,
    deps(async () =>
      jsonResponse(200, paymentBody({ amount: { total: "39800" } })),
    ),
  );
  assert.deepEqual(invalidJson, { ok: false, error: "invalid_response" });
  assert.deepEqual(missingAmount, { ok: false, reason: "invalid_response" });
  assert.deepEqual(stringAmount, { ok: false, reason: "invalid_response" });
  assert.equal(JSON.stringify(invalidJson).includes(secret), false);
});

test("a timeout does not include the secret", async () => {
  const result = await verifyPortonePaid(
    "saju-order-1",
    39800,
    deps(async () => {
      const error = new Error(`timed out ${secret}`);
      error.name = "TimeoutError";
      throw error;
    }),
  );
  assert.deepEqual(result, { ok: false, reason: "timeout" });
  assert.equal(JSON.stringify(result).includes(secret), false);
});

test("paid verification still ignores refund fields", async () => {
  const result = await verifyPortonePaid(
    chatPaymentId,
    39800,
    deps(async () =>
      jsonResponse(
        200,
        paymentBody({
          id: "different-payment",
          amount: { total: 39800, cancelled: "invalid" },
          paidAt: undefined,
        }),
      ),
    ),
  );
  assert.deepEqual(result, { ok: true, paidAt: null });
});

test("a full refund is verified using the stored payment ID and GET", async () => {
  const calls = [];
  const result = await verifySajuChatFullRefund(
    chatPaymentId,
    deps(async (url, init) => {
      calls.push({ url, method: init.method });
      return jsonResponse(200, refundBody({ secret }));
    }),
  );
  assert.deepEqual(calls, [
    {
      url: "https://api.portone.io/payments/saju-chat-stored%2Forder",
      method: "GET",
    },
  ]);
  assert.deepEqual(result, { ok: true });
});

test("a missing stored payment ID is rejected without a lookup", async () => {
  let calls = 0;
  const lookup = deps(async () => {
    calls += 1;
    return jsonResponse(200, refundBody());
  });
  for (const paymentId of [undefined, null, "", " "]) {
    const result = await verifySajuChatFullRefund(paymentId, lookup);
    assert.deepEqual(result, { ok: false, reason: "invalid_payment_id" });
  }
  assert.equal(calls, 0);
});

test("the refund must match all required fields", async (t) => {
  const cases = {
    "different payment ID": { id: "another-payment" },
    "missing payment ID": { id: undefined },
    "missing status": { status: undefined },
    "partially cancelled status": { status: "PARTIAL_CANCELLED" },
    "partial refund amount": { amount: { total: 9_900, cancelled: 4_950 } },
    "different total": { amount: { total: 10_000, cancelled: 9_900 } },
    "different currency": { currency: "USD" },
    "missing currency": { currency: undefined },
    "missing amount": { amount: undefined },
    "missing total": { amount: { cancelled: 9_900 } },
    "missing cancelled amount": { amount: { total: 9_900 } },
  };

  for (const [name, overrides] of Object.entries(cases)) {
    await t.test(name, async () => {
      const result = await verifySajuChatFullRefund(
        chatPaymentId,
        deps(async () => jsonResponse(200, refundBody(overrides))),
      );
      assert.deepEqual(result, { ok: false, reason: "not_full_refund" });
    });
  }
});

test("the refund rejects invalid numbers in either amount field", async () => {
  for (const field of ["total", "cancelled"]) {
    for (const value of [
      "9900",
      null,
      NaN,
      Infinity,
      -9_900,
      9_900.5,
      2 ** 53,
    ]) {
      const amount = { total: 9_900, cancelled: 9_900, [field]: value };
      const result = await verifySajuChatFullRefund(
        chatPaymentId,
        deps(async () => jsonResponse(200, refundBody({ amount }))),
      );
      assert.deepEqual(result, { ok: false, reason: "not_full_refund" });
    }
  }
});

test("refund lookup failures only return safe reasons", async (t) => {
  const cases = [
    ["missing configuration", "config_missing", deps(assert.fail, {})],
    [
      "missing payment",
      "not_found",
      deps(async () => jsonResponse(404, { secret })),
    ],
    [
      "HTTP error",
      "http_error",
      deps(async () => jsonResponse(500, { secret })),
    ],
    [
      "network error",
      "http_error",
      deps(async () => {
        throw new Error(secret);
      }),
    ],
    [
      "invalid JSON",
      "invalid_response",
      deps(async () =>
        jsonResponse(200, null, { jsonError: new SyntaxError(secret) }),
      ),
    ],
    [
      "timeout",
      "timeout",
      deps(async () => {
        throw new DOMException(secret, "TimeoutError");
      }),
    ],
  ];

  for (const [name, reason, lookup] of cases) {
    await t.test(name, async () => {
      const result = await verifySajuChatFullRefund(chatPaymentId, lookup);
      assert.deepEqual(result, { ok: false, reason });
    });
  }
});
