"use client";

import { useRef } from "react";
import { formatTime } from "@/lib/admin/reservation-rules";
import { voidSajuChatPartialRefund } from "@/lib/admin/saju-chat-partial-refund-actions";
import {
  applySajuChatPointRefund,
  prepareSajuChatPointRefund,
  type PointRefundState,
} from "@/lib/admin/saju-chat-point-refund-actions";
import type { SajuChatPartialRefundDetails } from "@/lib/admin/saju-chat";
import {
  receiptFacts,
  refundFieldClass,
  RefundReceiptFields,
  ReviewForm,
} from "./review-form";

const unconfirmed: PointRefundState = {
  success: false,
  message: "처리 응답을 받지 못했습니다. 같은 요청으로 다시 시도해 주세요.",
};

function formatPoints(amount: number) {
  return `${amount.toLocaleString("ko-KR")}포인트`;
}

export function PointRefundForm({
  orderId,
  paidAmount,
  details,
}: {
  orderId: string;
  paidAmount: number;
  details: SajuChatPartialRefundDetails;
}) {
  const { refund, answered, inProgress } = details;
  const requestId = useRef<string | null>(null);
  const amount = refund?.expected_amount ?? null;
  const amountLabel = amount === null ? "미확정" : formatPoints(amount);
  const orderNo = orderId.slice(0, 8);
  const kindLabel = refund?.refund_kind === "full" ? "전액 환불" : "부분 환불";

  async function prepare(state: PointRefundState, data: FormData) {
    if (!data.has("refundId")) {
      requestId.current ??= crypto.randomUUID();
      data.set("refundId", requestId.current);
    }
    try {
      const result = await prepareSajuChatPointRefund(state, data);
      if (result.voided) requestId.current = null;
      return result;
    } catch {
      return unconfirmed;
    }
  }

  return (
    <section className="min-w-0 space-y-3 rounded-card border border-border bg-surface p-3">
      <h3 className="text-subtitle font-bold">포인트 환불</h3>
      {refund ? (
        <dl className="grid gap-1 text-label wrap-anywhere">
          <div>
            <dt className="inline text-muted">환불 종류 </dt>
            <dd className="inline">{kindLabel}</dd>
          </div>
          <div>
            <dt className="inline text-muted">접수 시각 (한국) </dt>
            <dd className="inline">{formatTime(refund.received_at)}</dd>
          </div>
          <div>
            <dt className="inline text-muted">환불 근거 </dt>
            <dd className="inline">{refund.eligibility_basis}</dd>
          </div>
          <div>
            <dt className="inline text-muted">확정 금액 </dt>
            <dd className="inline font-bold">{amountLabel}</dd>
          </div>
          {refund.applied_at && (
            <div>
              <dt className="inline text-muted">반영 시각 (한국) </dt>
              <dd className="inline">{formatTime(refund.applied_at)}</dd>
            </div>
          )}
        </dl>
      ) : (
        <p className="text-label text-muted">
          답변 완료 {answered}개 · 진행 중 {inProgress}개
        </p>
      )}

      {!refund && (
        <ReviewForm
          label="환불 접수"
          action={prepare}
          review={(data) => ({
            facts: [
              ["주문 번호", orderNo],
              [
                "환불 종류",
                data.get("refundKind") === "full" ? "전액 환불" : "부분 환불",
              ],
              ["결제 금액", formatPoints(paidAmount)],
              ...receiptFacts(data),
            ],
            confirm: "이 내용으로 접수",
          })}
        >
          <input type="hidden" name="orderId" value={orderId} />
          <label className="block min-w-0 text-label">
            환불 종류
            <select
              name="refundKind"
              defaultValue=""
              required
              className={`${refundFieldClass} cursor-pointer`}
            >
              <option value="" disabled>
                선택해 주세요
              </option>
              <option value="full">전액 환불</option>
              <option value="partial">부분 환불</option>
            </select>
          </label>
          <RefundReceiptFields />
        </ReviewForm>
      )}

      {refund && amount === null && !refund.applied_at && (
        <>
          <p role="status" className="text-label text-muted">
            진행 중인 질문 처리가 끝나면 금액이 확정됩니다. 잠시 후 다시 확인해
            주세요.
          </p>
          <ReviewForm
            label="금액 다시 확인"
            action={prepare}
            review={() => ({
              facts: [
                ["주문 번호", orderNo],
                ["환불 종류", kindLabel],
                ["접수 시각 (한국)", formatTime(refund.received_at)],
              ],
              confirm: "금액 확인",
            })}
          >
            <input type="hidden" name="orderId" value={orderId} />
            <input type="hidden" name="refundId" value={refund.id} />
            <input type="hidden" name="refundKind" value={refund.refund_kind} />
          </ReviewForm>
          <ReviewForm
            label="환불 준비 취소"
            secondary
            action={voidSajuChatPartialRefund}
            review={() => ({
              facts: [
                ["주문 번호", orderNo],
                ["환불 종류", kindLabel],
                ["확정 금액", amountLabel],
              ],
              confirm: "준비 취소하기",
            })}
          >
            <input type="hidden" name="refundId" value={refund.id} />
          </ReviewForm>
        </>
      )}

      {refund && amount !== null && !refund.applied_at && (
        <ReviewForm
          label="포인트 돌려주기"
          action={async (state, data) => {
            try {
              return await applySajuChatPointRefund(state, data);
            } catch {
              return unconfirmed;
            }
          }}
          review={() => ({
            facts: [
              ["주문 번호", orderNo],
              ["환불 종류", kindLabel],
              ["돌려줄 포인트", amountLabel],
            ],
            confirm: "확인하고 돌려주기",
          })}
        >
          <input type="hidden" name="refundId" value={refund.id} />
        </ReviewForm>
      )}
      {refund?.applied_at && (
        <p role="status" className="text-label text-brand-deep">
          {kindLabel}로 {amountLabel}를 돌려줬습니다.
        </p>
      )}
    </section>
  );
}
