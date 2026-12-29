"use client";

import { useId, useRef, useState, useTransition, type FormEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import {
  reloadPointChargeRefund,
  submitPointChargeRefund,
} from "@/lib/admin/point-charge-refund-actions";
import type {
  RefundCommand,
  RefundQuote,
  RefundState,
} from "@/lib/admin/point-charge-refunds";
import { formatTime } from "@/lib/admin/reservation-rules";
import { formatWon } from "@/lib/products/rules";

const fieldClass =
  "mt-1 block min-h-11 w-full min-w-0 rounded-input border border-border bg-surface px-3 py-2 text-body focus-visible:outline-2 focus-visible:outline-brand";
const disabledClass = "disabled:cursor-not-allowed disabled:opacity-60";
const formatNumber = (value: number) => value.toLocaleString("ko-KR");
const refundStatuses = {
  pending: "송금 기록 대기",
  completed: "환불 완료",
  cancelled: "환불 취소",
};

function Facts({ fields }: { fields: [string, string][] }) {
  return (
    <dl className="space-y-2 text-label">
      {fields.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-muted">{label}</dt>
          <dd className="wrap-anywhere whitespace-pre-wrap">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Quote({ quote }: { quote: RefundQuote }) {
  const { paid_points, bonus_deducted, bonus_revoked, refund_amount } = quote;
  return (
    <div className="space-y-3 rounded-input bg-brand-soft p-3 text-brand-deep">
      <Facts
        fields={[
          ["돌려줄 충전 포인트", `${formatNumber(paid_points)}포인트`],
          ["이미 써서 빼는 보너스", `${formatNumber(bonus_deducted)}포인트`],
          ["회수할 보너스", `${formatNumber(bonus_revoked)}포인트`],
        ]}
      />
      <p className="wrap-anywhere text-body font-bold">
        {refund_amount > 0 ? "환불 금액" : "계산 결과"}{" "}
        {formatNumber(paid_points)} − {formatNumber(bonus_deducted)} ={" "}
        {formatWon(refund_amount)}
      </p>
      {refund_amount <= 0 && (
        <p className="text-label">
          {paid_points === 0
            ? "이 주문에 남은 충전 포인트가 없어 돌려줄 금액이 없습니다."
            : "이미 사용한 보너스를 빼면 돌려줄 금액이 없습니다."}
        </p>
      )}
    </div>
  );
}

export function PointChargeRefund({
  orderId,
  orderNo,
  initialState,
}: {
  orderId: string;
  orderNo: string;
  initialState: RefundState;
}) {
  const titleId = useId();
  const [view, setView] = useState(initialState);
  const [reason, setReason] = useState("");
  const [review, setReview] = useState<Extract<
    RefundCommand,
    { kind: "prepare" }
  > | null>(null);
  const [unanswered, setUnanswered] = useState<RefundCommand | null>(null);
  const [newPreparation, setNewPreparation] = useState<string>();
  const [cancelConfirmedFor, setCancelConfirmedFor] = useState<string>();
  const [feedback, setFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [busy, startTransition] = useTransition();
  const inFlight = useRef(false);

  function run(work: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    startTransition(async () => {
      setFeedback(null);
      setNewPreparation(undefined);
      try {
        await work();
      } finally {
        inFlight.current = false;
      }
    });
  }

  function submit(command: RefundCommand) {
    run(async () => {
      try {
        const result = await submitPointChargeRefund(orderId, command);
        if (result.kind === "retry") {
          setUnanswered(command);
        } else {
          setUnanswered(null);
          if (result.state) setView(result.state);
          setFeedback({ ok: result.ok, message: result.message });
          setNewPreparation(result.newPreparation);
          if (result.ok && command.kind === "prepare") setReason("");
        }
      } catch {
        setUnanswered(command);
      }
      setReview(null);
    });
  }

  function reload() {
    run(async () => {
      try {
        setView(await reloadPointChargeRefund(orderId));
      } catch {
        setView({
          kind: "unavailable",
          message: "환불 상태를 다시 읽지 못했습니다.",
        });
      }
    });
  }

  if (view.kind === "closed") return null;
  const pending = view.kind === "ready" ? view.pending : null;
  const quote = view.kind === "ready" ? view.quote : null;
  const records = view.records;

  function recordTransfer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pending) return;
    const form = new FormData(event.currentTarget);
    submit({
      kind: "complete",
      refundId: pending.id,
      reference: String(form.get("reference") ?? ""),
      amount: Number(form.get("amount")),
    });
  }

  function cancelRefund(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending && cancelConfirmedFor === pending.id) {
      setCancelConfirmedFor(undefined);
      submit({ kind: "cancel", refundId: pending.id, confirmed: true });
    }
  }

  return (
    <section
      aria-labelledby={titleId}
      className="min-w-0 space-y-4 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
    >
      <h2 id={titleId} className="text-subtitle font-bold">
        무통장 환불
      </h2>
      {feedback && (
        <p
          role={feedback.ok ? "status" : "alert"}
          className={`text-label ${feedback.ok ? "text-brand-deep" : "text-error"}`}
        >
          {feedback.message}
        </p>
      )}
      {unanswered ? (
        <div className="space-y-3">
          <p role="alert" className="text-label text-error">
            처리 결과를 확인하지 못했습니다. 같은 요청으로 결과를 확인할 때까지
            송금하지 마세요.
          </p>
          <Button
            type="button"
            className={disabledClass}
            disabled={busy}
            onClick={() => submit(unanswered)}
          >
            {busy ? "확인 중" : "같은 요청 다시 확인"}
          </Button>
        </div>
      ) : view.kind === "unavailable" ? (
        <p role="alert" className="text-label text-error">
          {view.message}
        </p>
      ) : pending ? (
        <div key={pending.id} className="space-y-4">
          <div className="space-y-2 rounded-input bg-brand-soft p-3 text-brand-deep">
            <p className="wrap-anywhere text-body font-bold">
              확정 금액 {formatWon(pending.refund_amount)}
            </p>
            <p className="text-label">
              {newPreparation === pending.id
                ? "이제 이 금액을 손님 계좌로 보내 주세요."
                : "포인트가 묶여 있습니다."}
            </p>
            <p className="text-label">
              먼저 은행 거래 내역을 확인하세요. 이미 송금했다면 다시 보내지 말고
              기록만 남겨 주세요.
            </p>
          </div>
          <form method="post" onSubmit={recordTransfer} className="space-y-3">
            <label className="block text-label">
              송금 증빙
              <input
                name="reference"
                placeholder="은행 거래번호"
                maxLength={120}
                autoComplete="off"
                required
                className={fieldClass}
              />
            </label>
            <p className="text-caption text-muted">
              은행 거래번호만 입력해 주세요(120자 이내). 손님 계좌번호는 받지도
              저장하지도 않습니다.
            </p>
            <label className="block text-label">
              실제 송금액 (원)
              <input
                name="amount"
                inputMode="numeric"
                pattern="[1-9][0-9]{0,9}"
                maxLength={10}
                autoComplete="off"
                required
                className={fieldClass}
              />
            </label>
            <Button type="submit" className={disabledClass} disabled={busy}>
              송금 기록하기
            </Button>
          </form>
          <form
            method="post"
            onSubmit={cancelRefund}
            className="space-y-2 border-t border-border pt-3"
          >
            <p className="text-label font-bold">
              이미 송금했다면 취소하지 마세요.
            </p>
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-label">
              <input
                type="checkbox"
                checked={cancelConfirmedFor === pending.id}
                onChange={(event) =>
                  setCancelConfirmedFor(
                    event.target.checked ? pending.id : undefined,
                  )
                }
                disabled={busy}
                className="size-4 shrink-0 accent-brand"
              />
              아직 송금하지 않았습니다.
            </label>
            <Button
              type="submit"
              variant="secondary"
              className={disabledClass}
              disabled={busy || cancelConfirmedFor !== pending.id}
            >
              환불 취소
            </Button>
          </form>
        </div>
      ) : quote ? (
        <form
          method="post"
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (quote.refund_amount > 0 && reason.trim()) {
              setReview({
                kind: "prepare",
                refundId: crypto.randomUUID(),
                amount: quote.refund_amount,
                reason: reason.trim(),
              });
            }
          }}
        >
          <h3 className="text-label font-bold">환불 견적</h3>
          <Quote quote={quote} />
          {quote.refund_amount > 0 && (
            <label className="block text-label">
              환불 사유
              <textarea
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                maxLength={500}
                rows={3}
                required
                disabled={busy}
                className={fieldClass}
              />
            </label>
          )}
          <Button
            type="submit"
            className={disabledClass}
            disabled={busy || quote.refund_amount <= 0 || !reason.trim()}
          >
            환불 시작
          </Button>
        </form>
      ) : null}
      {!unanswered && (
        <Button
          type="button"
          variant="secondary"
          className={disabledClass}
          disabled={busy}
          onClick={reload}
        >
          {busy ? "확인 중" : "환불 상태 다시 확인"}
        </Button>
      )}
      {!unanswered && records && (
        <div className="min-w-0 space-y-3 border-t border-border pt-3">
          <h3 className="text-label font-bold">환불 기록</h3>
          {records.length === 0 ? (
            <p className="text-label text-muted">아직 환불 기록이 없습니다.</p>
          ) : (
            <ul className="space-y-3">
              {records.map((record) => {
                const fields: [string, string][] = [
                  ["환불 시작 시각", formatTime(record.created_at)],
                  ["사유", record.reason],
                ];
                if (record.completed_at && record.bank_reference) {
                  fields.push(
                    ["송금 기록 시각", formatTime(record.completed_at)],
                    ["은행 거래번호", record.bank_reference],
                  );
                }
                if (record.cancelled_at) {
                  fields.push(["취소 시각", formatTime(record.cancelled_at)]);
                }
                return (
                  <li
                    key={record.id}
                    className="min-w-0 space-y-2 rounded-input border border-border p-3"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge>{refundStatuses[record.status]}</Badge>
                      <span className="wrap-anywhere text-label font-bold">
                        {formatWon(record.refund_amount)}
                      </span>
                    </div>
                    <Facts fields={fields} />
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
      {review && (
        <Modal
          title="환불 시작 확인"
          busy={busy}
          onClose={() => setReview(null)}
          footer={
            <>
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => setReview(null)}
              >
                돌아가기
              </Button>
              <Button
                type="button"
                className={disabledClass}
                disabled={busy}
                onClick={() => submit(review)}
              >
                {busy ? "처리 중" : "이 금액으로 시작"}
              </Button>
            </>
          }
        >
          <Facts
            fields={[
              ["주문번호", orderNo],
              ["환불 금액", formatWon(review.amount)],
              ["환불 사유", review.reason],
            ]}
          />
          <p className="text-label font-bold text-brand-deep">
            시작하면 손님이 이 포인트를 바로 쓸 수 없게 됩니다. 아직 송금하지
            마세요.
          </p>
        </Modal>
      )}
    </section>
  );
}
