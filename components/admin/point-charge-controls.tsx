"use client";

import {
  createContext,
  useContext,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from "react";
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
  updatedAt: string;
  hasMember: boolean;
  confirmClosed: boolean;
};

const Feedback = createContext<((message: string) => void) | null>(null);

export function PointChargeFeedback({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState("");
  return (
    <Feedback.Provider value={setNotice}>
      <div className="space-y-4">
        <p
          role="status"
          className={
            notice
              ? "rounded-card border border-border bg-brand-soft p-3 text-label wrap-anywhere text-brand-deep"
              : "sr-only"
          }
        >
          {notice}
        </p>
        {children}
      </div>
    </Feedback.Provider>
  );
}

export function PointChargeControls({
  orderId,
  orderNo,
  depositorName,
  amount,
  bonusPoints,
  updatedAt,
  hasMember,
  confirmClosed,
}: Props) {
  const [operation, setOperation] = useState<"confirm" | "cancel" | null>(null);
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState("");
  const notify = useContext(Feedback);
  const [busy, startTransition] = useTransition();
  const submitting = useRef(false);
  const confirm = operation === "confirm";

  function review(next: "confirm" | "cancel") {
    if (next === "confirm" && confirmClosed) return;
    setChecked(false);
    setError("");
    notify?.("");
    setOperation(next);
  }

  function submit() {
    if (
      !operation ||
      submitting.current ||
      (confirm && (!checked || !hasMember))
    )
      return;
    submitting.current = true;
    setError("");
    const form = new FormData();
    form.set("orderId", orderId);
    form.set("updatedAt", updatedAt);
    if (confirm) form.set("depositChecked", "on");
    startTransition(async () => {
      try {
        const action = confirm
          ? confirmPointChargeDeposit
          : cancelPointChargeOrder;
        const result = await action(form);
        if (result.success) {
          notify?.(`${orderNo} · ${result.message}`);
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
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={!hasMember || confirmClosed}
          className="disabled:cursor-not-allowed disabled:opacity-50"
          onClick={() => review("confirm")}
        >
          입금 확인
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => review("cancel")}
        >
          주문 취소
        </Button>
      </div>
      {operation && (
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
              <Button
                type="button"
                disabled={busy || (confirm && !checked)}
                className="disabled:cursor-not-allowed disabled:opacity-50"
                onClick={submit}
              >
                {busy ? "처리 중…" : confirm ? "포인트 지급" : "취소 확정"}
              </Button>
            </>
          }
        >
          <dl className="grid gap-2 text-body wrap-anywhere">
            <div>
              <dt className="text-caption text-muted">주문번호</dt>
              <dd className="font-bold">{orderNo}</dd>
            </div>
            <div>
              <dt className="text-caption text-muted">입금자명</dt>
              <dd>{depositorName}</dd>
            </div>
            <div>
              <dt className="text-caption text-muted">입금 금액</dt>
              <dd>{amount.toLocaleString("ko-KR")}원</dd>
            </div>
            {confirm && (
              <div>
                <dt className="text-caption text-muted">지급 포인트</dt>
                <dd className="font-bold">
                  {(amount + bonusPoints).toLocaleString("ko-KR")}포인트
                </dd>
                <dd className="text-caption text-muted">
                  충전 {amount.toLocaleString("ko-KR")}포인트 + 보너스{" "}
                  {bonusPoints.toLocaleString("ko-KR")}포인트
                </dd>
              </div>
            )}
          </dl>
          {confirm ? (
            <>
              <p className="text-body text-muted">
                확인하면 포인트를 바로 주며 이 화면에서 되돌릴 수 없습니다.
              </p>
              <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-input border border-border p-3 text-label">
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={busy}
                  onChange={(event) => setChecked(event.target.checked)}
                  className="size-4 shrink-0 accent-brand"
                />
                통장에서 입금자명과 금액을 확인했습니다.
              </label>
            </>
          ) : (
            <p className="text-body text-muted">
              이미 입금한 손님에게는 돈을 따로 돌려줘야 합니다.
            </p>
          )}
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
