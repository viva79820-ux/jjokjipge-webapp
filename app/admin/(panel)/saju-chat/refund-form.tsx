"use client";

import { reflectSajuChatFullRefund } from "@/lib/admin/saju-chat-refund-actions";
import {
  isSajuKcpPaymentMethod,
  type SajuPaymentMethod,
} from "@/lib/admin/saju-order-rules";
import { ReviewForm } from "./review-form";

export function SajuChatRefundForm({
  orderId,
  facts,
  paymentMethod = "portone_test",
}: {
  orderId: string;
  facts: [string, string][];
  paymentMethod?: SajuPaymentMethod;
}) {
  // 기존 주문 화면은 포트원 주문에만 확인 정보를 넘긴다.
  if (!facts.length) return null;
  const isKcp = isSajuKcpPaymentMethod(paymentMethod);
  return (
    <ReviewForm
      label={isKcp ? "전액 환불" : "전액 환불 반영"}
      secondary
      action={reflectSajuChatFullRefund}
      review={() => ({
        facts,
        confirm: isKcp ? "결제 취소하고 반영" : "대조하고 반영",
      })}
    >
      <input type="hidden" name="orderId" value={orderId} />
      <p className="text-sm text-muted">
        {isKcp
          ? "KCP에서 결제를 전액 취소한 뒤 환불 상태를 반영합니다."
          : "포트원에서 전액 취소가 끝난 결제를 확인하고 환불 상태를 반영합니다."}
      </p>
    </ReviewForm>
  );
}
