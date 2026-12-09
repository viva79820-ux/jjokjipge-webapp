"use client";

import { useRef } from "react";
import { formatTime } from "@/lib/admin/reservation-rules";
import {
  applySajuChatBankRefund,
  prepareSajuChatBankRefund,
} from "@/lib/admin/saju-chat-bank-actions";
import { voidSajuChatPartialRefund } from "@/lib/admin/saju-chat-partial-refund-actions";
import type { SajuChatPartialRefundDetails } from "@/lib/admin/saju-chat";
import { formatWon } from "@/lib/products/rules";
import {
  receiptFacts,
  refundFieldClass,
  RefundReceiptFields,
  ReviewForm,
} from "./review-form";

export function BankRefundForm({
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
  const orderNo = orderId.slice(0, 8);
  const kindLabel = refund?.refund_kind === "full" ? "전액 환불" : "부분 환불";

  return (
    <section className="min-w-0 space-y-3 rounded-card border border-border bg-surface p-3">
      <h3 className="text-subtitle font-bold">무통장 환불</h3>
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
            <dd className="inline font-bold">
              {amount === null ? "미확정" : formatWon(amount)}
            </dd>
          </div>
          {refund.applied_at && (
            <>
              <div>
                <dt className="inline text-muted">송금 증빙 </dt>
                <dd className="inline">{refund.bank_refund_reference}</dd>
              </div>
              <div>
                <dt className="inline text-muted">기록 시각 (한국) </dt>
                <dd className="inline">{formatTime(refund.applied_at)}</dd>
              </div>
            </>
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
          action={async (state, data) => {
            requestId.current ??= crypto.randomUUID();
            data.set("refundId", requestId.current);
            const result = await prepareSajuChatBankRefund(state, data);
            if (result.voided) requestId.current = null;
            return result;
          }}
          review={(data) => ({
            facts: [
              ["주문 번호", orderNo],
              [
                "환불 종류",
                data.get("refundKind") === "full" ? "전액 환불" : "부분 환불",
              ],
              ["결제 금액", formatWon(paidAmount)],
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

      {refund && amount === null && (
        <>
          <p role="status" className="text-label text-muted">
            진행 중인 질문 처리가 끝나면 금액이 확정됩니다. 잠시 후 다시 확인해
            주세요.
          </p>
          <ReviewForm
            label="금액 다시 확인"
            action={prepareSajuChatBankRefund}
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
                ["확정 금액", "미확정"],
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
          label="송금 내역 확인"
          action={applySajuChatBankRefund}
          review={(data) => ({
            facts: [
              ["주문 번호", orderNo],
              ["확정 금액", formatWon(amount)],
              ["입력한 송금액", formatWon(Number(data.get("bankAmount")))],
              ["송금 증빙", String(data.get("bankReference")).trim()],
            ],
            confirm: "송금 기록하기",
          })}
        >
          <p className="text-label text-brand-deep">
            은행에서 이 금액을 손님 계좌로 송금한 뒤 기록하세요.
          </p>
          <input type="hidden" name="refundId" value={refund.id} />
          <input type="hidden" name="refundKind" value={refund.refund_kind} />
          <label className="block min-w-0 text-label">
            송금 증빙
            <input
              name="bankReference"
              placeholder="예: 은행 거래번호"
              required
              maxLength={120}
              autoComplete="off"
              className={refundFieldClass}
            />
          </label>
          <label className="block min-w-0 text-label">
            실제 송금액 (원)
            <input
              name="bankAmount"
              inputMode="numeric"
              pattern="[1-9][0-9]{0,9}"
              maxLength={10}
              required
              className={refundFieldClass}
            />
          </label>
        </ReviewForm>
      )}
      {refund?.applied_at && (
        <p role="status" className="text-label text-brand-deep">
          {kindLabel} 송금을 기록했습니다.
        </p>
      )}
    </section>
  );
}
