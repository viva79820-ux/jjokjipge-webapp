"use client";

import { useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import {
  cancelPointChargeOrder,
  confirmPointChargeDeposit,
} from "@/lib/admin/point-charge-actions";

type Props = {
  orderId: string;
  orderNo: string;
  depositorName: string;
  amount: number;
  bonusPoints: number;
  pending: boolean;
  hasMember: boolean;
};

export function PointChargeControls({
  orderId,
  orderNo,
  depositorName,
  amount,
  bonusPoints,
  pending,
  hasMember,
}: Props) {
  const [operation, setOperation] = useState<"confirm" | "cancel" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, startTransition] = useTransition();
  const submitting = useRef(false);
  const confirm = operation === "confirm";

  function review(next: "confirm" | "cancel") {
    setError("");
    setOperation(next);
  }

  function submit() {
    if (!pending || !operation || submitting.current || (confirm && !hasMember))
      return;
    submitting.current = true;
    setError("");
    const form = new FormData();
    form.set("orderId", orderId);
    startTransition(async () => {
      try {
        const action = confirm
          ? confirmPointChargeDeposit
          : cancelPointChargeOrder;
        const result = await action(form);
        if (result.success) {
          setNotice(result.message);
          setOperation(null);
        } else {
          setError(result.message);
        }
      } catch {
        setError(
          "처리 결과를 확인하지 못했습니다. 같은 작업으로 다시 시도해 주세요.",
        );
      } finally {
        submitting.current = false;
      }
    });
  }

  return (
    <>
      {pending && !notice && (
        <div className="flex flex-wrap gap-2">
          {hasMember && (
            <Button type="button" onClick={() => review("confirm")}>
              입금 확인
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            onClick={() => review("cancel")}
          >
            주문 취소
          </Button>
        </div>
      )}
      {notice && (
        <p role="status" className="text-label text-brand-deep">
          {notice}
        </p>
      )}
      {pending && operation && (
        <Modal
          title={confirm ? "입금 확인" : "충전 주문 취소"}
          busy={busy}
          onClose={() => {
            if (!submitting.current) setOperation(null);
          }}
          footer={
            <>
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => setOperation(null)}
              >
                닫기
              </Button>
              <Button type="button" disabled={busy} onClick={submit}>
                {busy ? "처리 중…" : confirm ? "포인트 지급" : "취소 확정"}
              </Button>
            </>
          }
        >
          <p className="text-body font-bold wrap-anywhere">{orderNo}</p>
          <p className="text-body wrap-anywhere">
            입금자명 {depositorName} · {amount.toLocaleString("ko-KR")}원
          </p>
          <p className="text-body text-muted">
            {confirm
              ? `실제 입금을 확인했나요? 충전 ${amount.toLocaleString("ko-KR")}포인트와 보너스 ${bonusPoints.toLocaleString("ko-KR")}포인트를 지급합니다.`
              : "입금하지 않은 주문만 취소해 주세요. 포인트는 지급되지 않으며 취소한 주문은 다시 확인할 수 없습니다."}
          </p>
          {error && (
            <p role="alert" className="text-label text-error">
              {error}
            </p>
          )}
        </Modal>
      )}
    </>
  );
}
