"use client";

import { formatTime } from "@/lib/admin/reservation-rules";
import { confirmSajuChatDeposit } from "@/lib/admin/saju-chat-bank-actions";
import { formatWon } from "@/lib/products/rules";
import { ReviewForm } from "./review-form";

export function DepositForm({
  order,
}: {
  order: {
    id: string;
    depositor_name: string | null;
    deposit_due_at: string | null;
    amount: number;
  };
}) {
  return (
    <ReviewForm
      label="입금 확인"
      action={confirmSajuChatDeposit}
      review={() => ({
        facts: [
          ["주문 번호", order.id.slice(0, 8)],
          ["입금자명", order.depositor_name ?? "기록 없음"],
          ["금액", formatWon(order.amount)],
          ["기한 (한국)", formatTime(order.deposit_due_at)],
        ],
        confirm: "입금 확인하고 발급",
      })}
    >
      <input type="hidden" name="orderId" value={order.id} />
    </ReviewForm>
  );
}
