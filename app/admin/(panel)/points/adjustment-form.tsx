"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { adjustMemberPoints } from "@/lib/admin/point-actions";
import type { PointMember } from "@/lib/admin/points";

type Confirmation = {
  operation: "grant" | "revoke";
  amount: number;
  reason: string;
  requestKey: string;
  resultUnknown?: true;
};

const fieldClass =
  "block w-full rounded-input border border-border px-3 text-body";
const unknownResultMessage =
  "처리 결과를 확인하지 못했습니다. 같은 요청으로 다시 시도해 주세요.";

export function PointAdjustmentForm({ member }: { member: PointMember }) {
  const router = useRouter();
  const reasonHintId = useId();
  const reviewButtonId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const submitting = useRef(false);
  const [busy, startTransition] = useTransition();
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [inputError, setInputError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [notice, setNotice] = useState("");

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (confirmation || submitting.current || busy) return;
    setNotice("");
    const form = new FormData(event.currentTarget);
    const operation = form.get("operation");
    const amountInput = String(form.get("amount") ?? "");
    const amount = Number(amountInput);
    const reason = String(form.get("reason") ?? "").trim();

    if (operation !== "grant" && operation !== "revoke") return;
    if (!/^[1-9]\d{0,6}$/.test(amountInput) || amount > 1_000_000) {
      setInputError("1~1,000,000 사이의 정수로 포인트를 입력해 주세요.");
      return;
    }
    if (!reason) {
      setInputError("사유를 입력해 주세요.");
      return;
    }

    setInputError("");
    setSubmitError("");
    setConfirmation({
      operation,
      amount,
      reason,
      requestKey: crypto.randomUUID(),
    });
  }

  function closeConfirmation() {
    if (!confirmation || submitting.current) return;
    setConfirmation(null);
    if (!confirmation.resultUnknown) return;

    formRef.current?.reset();
    setNotice("처리됐는지 최근 내역을 먼저 확인해 주세요.");
    startTransition(() => {
      const { pathname, searchParams } = new URL(window.location.href);
      if (searchParams.has("page")) {
        searchParams.delete("page");
        router.replace(`${pathname}?${searchParams}`, { scroll: false });
      }
      router.refresh();
    });
  }

  function confirm() {
    if (!confirmation || submitting.current) return;
    submitting.current = true;
    setSubmitError("");
    const form = new FormData();
    form.set("userId", member.id);
    form.set("operation", confirmation.operation);
    form.set("amount", String(confirmation.amount));
    form.set("reason", confirmation.reason);
    form.set("requestKey", confirmation.requestKey);

    startTransition(async () => {
      try {
        const result = await adjustMemberPoints(form);
        if (!result.success) {
          if (result.message === unknownResultMessage) {
            setConfirmation({ ...confirmation, resultUnknown: true });
          }
          setSubmitError(result.message);
          return;
        }
        formRef.current?.reset();
        setConfirmation(null);
        setNotice(result.message);
      } catch {
        setConfirmation({ ...confirmation, resultUnknown: true });
        setSubmitError(unknownResultMessage);
      } finally {
        submitting.current = false;
      }
    });
  }

  const operationLabel = confirmation?.operation === "revoke" ? "회수" : "지급";

  return (
    <section className="min-w-0 space-y-3 rounded-card border border-border bg-surface p-4">
      <h2 className="text-subtitle font-bold">무료 포인트 지급·회수</h2>
      <form ref={formRef} method="post" onSubmit={review} className="space-y-3">
        <label className="block space-y-1 text-label">
          처리 종류
          <select
            name="operation"
            className={`${fieldClass} min-h-11 cursor-pointer`}
          >
            <option value="grant">무료 포인트 지급</option>
            <option value="revoke">무료 포인트 회수</option>
          </select>
        </label>
        <label className="block space-y-1 text-label">
          금액 (포인트)
          <input
            name="amount"
            inputMode="numeric"
            required
            className={`${fieldClass} min-h-11`}
          />
        </label>
        <div className="space-y-1">
          <label className="block space-y-1 text-label">
            사유
            <textarea
              name="reason"
              rows={3}
              required
              aria-describedby={reasonHintId}
              className={`${fieldClass} py-2`}
            />
          </label>
          <p id={reasonHintId} className="text-caption text-muted">
            회원에게도 보이는 문구입니다.
          </p>
        </div>
        {inputError && (
          <p role="alert" className="text-label text-error">
            {inputError}
          </p>
        )}
        <Button type="submit" id={reviewButtonId} disabled={busy}>
          내용 확인
        </Button>
      </form>
      {notice && (
        <p role="status" className="text-label text-brand-deep">
          {notice}
        </p>
      )}
      {confirmation && (
        <Modal
          title={`무료 포인트 ${operationLabel} 확인`}
          busy={busy}
          restoreFocusId={reviewButtonId}
          onClose={closeConfirmation}
          footer={
            <>
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={closeConfirmation}
              >
                {confirmation.resultUnknown ? "닫기" : "수정하기"}
              </Button>
              <Button type="button" disabled={busy} onClick={confirm}>
                {busy ? "처리 중…" : `${operationLabel} 확정`}
              </Button>
            </>
          }
        >
          <dl className="grid gap-3 text-body wrap-anywhere">
            <div>
              <dt className="text-caption text-muted">회원</dt>
              <dd>
                {member.name && <span className="block">{member.name}</span>}
                {member.email}
              </dd>
            </div>
            <div>
              <dt className="text-caption text-muted">금액</dt>
              <dd>{confirmation.amount.toLocaleString("ko-KR")} 포인트</dd>
            </div>
            <div>
              <dt className="text-caption text-muted">사유</dt>
              <dd className="whitespace-pre-wrap">{confirmation.reason}</dd>
            </div>
          </dl>
          {confirmation.operation === "grant" && (
            <p className="text-caption text-muted">
              무료 포인트는 지급일부터 1년간 사용할 수 있습니다.
            </p>
          )}
          {submitError && (
            <p role="alert" className="text-label text-error">
              {submitError}
            </p>
          )}
        </Modal>
      )}
    </section>
  );
}
