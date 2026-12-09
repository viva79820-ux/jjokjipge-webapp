"use client";

import { reflectSajuChatFullRefund } from "@/lib/admin/saju-chat-refund-actions";
import { ReviewForm } from "./review-form";

export function SajuChatRefundForm({
  orderId,
  facts,
}: {
  orderId: string;
  facts: [string, string][];
}) {
  return (
    <ReviewForm
      label="전액 환불 반영"
      secondary
      action={reflectSajuChatFullRefund}
      review={() => ({ facts, confirm: "대조하고 반영" })}
    >
      <input type="hidden" name="orderId" value={orderId} />
      <p className="text-sm text-muted">
        포트원에서 전액 취소가 끝난 결제를 확인하고 환불 상태를 반영합니다.
      </p>
    </ReviewForm>
  );
}
