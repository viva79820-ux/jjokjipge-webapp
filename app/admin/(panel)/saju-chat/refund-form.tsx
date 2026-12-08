"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { reflectSajuChatFullRefund } from "@/lib/admin/saju-chat-refund-actions";

const initialState = { success: false, message: "" };

export function SajuChatRefundForm({ orderId }: { orderId: string }) {
  const [state, formAction, pending] = useActionState(
    reflectSajuChatFullRefund,
    initialState,
  );

  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="orderId" value={orderId} />
      <p className="text-sm text-muted">
        포트원에서 전액 취소가 끝난 결제를 확인하고 환불 상태를 반영합니다.
      </p>
      <Button
        type="submit"
        variant="secondary"
        disabled={pending || state.success}
        className="disabled:cursor-default disabled:opacity-60"
      >
        {pending ? "환불 확인 중" : "전액 환불 반영"}
      </Button>
      {state.message && (
        <p
          role={state.success ? "status" : "alert"}
          className={
            state.success ? "text-sm text-brand" : "text-sm text-error"
          }
        >
          {state.message}
        </p>
      )}
    </form>
  );
}
