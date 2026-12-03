"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
  type FormEvent,
} from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { changeSajuOrder } from "@/lib/admin/saju-order-actions";
import type {
  SajuPaymentMethod,
  SajuPaymentStatus,
} from "@/lib/admin/saju-order-rules";

const labels = {
  confirm: "입금 확인",
  cancel: "취소",
  refund: "환불 완료 표시",
};
type Choice = keyof typeof labels;

export function SajuOrderControls({
  id,
  version,
  paymentStatus,
  paymentMethod,
  orderNo,
}: {
  id: string;
  version: string;
  paymentStatus: SajuPaymentStatus;
  paymentMethod: SajuPaymentMethod;
  orderNo: string;
}) {
  const [selection, setSelection] = useState<{
    choice: Choice;
    version: string;
  } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, startTransition] = useTransition();
  const submitting = useRef(false);
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const formId = useId();
  const canConfirm =
    paymentStatus === "pending" && paymentMethod === "bank_transfer";
  const canCancel = paymentStatus === "pending";
  const canRefund = paymentStatus === "paid";

  useEffect(() => {
    if (!notice) return;
    noticeRef.current?.focus();
    noticeRef.current?.scrollIntoView({ block: "nearest" });
  }, [notice]);

  useEffect(() => {
    if (!error) return;
    errorRef.current?.focus();
    errorRef.current?.scrollIntoView({ block: "nearest" });
  }, [error]);

  function open(choice: Choice) {
    if (pending || submitting.current) return;
    setSelection({ choice, version });
    setError("");
    setNotice("");
  }

  function close() {
    if (!pending && !submitting.current) setSelection(null);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selection || pending || submitting.current) return;
    const form = new FormData(event.currentTarget);
    submitting.current = true;
    setError("");
    startTransition(async () => {
      try {
        const result = await changeSajuOrder(
          { success: false, message: "" },
          form,
        );
        if (result.success) {
          setSelection(null);
          setNotice(result.message);
        } else setError(result.message);
      } catch {
        setError(
          "처리 결과를 확인하지 못했습니다. 주문 상태를 다시 확인해 주세요.",
        );
      } finally {
        submitting.current = false;
      }
    });
  }

  return (
    <section className="space-y-3 rounded-card border border-border bg-surface p-4">
      <h2 className="text-title font-bold">결제 상태 변경</h2>
      {notice && (
        <p
          ref={noticeRef}
          tabIndex={-1}
          role="status"
          className="font-semibold text-brand"
        >
          {notice}
        </p>
      )}
      {canConfirm || canCancel || canRefund ? (
        <div className="flex flex-wrap gap-2">
          {canConfirm && (
            <Button disabled={pending} onClick={() => open("confirm")}>
              {labels.confirm}
            </Button>
          )}
          {canCancel && (
            <Button
              variant="secondary"
              disabled={pending}
              onClick={() => open("cancel")}
            >
              {labels.cancel}
            </Button>
          )}
          {canRefund && (
            <Button
              variant="secondary"
              disabled={pending}
              onClick={() => open("refund")}
            >
              {labels.refund}
            </Button>
          )}
        </div>
      ) : (
        <p className="text-muted">이 주문은 결제 상태를 바꿀 수 없습니다.</p>
      )}
      {canRefund && (
        <p className="text-sm text-muted">
          환불 완료 표시는 상태만 바꿉니다. 실제 환불은 이 화면에서 하지
          않습니다.
        </p>
      )}
      {selection && (
        <Modal
          title={labels[selection.choice]}
          busy={pending}
          onClose={close}
          footer={
            <>
              <Button type="submit" form={formId} disabled={pending}>
                {pending ? "처리 중…" : "확인 후 처리"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={pending}
                onClick={close}
              >
                돌아가기
              </Button>
            </>
          }
        >
          <form id={formId} noValidate onSubmit={submit} className="space-y-3">
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="version" value={selection.version} />
            <input type="hidden" name="action" value={selection.choice} />
            <p className="break-words font-semibold">
              {orderNo} 주문을 ‘{labels[selection.choice]}’ 처리하시겠습니까?
            </p>
            {selection.choice === "confirm" && (
              <p className="text-sm text-muted">
                실제 입금 내역을 확인한 뒤 처리해 주세요. 확인하면 결제 완료가
                되고, 열람 기한은 확인 시각부터 1년입니다.
              </p>
            )}
            {selection.choice === "cancel" && (
              <p className="text-sm text-muted">
                결제 대기 중인 주문만 취소됩니다.
              </p>
            )}
            {selection.choice === "refund" && (
              <p className="text-sm text-muted">
                실제 환불은 이 화면에서 하지 않습니다. 환불을 따로 마친 뒤
                완료만 표시합니다.
              </p>
            )}
            {error && (
              <p
                ref={errorRef}
                tabIndex={-1}
                role="alert"
                className="text-error"
              >
                {error}
              </p>
            )}
          </form>
        </Modal>
      )}
    </section>
  );
}
