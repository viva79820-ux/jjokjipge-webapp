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
import { formatTime } from "@/lib/admin/reservation-rules";
import {
  changeSajuOrder,
  retrySajuReport,
} from "@/lib/admin/saju-order-actions";
import {
  isSajuKcpPaymentMethod,
  sajuKcpApprovalStartedMessage,
  sajuPaymentStatusLabel,
  sajuPointRefundReplayedMessage,
  sajuPointRefundRetryMessage,
  sajuReportButton,
  type SajuPaymentMethod,
  type SajuPaymentStatus,
  type SajuReportStatus,
} from "@/lib/admin/saju-order-rules";
import { formatWon } from "@/lib/products/rules";

const labels = {
  confirm: "입금 확인",
  cancel: "취소",
  refund: "환불 완료 표시",
  refund_full: "카드 결제 전액 취소",
  refund_points: "환불하고 포인트 돌려주기",
};
type Choice = keyof typeof labels;

function DepositDetails({
  amount,
  depositorName,
  depositDueAt,
  status,
}: {
  amount: number;
  depositorName: string | null;
  depositDueAt: string | null;
  status: string;
}) {
  const overdue = status === "입금 기한 지남";
  return (
    <dl className="grid grid-cols-2 gap-x-3 gap-y-2 wrap-anywhere">
      <div className="min-w-0">
        <dt className="text-caption text-muted">금액</dt>
        <dd className="font-semibold">{formatWon(amount)}</dd>
      </div>
      <div className="min-w-0">
        <dt className="text-caption text-muted">입금자명</dt>
        <dd className="font-semibold">{depositorName ?? "기록 없음"}</dd>
      </div>
      <div className="col-span-2 min-w-0">
        <dt className="text-caption text-muted">입금 기한(한국 시간)</dt>
        <dd className="flex flex-wrap items-baseline gap-x-2 font-semibold">
          <span>{formatTime(depositDueAt)}</span>
          {depositDueAt && (
            <span
              className={`text-caption ${overdue ? "text-error" : "text-muted"}`}
            >
              {overdue ? "기한 지남" : "기한 이내"}
            </span>
          )}
        </dd>
      </div>
    </dl>
  );
}

export function SajuOrderControls({
  id,
  version,
  paymentStatus,
  paymentMethod,
  hasKcpTno,
  kcpApprovalStarted,
  reportStatus,
  orderNo,
  amount,
  depositorName,
  depositDueAt,
  paymentLabel,
}: {
  id: string;
  version: string;
  paymentStatus: SajuPaymentStatus;
  paymentMethod: SajuPaymentMethod;
  hasKcpTno: boolean;
  kcpApprovalStarted: boolean;
  reportStatus: SajuReportStatus;
  orderNo: string;
  amount: number;
  depositorName: string | null;
  depositDueAt: string | null;
  paymentLabel: string;
}) {
  const [selection, setSelection] = useState<{
    choice: Choice;
    version: string;
    openedAt: number;
  } | null>(null);
  const [reportChoice, setReportChoice] = useState<{
    label: string;
    again: boolean;
  } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reportNotice, setReportNotice] = useState("");
  const [pending, startTransition] = useTransition();
  const [reportPending, startReport] = useTransition();
  const submitting = useRef(false);
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const reportNoticeRef = useRef<HTMLParagraphElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const formId = useId();
  const reportFormId = useId();
  const legacyPortoneTest = paymentMethod === "portone_test";
  const isKcp = isSajuKcpPaymentMethod(paymentMethod);
  const approvalStarted =
    isKcp && paymentStatus === "pending" && kcpApprovalStarted;
  const canConfirm =
    paymentStatus === "pending" && paymentMethod === "bank_transfer";
  const canCancel = paymentStatus === "pending" && !approvalStarted;
  const canRefundPoints =
    paymentMethod === "points" && paymentStatus === "paid";
  const pointsRefunded =
    paymentMethod === "points" && paymentStatus === "refunded";
  const canMarkRefunded =
    paymentStatus === "paid" &&
    !isKcp &&
    !legacyPortoneTest &&
    !canRefundPoints;
  const canRefundCard = isKcp && paymentStatus === "paid" && hasKcpTno;
  const refundChoice = canRefundPoints
    ? "refund_points"
    : canRefundCard
      ? "refund_full"
      : canMarkRefunded
        ? "refund"
        : null;
  const reportButton = sajuReportButton(
    paymentStatus,
    reportStatus,
    paymentMethod,
  );
  const busy = pending || reportPending;

  useEffect(() => {
    if (!notice) return;
    noticeRef.current?.focus();
    noticeRef.current?.scrollIntoView({ block: "nearest" });
  }, [notice]);

  useEffect(() => {
    if (!reportNotice) return;
    reportNoticeRef.current?.focus();
    reportNoticeRef.current?.scrollIntoView({ block: "nearest" });
  }, [reportNotice]);

  useEffect(() => {
    if (!error) return;
    errorRef.current?.focus();
    errorRef.current?.scrollIntoView({ block: "nearest" });
  }, [error]);

  function open(choice: Choice) {
    if (busy || submitting.current) return;
    setReportChoice(null);
    setSelection({ choice, version, openedAt: Date.now() });
    setError("");
    setNotice("");
    setReportNotice("");
  }

  function close() {
    if (!pending && !submitting.current) setSelection(null);
  }

  function openReport() {
    if (!reportButton || busy || submitting.current) return;
    setSelection(null);
    setReportChoice(reportButton);
    setError("");
    setNotice("");
    setReportNotice("");
  }

  function closeReport() {
    if (!reportPending && !submitting.current) setReportChoice(null);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selection || busy || submitting.current) return;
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
          selection.choice === "refund_points"
            ? sajuPointRefundRetryMessage
            : "처리 결과를 확인하지 못했습니다. 주문 상태를 다시 확인해 주세요.",
        );
      } finally {
        submitting.current = false;
      }
    });
  }

  function submitReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reportChoice || busy || submitting.current) return;
    submitting.current = true;
    setError("");
    startReport(async () => {
      try {
        const result = await retrySajuReport(id);
        if (result.success) {
          setReportChoice(null);
          setReportNotice(result.message);
        } else setError(result.message);
      } catch {
        setError(
          "처리 결과를 확인하지 못했습니다. 결과지 상태를 다시 확인해 주세요.",
        );
      } finally {
        submitting.current = false;
      }
    });
  }

  return (
    <>
      <section className="space-y-2 rounded-card border border-border bg-surface p-3 @3xl/app:p-4">
        <h2 className="text-subtitle font-bold">
          {canConfirm ? "무통장 입금 대조" : "결제 상태 변경"}
        </h2>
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
        {legacyPortoneTest && (
          <p className="text-sm text-muted">
            포트원 테스트 결제 · 실제 청구 없음 · 환불할 금액 없음
          </p>
        )}
        {canConfirm && (
          <DepositDetails
            amount={amount}
            depositorName={depositorName}
            depositDueAt={depositDueAt}
            status={paymentLabel}
          />
        )}
        {canConfirm || canCancel || refundChoice ? (
          <div className="flex flex-wrap gap-2">
            {canConfirm && (
              <Button
                disabled={busy}
                className="desk:h-12 desk:min-h-12"
                onClick={() => open("confirm")}
              >
                {labels.confirm}
              </Button>
            )}
            {canCancel && (
              <Button
                variant="secondary"
                disabled={busy}
                className="desk:h-12 desk:min-h-12"
                onClick={() => open("cancel")}
              >
                {labels.cancel}
              </Button>
            )}
            {refundChoice && (
              <Button
                variant="secondary"
                disabled={busy}
                className="desk:h-12 desk:min-h-12"
                onClick={() => open(refundChoice)}
              >
                {labels[refundChoice]}
              </Button>
            )}
          </div>
        ) : legacyPortoneTest || (pointsRefunded && notice) ? null : (
          <p className="text-muted">
            {pointsRefunded
              ? sajuPointRefundReplayedMessage
              : approvalStarted
                ? sajuKcpApprovalStartedMessage
                : "이 주문은 결제 상태를 바꿀 수 없습니다."}
          </p>
        )}
        {canMarkRefunded && (
          <p className="text-sm text-muted">
            환불 완료 표시는 상태만 바꿉니다. 실제 환불은 이 화면에서 하지
            않습니다.
          </p>
        )}
        {canRefundCard && (
          <p className="text-sm text-muted">
            이 버튼은 KCP 카드 결제를 전액 취소합니다. 결과지를 열람할 수 있게
            되기 전에만 환불합니다(민원·환불 처리방침).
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
            <form
              id={formId}
              noValidate
              onSubmit={submit}
              className="space-y-3"
            >
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="version" value={selection.version} />
              <input type="hidden" name="action" value={selection.choice} />
              {selection.choice === "confirm" ? (
                <>
                  <dl className="wrap-anywhere">
                    <div>
                      <dt className="text-caption text-muted">주문번호</dt>
                      <dd className="font-semibold">{orderNo}</dd>
                    </div>
                  </dl>
                  <DepositDetails
                    amount={amount}
                    depositorName={depositorName}
                    depositDueAt={depositDueAt}
                    status={sajuPaymentStatusLabel(
                      {
                        payment_status: paymentStatus,
                        payment_method: paymentMethod,
                        deposit_due_at: depositDueAt,
                      },
                      selection.openedAt,
                    )}
                  />
                  <p className="text-sm text-muted">
                    실제 입금 내역과 대조해 주세요. 확인하면 결제가 확정되고
                    결과지 만들기가 시작됩니다.
                  </p>
                </>
              ) : selection.choice === "refund_points" ? (
                <>
                  <dl className="grid grid-cols-2 gap-3 wrap-anywhere">
                    <div className="min-w-0">
                      <dt className="text-caption text-muted">주문번호</dt>
                      <dd className="font-semibold">{orderNo}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-caption text-muted">돌려줄 포인트</dt>
                      <dd className="font-semibold">
                        {amount.toLocaleString("ko-KR")}포인트
                      </dd>
                    </div>
                  </dl>
                  <p>쓴 포인트를 원래 종류로 돌려줍니다.</p>
                  {reportStatus === "ready" && (
                    <p className="rounded-input border border-error p-3 font-bold text-error">
                      결과지가 이미 완료됐습니다.
                    </p>
                  )}
                  <p className="text-sm text-muted">
                    결과지를 열람할 수 있게 되기 전에 들어온 취소 요청만
                    환불합니다. 취소 요청 시점을 확인해 주세요.
                  </p>
                </>
              ) : (
                <p className="break-words font-semibold">
                  {orderNo} 주문을 ‘{labels[selection.choice]}’
                  처리하시겠습니까?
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
              {selection.choice === "refund_full" && (
                <p className="text-sm text-muted">
                  결과지를 열람할 수 있게 되기 전에 들어온 취소 요청인지 확인해
                  주세요. 확인하면 KCP 카드 결제 {formatWon(amount)}을 전액
                  취소합니다.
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
      {(reportButton || reportChoice || reportNotice) && (
        <section className="space-y-3 rounded-card border border-border bg-surface p-4">
          <h2 className="text-title font-bold">결과지</h2>
          {reportNotice && (
            <p
              ref={reportNoticeRef}
              tabIndex={-1}
              role="status"
              className="font-semibold text-brand"
            >
              {reportNotice}
            </p>
          )}
          {reportButton && (
            <Button
              type="button"
              disabled={busy}
              className="desk:h-12 desk:min-h-12"
              onClick={openReport}
            >
              {reportPending ? "만드는 중…" : reportButton.label}
            </Button>
          )}
          {reportChoice && (
            <Modal
              title={reportChoice.label}
              busy={reportPending}
              onClose={closeReport}
              footer={
                <>
                  <Button
                    type="submit"
                    form={reportFormId}
                    disabled={reportPending}
                  >
                    {reportPending ? "만드는 중…" : "확인 후 처리"}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={reportPending}
                    onClick={closeReport}
                  >
                    돌아가기
                  </Button>
                </>
              }
            >
              <form
                id={reportFormId}
                noValidate
                onSubmit={submitReport}
                className="space-y-3"
              >
                <p className="break-words font-semibold">
                  {orderNo} 주문의 결과지를{" "}
                  {reportChoice.again
                    ? "다시 만드시겠습니까?"
                    : "만드시겠습니까?"}
                </p>
                <p className="text-sm text-muted">
                  만드는 데 수십 초 걸릴 수 있습니다. 끝날 때까지 기다려 주세요.
                </p>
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
      )}
    </>
  );
}
