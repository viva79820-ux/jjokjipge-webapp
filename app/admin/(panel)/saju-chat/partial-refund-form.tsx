"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { formatTime } from "@/lib/admin/reservation-rules";
import type { SajuChatPartialRefundDetails } from "@/lib/admin/saju-chat";
import {
  applySajuChatPartialRefund,
  prepareSajuChatPartialRefund,
  voidSajuChatPartialRefund,
  type SajuChatPartialRefundState,
} from "@/lib/admin/saju-chat-partial-refund-actions";
import { formatWon } from "@/lib/products/rules";

const initialState = { success: false, message: "" };
const fieldClass =
  "block min-h-11 w-full min-w-0 rounded-input border border-border bg-surface px-3";

export function SajuChatPartialRefundForm({
  orderId,
  details,
}: {
  orderId: string;
  details: SajuChatPartialRefundDetails;
}) {
  const { refund, answered, inProgress, toRevoke } = details;
  const [prepare, prepareAction, preparing] = useActionState(
    prepareSajuChatPartialRefund,
    initialState,
  );
  const [apply, applyAction, applying] = useActionState(
    applySajuChatPartialRefund,
    initialState,
  );
  const [voidState, voidAction, voiding] = useActionState(
    voidSajuChatPartialRefund,
    initialState,
  );
  const busy = preparing || applying || voiding;
  const amount = refund?.expected_amount ?? null;
  const amountLabel = amount === null ? "미확정" : formatWon(amount);

  return (
    <section className="min-w-0 space-y-3 rounded-card border border-border bg-surface p-3 @3xl/app:p-4">
      <h3 className="text-subtitle font-bold">부분 환불</h3>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-body">
        <dt className="text-muted">답변 완료</dt>
        <dd>{answered}개</dd>
        <dt className="text-muted">진행 중</dt>
        <dd>{inProgress}개</dd>
        <dt className="text-muted">
          {refund?.applied_at ? "회수한 질문" : "회수 예정 질문"}
        </dt>
        <dd>{toRevoke}개</dd>
        <dt className="text-muted">확정 금액</dt>
        <dd className="font-bold">{amountLabel}</dd>
        {refund && (
          <>
            <dt className="text-muted">접수 시각</dt>
            <dd>{formatTime(refund.received_at)}</dd>
            <dt className="text-muted">청약철회 판단 근거</dt>
            <dd className="wrap-anywhere whitespace-pre-wrap">
              {refund.eligibility_basis}
            </dd>
          </>
        )}
        {refund?.applied_at && (
          <>
            <dt className="text-muted">포트원 취소 ID</dt>
            <dd className="wrap-anywhere">{refund.portone_cancellation_id}</dd>
            <dt className="text-muted">반영 시각</dt>
            <dd>{formatTime(refund.applied_at)}</dd>
          </>
        )}
      </dl>
      {refund?.applied_at ? (
        <p role="status" className="text-body text-brand-deep">
          부분 환불을 반영했습니다.
        </p>
      ) : (
        <>
          {amount === null && (
            <form action={prepareAction} className="space-y-3">
              <input type="hidden" name="orderId" value={orderId} />
              {refund ? (
                <>
                  <input type="hidden" name="refundId" value={refund.id} />
                  <p role="status" className="text-body text-muted">
                    진행 중인 질문 처리가 끝난 뒤 다시 눌러 환불 금액을
                    확정하세요.
                  </p>
                </>
              ) : (
                <PrepareFields />
              )}
              <Button type="submit" disabled={busy}>
                {preparing ? "부분 환불 준비 중" : "부분 환불 준비"}
              </Button>
              <ActionMessage state={prepare} />
            </form>
          )}
          {refund && (
            <>
              {amount !== null && (
                <form action={applyAction} className="space-y-2">
                  <input type="hidden" name="refundId" value={refund.id} />
                  <p className="text-body text-muted">
                    포트원 콘솔에서 이 결제를 {amountLabel} 부분 취소한 뒤 아래
                    버튼을 누르세요.
                  </p>
                  <Button type="submit" disabled={busy}>
                    {applying
                      ? "포트원 결과 확인 중"
                      : "포트원 결과 확인 후 반영"}
                  </Button>
                  <ActionMessage state={apply} />
                </form>
              )}
              <form action={voidAction} className="space-y-2">
                <input type="hidden" name="refundId" value={refund.id} />
                {amount !== null && (
                  <p className="text-caption text-muted">
                    포트원에서 아직 취소하지 않았을 때 준비를 취소하세요.
                  </p>
                )}
                <Button type="submit" variant="secondary" disabled={busy}>
                  {voiding ? "준비 취소 중" : "준비 취소"}
                </Button>
              </form>
            </>
          )}
          {voidState.success !== Boolean(refund) && (
            <ActionMessage state={voidState} />
          )}
        </>
      )}
    </section>
  );
}

function PrepareFields() {
  const [receivedAt, setReceivedAt] = useState("");
  const [basis, setBasis] = useState("");
  return (
    <>
      <label className="block space-y-1 text-label">
        접수 시각 (한국 시간)
        <input
          type="datetime-local"
          name="receivedAt"
          required
          value={receivedAt}
          onChange={(event) => setReceivedAt(event.target.value)}
          className={fieldClass}
        />
      </label>
      <label className="block space-y-1 text-label">
        청약철회 판단 근거
        <textarea
          name="eligibilityBasis"
          required
          rows={3}
          value={basis}
          onChange={(event) => setBasis(event.target.value)}
          className={`${fieldClass} py-2`}
        />
      </label>
    </>
  );
}

function ActionMessage({ state }: { state: SajuChatPartialRefundState }) {
  if (!state.message) return null;
  return (
    <p
      role={state.success ? "status" : "alert"}
      className={
        state.success ? "text-body text-brand-deep" : "text-body text-error"
      }
    >
      {state.message}
    </p>
  );
}
