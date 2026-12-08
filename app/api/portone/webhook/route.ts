import { after } from "next/server";
import { confirmSajuChatPassPayment } from "@/lib/ai-saju/chat/pass-payment";
import { confirmSajuPayment } from "@/lib/ai-saju/order-actions";
import { generateSajuReport } from "@/lib/ai-saju/report";
import {
  sajuChatPaymentFromPaidEvent,
  sajuOrderIdFromPaidEvent,
  verifyPortoneWebhook,
} from "@/lib/payments/portone-webhook";
import { createAdminClient } from "@/lib/supabase/admin";

// 결제 확인이 실패하면 500을 돌려 포트원이 다시 보내게 한다.
// 결과지는 응답 뒤에 만든다. 같은 주문을 두 번 만드는 방지는 generateSajuReport에 있다.

function webhookResponse(status: number) {
  return new Response(null, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function readWebhookSecret(): string | null {
  const secret = process.env.PORTONE_WEBHOOK_SECRET;
  if (typeof secret !== "string") return null;
  const trimmed = secret.trim();
  if (trimmed === "") return null;
  return trimmed;
}

async function handleChatPassPayment(orderId: string, paymentId: string) {
  try {
    const { data: order, error } = await createAdminClient()
      .from("saju_chat_orders")
      .select("payment_id")
      .eq("id", orderId)
      .maybeSingle();
    if (error) throw error;
    if (order?.payment_id !== paymentId) return webhookResponse(200);

    // 이미 시작한 주문은 기능 스위치와 관계없이 발급을 마칠 수 있어야 한다.
    const confirmed = await confirmSajuChatPassPayment(orderId);
    if (confirmed.ok) return webhookResponse(200);

    console.error("portone-webhook chat pass", confirmed.reason);
  } catch {
    console.error("portone-webhook chat pass failed");
  }
  return webhookResponse(500);
}

export async function POST(request: Request) {
  const secret = readWebhookSecret();
  if (!secret) {
    console.error("portone-webhook config");
    return webhookResponse(500);
  }

  const rawBody = await request.text();
  const verified = await verifyPortoneWebhook(rawBody, request.headers, secret);
  if (!verified.ok) {
    console.error("portone-webhook", "verify", verified.reason);
    return webhookResponse(400);
  }

  const chatPayment = sajuChatPaymentFromPaidEvent(verified.event);
  if (chatPayment) {
    return handleChatPassPayment(chatPayment.orderId, chatPayment.paymentId);
  }

  const orderId = sajuOrderIdFromPaidEvent(verified.event);
  if (!orderId) return webhookResponse(200);

  const confirmed = await confirmSajuPayment(orderId);
  if (!confirmed.ok) {
    console.error("portone-webhook", orderId, "confirm_failed");
    return webhookResponse(500);
  }

  after(async () => {
    try {
      const generated = await generateSajuReport(orderId);
      const code = generated.ok ? generated.status : generated.error;
      console.info("portone-webhook", orderId, code);
    } catch {
      console.error("portone-webhook", orderId, "generate_failed");
    }
  });

  return webhookResponse(200);
}
