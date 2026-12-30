import {
  getSajuChatKcpCheckoutMethod,
  startSajuChatKcpCheckout,
} from "@/lib/ai-saju/chat/kcp-checkout-actions";
import { createSajuChatKcpPassOrder } from "@/lib/ai-saju/chat/pass-order-actions";

export type ChatPassKcpMethod = "kcp_test" | "kcp_live";

export const chatPassTestPaymentNote = "테스트 결제 · 실제 청구 없음";

const checkoutFailed = "결제창을 열지 못했어요. 다시 시도해 주세요.";
const orderFailed = "상담권 주문을 준비하지 못했어요. 다시 시도해 주세요.";
const loginRequired = "로그인 상태를 확인한 뒤 다시 시도해 주세요.";

export async function readChatPassKcpMethod(): Promise<ChatPassKcpMethod | null> {
  try {
    return await getSajuChatKcpCheckoutMethod();
  } catch {
    return null;
  }
}

function checkoutDevice() {
  return window.matchMedia("(hover: hover) and (pointer: fine)").matches
    ? "web"
    : "mobile";
}

function submitKcpPayment(payUrl: string, fields: Record<string, string>) {
  const form = document.createElement("form");
  form.method = "POST";
  form.action = payUrl;
  form.hidden = true;
  for (const [name, value] of Object.entries(fields)) {
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }
  // 제출 직후 폼을 지우면 브라우저가 POST를 취소한다.
  document.body.appendChild(form);
  form.submit();
}

export async function startChatPassKcpCheckout(
  requestKey: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const order = await createSajuChatKcpPassOrder(requestKey);
    if (!order.ok) {
      return {
        ok: false,
        message: order.error === "login_required" ? loginRequired : orderFailed,
      };
    }
    const checkout = await startSajuChatKcpCheckout({
      orderId: order.orderId,
      device: checkoutDevice(),
    });
    if (!checkout.ok) return { ok: false, message: checkout.message };
    submitKcpPayment(checkout.payUrl, checkout.fields);
    return { ok: true };
  } catch {
    return { ok: false, message: checkoutFailed };
  }
}
