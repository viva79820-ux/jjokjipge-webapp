import assert from "node:assert/strict";
import { constants, generateKeyPairSync, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { beforeEach, test } from "node:test";
import ts from "typescript";

const source = readFileSync(
  new URL("../lib/payments/kcp.ts", import.meta.url),
  "utf8",
);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
});
const require = createRequire(import.meta.url);
const kcp = { exports: {} };
new Function("require", "exports", outputText)(
  (id) => (id === "server-only" ? {} : require(id)),
  kcp.exports,
);
const {
  kcpConfig,
  kcpSign,
  approveKcpPayment,
  cancelKcpPayment,
  registerKcpLitePay,
} = kcp.exports;

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const privatePem = privateKey.export({ format: "pem", type: "pkcs8" });
const oneLineCert =
  "-----BEGIN CERTIFICATE-----Zml4dHVyZQ==-----END CERTIFICATE-----";
const tno = "12345678901234";
const fixtureEnv = {
  KCP_ENV: "test",
  KCP_SITE_CD: "T0000",
  KCP_CERT_INFO:
    "-----BEGIN CERTIFICATE-----\\r\\nZml4\\n dHVyZQ==\r\n-----END CERTIFICATE-----",
  KCP_PRIVATE_KEY: privatePem,
  KCP_PRIVATE_KEY_PASSWORD: "",
};
const approvalInput = {
  encData: "unchanged-encrypted-data",
  encInfo: "unchanged-encrypted-info",
  tranCd: "00100000",
  orderNo: "R-FIXTURE-1",
  amount: 10_000,
  payType: "PACA",
};
const approved = {
  res_cd: "0000",
  tno,
  amount: "10000",
  pay_method: "PACA",
  app_time: "20261218093000",
  card_name: "테스트 카드사",
  card_no: "마스킹된 테스트 카드번호",
};
const registrationInput = {
  orderNo: "R-FIXTURE-1",
  amount: 10_000,
  productName: "테스트 상담",
  payMethod: "CARD",
  regType: "mobile",
  returnUrl: "https://example.test/kcp/return",
  failUrl: "https://example.test/kcp/fail",
};
const registered = {
  Code: "0000",
  Message: "Success",
  PayUrl: "https://test-brpay.kcp.co.kr/SPAY/UTF-8/?key=unchanged%3D",
  approvalKey: "fixture-approval-key",
  traceNo: "fixture-trace-no",
  paymentMethod: "CARD",
};

beforeEach((t) => {
  const previousEnv = process.env;
  process.env = { ...fixtureEnv };
  t.after(() => {
    process.env = previousEnv;
  });
  t.mock.method(globalThis, "fetch", async () => {
    throw new Error("이 테스트에서는 실제 네트워크 요청을 보낼 수 없습니다.");
  });
});

function respond(data, status = 200) {
  fetch.mock.mockImplementation(async () => Response.json(data, { status }));
}

function sentRequest(path, host = "stg-spl.kcp.co.kr") {
  assert.equal(fetch.mock.callCount(), 1);
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(url, `https://${host}${path}`);
  assert.equal(options.method, "POST");
  assert.equal(
    options.headers["Content-Type"],
    "application/json; charset=utf-8",
  );
  assert.equal(options.cache, "no-store");
  assert.equal(options.redirect, "error");
  assert.ok(options.signal instanceof AbortSignal);
  return JSON.parse(options.body);
}

function assertSignature(text, signature) {
  assert.match(signature, /^[A-Za-z0-9+/]+={0,2}$/);
  assert.equal(
    verify(
      "sha256",
      Buffer.from(text, "utf8"),
      { key: publicKey, padding: constants.RSA_PKCS1_PADDING },
      Buffer.from(signature, "base64"),
    ),
    true,
  );
}

test("서버 전용 설정은 인증서를 한 줄로 만들고 환경별 주소를 선택한다", () => {
  assert.match(source, /^import "server-only";/);
  const config = kcpConfig();
  assert.equal(config.baseUrl, "https://stg-spl.kcp.co.kr");
  assert.equal(config.siteCd, "T0000");
  assert.equal(config.certInfo, oneLineCert);
  process.env.KCP_ENV = "live";
  assert.equal(kcpConfig().baseUrl, "https://spl.kcp.co.kr");
  process.env.KCP_ENV = "typo";
  assert.equal(kcpConfig(), null);
});

test("설정이 하나라도 없으면 요청하지 않는다", async () => {
  for (const name of Object.keys(fixtureEnv)) {
    delete process.env[name];
    assert.equal(kcpConfig(), null, name);
    process.env[name] = fixtureEnv[name];
  }
  delete process.env.KCP_SITE_CD;
  assert.equal((await approveKcpPayment(approvalInput)).code, "config");
  assert.equal(fetch.mock.callCount(), 0);
});

test("새 RSA 키로 서명하고 공개키로 평문 및 암호화 PKCS8 서명을 검증한다", () => {
  const text = "T0000^주문^10000";
  assertSignature(text, kcpSign(text));
  const passphrase = " fixture-passphrase ";
  process.env.KCP_PRIVATE_KEY = privateKey
    .export({ format: "pem", type: "pkcs8", cipher: "aes-256-cbc", passphrase })
    .replace(/\n/g, "\\n");
  process.env.KCP_PRIVATE_KEY_PASSWORD = passphrase;
  assertSignature(text, kcpSign(text));
  process.env.KCP_PRIVATE_KEY_PASSWORD = "";
  assert.equal(kcpConfig(), null);
  process.env.KCP_PRIVATE_KEY_PASSWORD = "잘못된 비밀번호";
  assert.throws(() => kcpSign(text), {
    message: "KCP 서명 설정이 올바르지 않습니다.",
  });
});

test("승인 요청은 검증 필드를 보내고 성공 응답에서 카드번호를 제외한다", async () => {
  respond(approved);
  assert.deepEqual(await approveKcpPayment(approvalInput), {
    ok: true,
    tno,
    amount: 10_000,
    payMethod: "PACA",
    appTime: approved.app_time,
    cardName: approved.card_name,
  });
  assert.deepEqual(sentRequest("/gw/enc/v1/payment"), {
    site_cd: "T0000",
    kcp_cert_info: oneLineCert,
    enc_data: approvalInput.encData,
    enc_info: approvalInput.encInfo,
    tran_cd: "00100000",
    ordr_no: "R-FIXTURE-1",
    ordr_idxx: "R-FIXTURE-1",
    ordr_mony: "10000",
    pay_type: "PACA",
  });
});

test("승인은 숫자 금액과 휴대폰 승인시각 필드를 읽는다", async () => {
  const time = "20261218100000";
  respond({
    res_cd: "0000",
    tno,
    amount: 10_000,
    pay_method: "PAMC",
    hp_app_time: time,
  });
  assert.deepEqual(
    await approveKcpPayment({ ...approvalInput, payType: "PAMC" }),
    {
      ok: true,
      tno,
      amount: 10_000,
      payMethod: "PAMC",
      appTime: time,
    },
  );
});

test("승인 거절은 KCP 코드만 보존하고 응답 오류 메시지를 전달하지 않는다", async () => {
  respond({ res_cd: "8090", res_msg: approvalInput.encData });
  assert.deepEqual(await approveKcpPayment(approvalInput), {
    ok: false,
    code: "8090",
    message: "KCP 결제 승인이 거절되었습니다.",
  });
});

test("승인 금액 불일치나 잘못된 금액 표기는 거래번호와 취소 필요 표시를 반환한다", async () => {
  for (const amount of ["9999", "1e4", null]) {
    respond({ ...approved, amount });
    assert.deepEqual(await approveKcpPayment(approvalInput), {
      ok: false,
      code: "amount_mismatch",
      message: "KCP 승인 금액이 주문 금액과 다릅니다.",
      needsCancel: true,
      tno,
    });
  }
  assert.equal(fetch.mock.callCount(), 3); // 자동 취소를 호출하지 않는다.
});

test("승인 네트워크 예외는 원인을 노출하지 않고 재시도하지 않는다", async () => {
  assert.deepEqual(await approveKcpPayment(approvalInput), {
    ok: false,
    code: "network",
    message: "KCP 서버와 통신하지 못했습니다.",
  });
  assert.equal(fetch.mock.callCount(), 1);
});

test("15초 제한의 신호는 응답 본문을 받는 중에도 적용된다", async (t) => {
  const controller = new AbortController();
  const timeout = t.mock.method(
    AbortSignal,
    "timeout",
    () => controller.signal,
  );
  fetch.mock.mockImplementation(async (_url, { signal }) => ({
    ok: true,
    json: () => {
      controller.abort();
      return Promise.reject(signal.reason);
    },
  }));
  assert.equal((await approveKcpPayment(approvalInput)).code, "network");
  assert.equal(fetch.mock.calls[0].arguments[1].signal, controller.signal);
  assert.deepEqual(timeout.mock.calls[0].arguments, [15_000]);
});

test("승인은 HTTP 실패와 잘못된 JSON을 성공으로 처리하지 않는다", async () => {
  respond(approved, 502);
  assert.equal((await approveKcpPayment(approvalInput)).code, "http");
  fetch.mock.mockImplementation(async () => new Response("<html>"));
  assert.equal(
    (await approveKcpPayment(approvalInput)).code,
    "invalid_response",
  );
});

test("전체 취소는 STSC에 서명하고 응답에 없는 취소 금액을 추정하지 않는다", async () => {
  const reason = "테스트 전체 취소";
  respond({ res_cd: "0000", tno, canc_time: "20261218093100" });
  assert.deepEqual(await cancelKcpPayment({ tno, reason }), {
    ok: true,
    canceledAmount: null,
  });
  const { kcp_sign_data: signature, ...body } =
    sentRequest("/gw/mod/v1/cancel");
  assert.deepEqual(body, {
    site_cd: "T0000",
    kcp_cert_info: oneLineCert,
    tno,
    mod_type: "STSC",
    mod_desc: reason,
  });
  assertSignature(`T0000^${tno}^STSC`, signature);
});

test("부분 취소는 STPC에 서명하고 요청 잔액과 응답 잔액을 구분한다", async () => {
  const reason = "테스트 부분 취소";
  respond({
    res_cd: "0000",
    res_msg: "정상처리",
    tno,
    mod_mny: "3000",
    rem_mny: "7000",
    mod_pcan_seq_no: "24071031943029",
    canc_time: "20261218093100",
    card_mod_mny: 3000,
    coupon_mod_mny: "0",
  });
  assert.deepEqual(
    await cancelKcpPayment({
      tno,
      reason,
      partial: { amount: 3000, remainingAmount: 10_000 },
    }),
    {
      ok: true,
      canceledAmount: 3000,
      remainingAmount: 7000,
      tno,
      cancelSeq: "24071031943029",
      canceledAt: "20261218093100",
      cardCanceledAmount: 3000,
      couponCanceledAmount: 0,
    },
  );
  const { kcp_sign_data: signature, ...body } =
    sentRequest("/gw/mod/v1/cancel");
  assert.deepEqual(body, {
    site_cd: "T0000",
    kcp_cert_info: oneLineCert,
    tno,
    mod_type: "STPC",
    mod_desc: reason,
    mod_mny: "3000",
    rem_mny: "10000",
  });
  assertSignature(`T0000^${tno}^STPC`, signature);
});

test("부분 취소 성공 응답에 없거나 형식이 맞지 않는 영수증 값은 추정하지 않는다", async () => {
  respond({
    res_cd: "0000",
    mod_pcan_seq_no: 24071031943029,
    canc_time: "2026-12-18T09:31:00Z",
    card_mod_mny: "-1000",
  });
  assert.deepEqual(
    await cancelKcpPayment({
      tno,
      reason: "테스트 부분 취소",
      partial: { amount: 3000, remainingAmount: 10_000 },
    }),
    { ok: true, canceledAmount: null },
  );
});

test("잘못된 부분 취소를 전체 취소로 바꾸거나 요청하지 않는다", async () => {
  for (const partial of [null, { amount: 3000, remainingAmount: 2999 }]) {
    const result = await cancelKcpPayment({
      tno,
      reason: "테스트 잔액",
      partial,
    });
    assert.equal(result.code, "invalid_input");
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test("LITE PAY 등록은 요청과 일치하는 결제창 필드만 돌려준다", async () => {
  respond({
    ...registered,
    kcp_cert_info: oneLineCert,
    kcp_sign_data: "fixture-signature",
    privateKey: privatePem,
  });
  const registration = await registerKcpLitePay(registrationInput);
  const { kcp_sign_data: signature, ...body } = sentRequest("/std/brpay/treg");
  assert.deepEqual(body, {
    site_cd: "T0000",
    kcp_cert_info: oneLineCert,
    ordr_idxx: "R-FIXTURE-1",
    good_mny: "10000",
    good_name: registrationInput.productName,
    pay_method: "CARD",
    reg_type: "mobile",
    ret_URL: registrationInput.returnUrl,
    fail_url: registrationInput.failUrl,
  });
  assertSignature("T0000^10000^CARD^mobile^R-FIXTURE-1", signature);
  assert.deepEqual(registration, {
    ok: true,
    payUrl: registered.PayUrl,
    approvalKey: registered.approvalKey,
    traceNo: registered.traceNo,
    paymentMethod: "CARD",
    fields: {
      site_cd: body.site_cd,
      ordr_idxx: body.ordr_idxx,
      good_mny: body.good_mny,
      good_name: body.good_name,
      currency: "410",
      pay_method: body.pay_method,
      approval_key: registered.approvalKey,
      Ret_URL: body.ret_URL,
      PayUrl: registered.PayUrl,
      shop_name: "쪽집게천사",
    },
  });
});

for (const { name, regType, original, formAction, encoding } of [
  {
    name: "모바일 테스트 주소",
    regType: "mobile",
    original: "https://testsmpay.kcp.co.kr/pay/mobileGW.kcp",
    formAction:
      "https://testsmpay.kcp.co.kr/pay/jsp/encodingFilter/encodingFilter.jsp",
    encoding: "UTF-8",
  },
  {
    name: "모바일 운영 형태 주소",
    regType: "mobile",
    original: "https://smpay.kcp.co.kr/pay/mobileGW.kcp?next=/unchanged",
    formAction:
      "https://smpay.kcp.co.kr/pay/jsp/encodingFilter/encodingFilter.jsp",
    encoding: "UTF-8",
  },
  {
    name: "같은 경로의 웹 결제",
    regType: "web",
    original: "https://testsmpay.kcp.co.kr/pay/mobileGW.kcp",
    formAction: "https://testsmpay.kcp.co.kr/pay/mobileGW.kcp",
  },
  {
    name: "경로가 다른 모바일 결제",
    regType: "mobile",
    original: "https://testsmpay.kcp.co.kr/pay/other/mobileGW.kcp",
    formAction: "https://testsmpay.kcp.co.kr/pay/other/mobileGW.kcp",
  },
]) {
  test(`LITE PAY 등록의 UTF-8 폼 제출: ${name}`, async () => {
    respond({ ...registered, PayUrl: original });
    const registration = await registerKcpLitePay({
      ...registrationInput,
      regType,
    });

    assert.equal(registration.ok, true);
    assert.equal(registration.fields.PayUrl, original);
    assert.equal(registration.fields.encoding_trans, encoding);
    assert.equal(registration.payUrl, formAction);
  });
}

test("LITE PAY 등록은 Code가 0000이 아니면 거절하고, 수단 불일치도 거절한다", async () => {
  respond({ Code: "E001", res_cd: "0000", Message: "테스트 거절" });
  assert.deepEqual(await registerKcpLitePay(registrationInput), {
    ok: false,
    code: "E001",
    message: "KCP 거래 등록이 거절되었습니다.",
  });
  respond({ ...registered, paymentMethod: "BANK" });
  assert.equal(
    (await registerKcpLitePay(registrationInput)).code,
    "invalid_response",
  );
});

test("LITE PAY 등록은 실패 주소가 없거나 HTTPS가 아니면 요청하지 않는다", async () => {
  for (const failUrl of [undefined, "http://example.test/kcp/fail"]) {
    assert.equal(
      (await registerKcpLitePay({ ...registrationInput, failUrl })).code,
      "invalid_input",
    );
  }
  assert.equal(fetch.mock.callCount(), 0);
});
