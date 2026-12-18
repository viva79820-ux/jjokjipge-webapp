"use client";

import { formatTime } from "@/lib/admin/reservation-rules";
import type { SajuChatPartialRefundDetails } from "@/lib/admin/saju-chat";
import {
  applySajuChatPartialRefund,
  prepareSajuChatPartialRefund,
  voidSajuChatPartialRefund,
} from "@/lib/admin/saju-chat-partial-refund-actions";
import {
  isSajuKcpPaymentMethod,
  type SajuPaymentMethod,
} from "@/lib/admin/saju-order-rules";
import { formatWon } from "@/lib/products/rules";

import { receiptFacts, RefundReceiptFields, ReviewForm } from "./review-form";

export function SajuChatPartialRefundForm({
  orderId,
  details,
  facts,
  paymentMethod = "portone_test",
}: {
  orderId: string;
  details: SajuChatPartialRefundDetails;
  facts: [string, string][];
  paymentMethod?: SajuPaymentMethod;
}) {
  const { refund, answered, inProgress, toRevoke } = details;
  const isKcp = isSajuKcpPaymentMethod(paymentMethod);
  const amount = refund?.expected_amount ?? null;
  const amountLabel = amount === null ? "미확정" : formatWon(amount);

  return (
    <section className="min-w-0 space-y-3 rounded-card border border-border bg-surface p-3 @3xl/app:p-4">
      <h3 className="text-subtitle font-bold">부분 환불</h3>
      <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-3 gap-y-2 text-body wrap-anywhere">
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
            <dt className="text-muted">
              {isKcp ? "KCP 부분 취소 번호" : "포트원 취소 ID"}
            </dt>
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
            <ReviewForm
              label={refund ? "금액 다시 확인" : "부분 환불 준비"}
              action={prepareSajuChatPartialRefund}
              review={(data) => ({
                facts: [...facts, ...(refund ? [] : receiptFacts(data))],
                confirm: refund ? "금액 확인" : "이 내용으로 준비",
              })}
            >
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
                <RefundReceiptFields />
              )}
            </ReviewForm>
          )}
          {refund && (
            <>
              {amount !== null && (
                <ReviewForm
                  label={isKcp ? "KCP 부분 환불" : "부분 환불 반영"}
                  action={applySajuChatPartialRefund}
                  review={() => ({
                    facts: [...facts, ["확정 금액", amountLabel]],
                    confirm: isKcp ? "이 금액으로 부분 취소" : "대조하고 반영",
                  })}
                >
                  <input type="hidden" name="refundId" value={refund.id} />
                  <p className="text-body text-muted">
                    {isKcp
                      ? `KCP에서 ${amountLabel}을 부분 취소하고 취소 번호를 기록합니다.`
                      : `포트원 콘솔에서 이 결제를 ${amountLabel} 부분 취소한 뒤 아래 버튼을 누르세요.`}
                  </p>
                </ReviewForm>
              )}
              <ReviewForm
                label="준비 취소"
                secondary
                action={voidSajuChatPartialRefund}
                review={() => ({
                  facts: [...facts, ["확정 금액", amountLabel]],
                  confirm: "준비 취소하기",
                })}
              >
                <input type="hidden" name="refundId" value={refund.id} />
                {amount !== null && (
                  <p className="text-caption text-muted">
                    {isKcp
                      ? "KCP 부분 취소를 요청하기 전에만 준비를 취소할 수 있습니다."
                      : "포트원에서 아직 취소하지 않았을 때 준비를 취소하세요."}
                  </p>
                )}
              </ReviewForm>
            </>
          )}
        </>
      )}
    </section>
  );
}
