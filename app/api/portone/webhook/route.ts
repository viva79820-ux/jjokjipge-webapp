import { after } from "next/server";
import { confirmSajuPayment } from "@/lib/ai-saju/order-actions";
import { generateSajuReport } from "@/lib/ai-saju/report";
import {
  sajuOrderIdFromPaidEvent,
  verifyPortoneWebhook,
} from "@/lib/payments/portone-webhook";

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
