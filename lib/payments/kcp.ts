import "server-only";

import { createPrivateKey, sign, type KeyObject } from "node:crypto";

const timeoutMs = 15_000;
const approvePayTypes = ["PACA", "PABK", "PAMC", "PAPT", "PATK"] as const;
const litePayMethods = ["CARD", "BANK", "MOBX", "GIFT", "TPNT"] as const;

type KcpFailure = { ok: false; code: string; message: string };
type KcpApproval =
  | {
      ok: true;
      tno: string;
      amount: number;
      payMethod: string;
      appTime: string;
      cardName?: string;
    }
  | (KcpFailure & { needsCancel?: true; tno?: string });
type KcpCancellation =
  | KcpFailure
  | {
      ok: true;
      canceledAmount: number | null;
      remainingAmount?: number;
      tno?: string;
      cancelSeq?: string;
      canceledAt?: string;
      cardCanceledAmount?: number;
      couponCanceledAmount?: number;
    };
type KcpLiteRegistration =
  | KcpFailure
  | {
      ok: true;
      payUrl: string;
      approvalKey: string;
      traceNo: string;
      paymentMethod: string;
      fields: Record<string, string>;
    };

function normalizePem(value?: string): string {
  return value?.replace(/\\r\\n|\\n/g, "\n").trim() ?? "";
}

export function kcpConfig() {
  const env = process.env.KCP_ENV;
  const siteCd = process.env.KCP_SITE_CD?.trim();
  const certificate =
    /^-----BEGIN CERTIFICATE-----([\s\S]+)-----END CERTIFICATE-----$/
      .exec(normalizePem(process.env.KCP_CERT_INFO))?.[1]
      .replace(/\s/g, "");
  const pem = normalizePem(process.env.KCP_PRIVATE_KEY);
  const passphrase = process.env.KCP_PRIVATE_KEY_PASSWORD;

  if (
    (env !== "test" && env !== "live") ||
    !siteCd ||
    !/^[A-Z0-9]{5}$/.test(siteCd) ||
    !certificate ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(certificate) ||
    !/^-----BEGIN (?:ENCRYPTED )?PRIVATE KEY-----/.test(pem) ||
    passphrase === undefined ||
    (pem.startsWith("-----BEGIN ENCRYPTED PRIVATE KEY-----") && !passphrase)
  ) {
    return null;
  }

  try {
    const privateKey = createPrivateKey({ key: pem, passphrase });
    if (privateKey.asymmetricKeyType !== "rsa") return null;
    return {
      env,
      siteCd,
      certInfo: `-----BEGIN CERTIFICATE-----${certificate}-----END CERTIFICATE-----`,
      privateKey,
      baseUrl:
        env === "test" ? "https://stg-spl.kcp.co.kr" : "https://spl.kcp.co.kr",
    };
  } catch {
    return null;
  }
}

function signText(text: string, key: KeyObject): string {
  return sign("RSA-SHA256", Buffer.from(text, "utf8"), key).toString("base64");
}

export function kcpSign(text: string): string {
  const config = kcpConfig();
  if (!config) throw new Error("KCP 서명 설정이 올바르지 않습니다.");
  return signText(text, config.privateKey);
}

function failure(code: string, message: string): KcpFailure {
  return { ok: false, code, message };
}

const configFailure = () =>
  failure("config", "KCP 연동 설정이 올바르지 않습니다.");
const inputFailure = () =>
  failure("invalid_input", "KCP 요청 값이 올바르지 않습니다.");
const invalidResponse = () =>
  failure("invalid_response", "KCP 응답에서 필요한 값을 확인할 수 없습니다.");
const networkFailure = () =>
  failure("network", "KCP 서버와 통신하지 못했습니다.");

async function postKcp(
  config: NonNullable<ReturnType<typeof kcpConfig>>,
  path: string,
  fields: Record<string, string>,
): Promise<KcpFailure | { ok: true; data: Record<string, unknown> }> {
  let response: Response;
  try {
    response = await fetch(`${config.baseUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        site_cd: config.siteCd,
        kcp_cert_info: config.certInfo,
        ...fields,
      }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return networkFailure();
  }

  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    return failure("http", "KCP 서버가 요청을 처리하지 못했습니다.");
  }

  try {
    const data: unknown = await response.json();
    if (typeof data !== "object" || data === null || Array.isArray(data)) {
      return invalidResponse();
    }
    return { ok: true, data: data as Record<string, unknown> };
  } catch (error) {
    return error instanceof SyntaxError ? invalidResponse() : networkFailure();
  }
}

function checkResult(code: unknown, message: string): KcpFailure | null {
  if (code === "0000") return null;
  // 응답 메시지에 요청값이 포함되어도 호출자에게 전달하지 않는다.
  return typeof code === "string" && /^[A-Z0-9]{4}$/.test(code)
    ? failure(code, message)
    : invalidResponse();
}

function isWon(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 999_999_999_999
  );
}

function readWon(value: unknown): number | undefined {
  if (typeof value === "string" && /^\d{1,12}$/.test(value)) {
    return Number(value);
  }
  return isWon(value) ? value : undefined;
}

function isOrderNo(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= 50 &&
    !/[\r\n^]/.test(value)
  );
}

function isTno(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9]{14}$/.test(value);
}

function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== "string" || !value.startsWith("https://")) return false;
  try {
    const url = new URL(value);
    return !url.username && !url.password;
  } catch {
    return false;
  }
}

const appTimeFields: Record<string, string> = {
  PAMC: "hp_app_time",
  PAPT: "pnt_app_time",
  PATK: "tk_app_time",
  PAKM: "app_easypoint_time",
  PATO: "app_easypoint_time",
  PASG: "app_easypoint_time",
  PASM: "app_easypoint_time",
  PANP: "app_easypoint_time",
};

export async function approveKcpPayment({
  encData,
  encInfo,
  tranCd,
  orderNo,
  amount,
  payType,
}: {
  encData: string;
  encInfo: string;
  tranCd: string;
  orderNo: string;
  amount: number;
  payType: (typeof approvePayTypes)[number];
}): Promise<KcpApproval> {
  const config = kcpConfig();
  if (!config) return configFailure();
  if (
    typeof encData !== "string" ||
    !encData ||
    typeof encInfo !== "string" ||
    !encInfo ||
    typeof tranCd !== "string" ||
    !/^\d{8}$/.test(tranCd) ||
    !isOrderNo(orderNo) ||
    !isWon(amount) ||
    amount <= 0 ||
    !approvePayTypes.includes(payType)
  ) {
    return inputFailure();
  }

  const result = await postKcp(config, "/gw/enc/v1/payment", {
    enc_data: encData,
    enc_info: encInfo,
    tran_cd: tranCd,
    ordr_no: orderNo,
    ordr_idxx: orderNo,
    ordr_mony: String(amount),
    pay_type: payType,
  });
  if (!result.ok) return result;
  const data = result.data;
  const rejected = checkResult(data.res_cd, "KCP 결제 승인이 거절되었습니다.");
  if (rejected) return rejected;

  const tno = isTno(data.tno) ? data.tno : undefined;
  if (readWon(data.amount) !== amount) {
    return {
      ...failure("amount_mismatch", "KCP 승인 금액이 주문 금액과 다릅니다."),
      needsCancel: true,
      ...(tno ? { tno } : {}),
    };
  }

  const payMethod = data.pay_method;
  if (
    !tno ||
    typeof payMethod !== "string" ||
    !/^[A-Z0-9]{4}$/.test(payMethod)
  ) {
    return { ...invalidResponse(), ...(tno ? { tno } : {}) };
  }
  const appTime = data[appTimeFields[payMethod] ?? "app_time"];
  if (typeof appTime !== "string" || !/^\d{14}$/.test(appTime)) {
    return { ...invalidResponse(), tno };
  }
  const cardName = data.card_name;
  return {
    ok: true,
    tno,
    amount,
    payMethod,
    appTime,
    ...(payMethod === "PACA" && typeof cardName === "string" && cardName
      ? { cardName }
      : {}),
  };
}

export async function cancelKcpPayment({
  tno,
  reason,
  partial,
}: {
  tno: string;
  reason: string;
  // 요청의 rem_mny는 이번 취소 전 잔액, 응답의 rem_mny는 취소 후 잔액이다.
  partial?: { amount: number; remainingAmount: number };
}): Promise<KcpCancellation> {
  const config = kcpConfig();
  if (!config) return configFailure();
  if (
    !isTno(tno) ||
    typeof reason !== "string" ||
    reason.length > 256 ||
    (partial !== undefined &&
      (!partial ||
        !isWon(partial.amount) ||
        !isWon(partial.remainingAmount) ||
        partial.amount <= 0 ||
        partial.amount > partial.remainingAmount))
  ) {
    return inputFailure();
  }

  const modType = partial ? "STPC" : "STSC";
  const result = await postKcp(config, "/gw/mod/v1/cancel", {
    tno,
    mod_type: modType,
    mod_desc: reason,
    kcp_sign_data: signText(
      `${config.siteCd}^${tno}^${modType}`,
      config.privateKey,
    ),
    ...(partial
      ? {
          mod_mny: String(partial.amount),
          rem_mny: String(partial.remainingAmount),
        }
      : {}),
  });
  if (!result.ok) return result;
  const rejected = checkResult(
    result.data.res_cd,
    "KCP 결제 취소가 거절되었습니다.",
  );
  if (rejected) return rejected;

  if (!partial) return { ok: true, canceledAmount: null };
  const data = result.data;
  const remainingAmount = readWon(data.rem_mny);
  const cardCanceledAmount = readWon(data.card_mod_mny);
  const couponCanceledAmount = readWon(data.coupon_mod_mny);
  return {
    ok: true,
    canceledAmount: readWon(data.mod_mny) ?? null,
    ...(remainingAmount !== undefined ? { remainingAmount } : {}),
    ...(isTno(data.tno) ? { tno: data.tno } : {}),
    ...(isTno(data.mod_pcan_seq_no) ? { cancelSeq: data.mod_pcan_seq_no } : {}),
    ...(typeof data.canc_time === "string" && /^\d{14}$/.test(data.canc_time)
      ? { canceledAt: data.canc_time }
      : {}),
    ...(cardCanceledAmount !== undefined ? { cardCanceledAmount } : {}),
    ...(couponCanceledAmount !== undefined ? { couponCanceledAmount } : {}),
  };
}

export async function registerKcpLitePay({
  orderNo,
  amount,
  productName,
  payMethod,
  regType,
  returnUrl,
  failUrl,
}: {
  orderNo: string;
  amount: number;
  productName: string;
  payMethod: (typeof litePayMethods)[number];
  regType: "web" | "mobile";
  returnUrl: string;
  failUrl: string;
}): Promise<KcpLiteRegistration> {
  const config = kcpConfig();
  if (!config) return configFailure();
  if (
    !isOrderNo(orderNo) ||
    !isWon(amount) ||
    amount <= 0 ||
    typeof productName !== "string" ||
    !productName.trim() ||
    productName.length > 100 ||
    !litePayMethods.includes(payMethod) ||
    (regType !== "web" && regType !== "mobile") ||
    !isHttpsUrl(returnUrl) ||
    returnUrl.length > 256 ||
    !isHttpsUrl(failUrl) ||
    failUrl.length > 256
  ) {
    return inputFailure();
  }

  const goodMny = String(amount);
  const orderFields = {
    ordr_idxx: orderNo,
    good_mny: goodMny,
    good_name: productName,
    pay_method: payMethod,
  };
  const result = await postKcp(config, "/std/brpay/treg", {
    ...orderFields,
    reg_type: regType,
    ret_URL: returnUrl,
    fail_url: failUrl,
    kcp_sign_data: signText(
      `${config.siteCd}^${goodMny}^${payMethod}^${regType}^${orderNo}`,
      config.privateKey,
    ),
  });
  if (!result.ok) return result;
  const rejected = checkResult(
    result.data.Code,
    "KCP 거래 등록이 거절되었습니다.",
  );
  if (rejected) return rejected;

  const { PayUrl, approvalKey, traceNo, paymentMethod } = result.data;
  if (
    !isHttpsUrl(PayUrl) ||
    typeof approvalKey !== "string" ||
    !approvalKey ||
    typeof traceNo !== "string" ||
    !traceNo ||
    typeof paymentMethod !== "string" ||
    paymentMethod !== payMethod
  ) {
    return invalidResponse();
  }
  const useEncodingFilter =
    regType === "mobile" && new URL(PayUrl).pathname === "/pay/mobileGW.kcp";
  const payUrl = useEncodingFilter
    ? new URL("jsp/encodingFilter/encodingFilter.jsp", PayUrl).href
    : PayUrl;

  return {
    ok: true,
    payUrl,
    approvalKey,
    traceNo,
    paymentMethod,
    fields: {
      site_cd: config.siteCd,
      ...orderFields,
      currency: "410",
      approval_key: approvalKey,
      Ret_URL: returnUrl,
      PayUrl,
      shop_name: "쪽집게천사",
      ...(useEncodingFilter ? { encoding_trans: "UTF-8" } : {}),
    },
  };
}
