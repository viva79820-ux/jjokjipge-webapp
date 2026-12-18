const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export const kcpFailureMessages = {
  cancelled: "결제를 취소했어요.",
  approve_failed: "카드 결제를 승인하지 못했어요. 결제 내역을 확인해 주세요.",
  amount_mismatch: "결제 금액이 주문과 달라요. 고객센터에 문의해 주세요.",
  save_failed:
    "결제 결과를 저장하지 못했어요. 다시 결제하기 전에 고객센터에 문의해 주세요.",
  invalid: "결제 정보를 확인하지 못했어요.",
} as const;

export function readKcpPaymentReturn(params: Pick<URLSearchParams, "get">) {
  const result = params.get("result");
  if (result === "failed") {
    const code = params.get("code");
    const message =
      code && Object.hasOwn(kcpFailureMessages, code)
        ? kcpFailureMessages[code as keyof typeof kcpFailureMessages]
        : kcpFailureMessages.invalid;
    return { result, message } as const;
  }
  const orderId = params.get("order")?.toLowerCase();
  if (result === "paid" && orderId && uuidPattern.test(orderId)) {
    return { result, orderId } as const;
  }
  return { result: "invalid" } as const;
}
