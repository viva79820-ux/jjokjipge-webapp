// 클라이언트 결제 화면에서 불러오는 모듈이다. 서버 전용 모듈이 아니다.
// 결제 완료 여부는 여기서 판단하지 않는다.

import * as PortOne from "@portone/browser-sdk/v2";

const userClosedMessage = "사용자가 결제를 취소하였습니다.";

export type PortoneClientConfig = {
  storeId: string;
  channelKey: string;
};

type SajuChatPassPaymentWindowInput = {
  paymentId: string;
  orderName: string;
  amount: number;
  redirectUrl: string;
};

export type SajuPaymentWindowInput = SajuChatPassPaymentWindowInput & {
  customerName: string;
  customerPhone: string;
};

export type SajuPaymentWindowResult =
  | { ok: true; paymentId: string }
  | {
      ok: false;
      reason: "config_missing" | "cancelled" | "failed";
      message?: string;
    };

export type SajuPaymentRedirectResult = {
  paymentId: string;
  ok: boolean;
  message?: string;
};

type SearchParams =
  URLSearchParams | Record<string, string | string[] | undefined>;

function readPublicValue(value: string | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed === "") return null;
  return trimmed;
}

export function portoneClientConfig(): PortoneClientConfig | null {
  // Next는 클라이언트 번들에서 이 속성 접근만 치환한다.
  const storeId = readPublicValue(process.env.NEXT_PUBLIC_PORTONE_STORE_ID);
  const channelKey = readPublicValue(
    process.env.NEXT_PUBLIC_PORTONE_CHANNEL_KEY,
  );
  if (!storeId || !channelKey) return null;
  return { storeId, channelKey };
}

function textWithoutPhone(
  message: unknown,
  customerPhone: string,
): string | undefined {
  if (typeof message !== "string") return undefined;
  const trimmed = message.trim();
  if (trimmed === "") return undefined;
  if (customerPhone !== "" && trimmed.includes(customerPhone)) return undefined;
  return trimmed;
}

function failedResult(message: string | undefined): SajuPaymentWindowResult {
  if (!message) return { ok: false, reason: "failed" };
  return { ok: false, reason: "failed", message };
}

export async function requestSajuPayment(
  input: SajuPaymentWindowInput,
): Promise<SajuPaymentWindowResult> {
  return requestCardPayment(input, {
    fullName: input.customerName,
    phoneNumber: input.customerPhone,
  });
}

export async function requestSajuChatPassPayment(
  input: SajuChatPassPaymentWindowInput,
): Promise<SajuPaymentWindowResult> {
  return requestCardPayment(input);
}

async function requestCardPayment(
  input: SajuChatPassPaymentWindowInput,
  customer?: { fullName: string; phoneNumber: string },
): Promise<SajuPaymentWindowResult> {
  const config = portoneClientConfig();
  if (!config) return { ok: false, reason: "config_missing" };

  let response: Awaited<ReturnType<typeof PortOne.requestPayment>>;
  try {
    response = await PortOne.requestPayment({
      storeId: config.storeId,
      channelKey: config.channelKey,
      paymentId: input.paymentId,
      orderName: input.orderName,
      totalAmount: input.amount,
      currency: "KRW",
      payMethod: "CARD",
      redirectUrl: input.redirectUrl,
      ...(customer ? { customer } : {}),
    });
  } catch (error) {
    const message =
      typeof error === "object" && error !== null && "message" in error
        ? textWithoutPhone(error.message, customer?.phoneNumber ?? "")
        : undefined;
    return failedResult(message);
  }

  if (!response || response.code === undefined) {
    if (!response) return { ok: false, reason: "failed" };
    // 결제창 응답은 서버 검증으로 넘긴다.
    if (typeof response.paymentId === "string" && response.paymentId !== "") {
      return { ok: true, paymentId: response.paymentId };
    }
    // 결과지 결제는 기존 finalizeSajuPayment 흐름에서 주문 ID를 확인한다.
    if (customer) return { ok: true, paymentId: input.paymentId };
    return { ok: false, reason: "failed" };
  }

  const message = textWithoutPhone(
    response.message,
    customer?.phoneNumber ?? "",
  );
  if (message === userClosedMessage) {
    return { ok: false, reason: "cancelled", message };
  }
  return failedResult(message);
}

function firstParam(
  searchParams: SearchParams,
  key: string,
): string | undefined {
  if (searchParams instanceof URLSearchParams) {
    const value = searchParams.get(key);
    if (value === null) return undefined;
    return value;
  }
  const value = searchParams[key];
  if (Array.isArray(value)) {
    const first = value[0];
    if (typeof first !== "string") return undefined;
    return first;
  }
  if (typeof value !== "string") return undefined;
  return value;
}

export function parseSajuPaymentRedirect(
  searchParams: SearchParams,
): SajuPaymentRedirectResult {
  const paymentId = firstParam(searchParams, "paymentId") ?? "";
  const code = firstParam(searchParams, "code");
  const message = firstParam(searchParams, "message");
  const trimmedMessage =
    typeof message === "string" && message.trim() !== ""
      ? message.trim()
      : undefined;

  // code가 없는 리디렉션은 결제 완료가 아니다.
  // 서버의 finalizeSajuPayment가 포트원 API로 다시 확인한다.
  if ((code === undefined || code === "") && paymentId !== "") {
    if (!trimmedMessage) return { paymentId, ok: true };
    return { paymentId, ok: true, message: trimmedMessage };
  }

  if (!trimmedMessage) return { paymentId, ok: false };
  return { paymentId, ok: false, message: trimmedMessage };
}
