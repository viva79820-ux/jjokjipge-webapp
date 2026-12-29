import { BankTransferAccount } from "@/components/payments/bank-transfer-account";
import { counselorHeading } from "@/lib/counselors/rules";
import { cancellationStatusLabel } from "@/lib/reservations/deposit-expiry";
import {
  formatSchedule,
  paymentLabels,
} from "@/lib/reservations/lookup/display";
import type { LookupResult } from "@/lib/reservations/lookup/types";
import { StatusBadge } from "./status-badge";

export function ReservationResult({ result }: { result: LookupResult }) {
  const schedule = formatSchedule(result.startsAt, result.endsAt);
  return (
    <div data-lookup-result className="mt-7 min-w-0 scroll-mb-28">
      <h2
        id="lookup-result-title"
        tabIndex={-1}
        className="scroll-mt-4 text-lg font-bold focus:outline-none"
      >
        조회 결과
      </h2>
      <section
        aria-label="예약 정보"
        className="mt-3 min-w-0 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
      >
        <dl className="space-y-3 text-body">
          <div className="min-w-0">
            <dt className="text-caption text-muted">예약번호</dt>
            <dd className="font-semibold break-all">{result.reservationNo}</dd>
          </div>
          <div>
            <dt className="mb-1 text-caption text-muted">예약 상태</dt>
            <dd>
              <StatusBadge
                status={result.status}
                cancelReason={result.cancelReason}
                paymentMethod={result.paymentMethod}
              />
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-caption text-muted">상담사</dt>
            <dd className="wrap-anywhere">
              {counselorHeading(result.counselorName)}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-caption text-muted">상담 상품</dt>
            <dd className="whitespace-pre-wrap wrap-anywhere">
              {result.productName}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-caption text-muted">상담 날짜</dt>
            <dd className="wrap-anywhere">
              <time dateTime={result.startsAt}>{schedule.date}</time>
            </dd>
          </div>
          <div>
            <dt className="text-caption text-muted">시작·종료</dt>
            <dd>
              <time dateTime={result.startsAt}>{schedule.startTime}</time>
              {" ~ "}
              <time dateTime={result.endsAt}>{schedule.endTime}</time>
            </dd>
          </div>
          <div>
            <dt className="text-caption text-muted">상담 시간</dt>
            <dd>{result.minutes}분</dd>
          </div>
          <div>
            <dt className="text-caption text-muted">금액</dt>
            <dd>
              {result.price.toLocaleString("ko-KR")}
              {result.paymentMethod === "points" ? "포인트" : "원"}
            </dd>
          </div>
          <div>
            <dt className="text-caption text-muted">결제 방식</dt>
            <dd>{paymentLabels[result.paymentMethod]}</dd>
          </div>
          {result.cancelReason && (
            <div className="min-w-0">
              <dt className="text-caption text-muted">취소 사유</dt>
              <dd className="whitespace-pre-wrap wrap-anywhere">
                {cancellationStatusLabel(
                  result.status,
                  result.cancelReason,
                  result.cancelReason,
                )}
              </dd>
            </div>
          )}
        </dl>
      </section>
      {result.status === "pending_payment" &&
        result.paymentMethod === "bank_transfer" && (
          <div className="mt-4 min-w-0 rounded-card bg-brand-soft p-3 @3xl/app:p-4">
            <h3 className="font-bold">입금 안내</h3>
            <p className="mt-2">입금이 확인되면 예약이 확정돼요.</p>
            <BankTransferAccount account={result.bank} />
            <p className="mt-2 font-bold">
              {result.price.toLocaleString("ko-KR")}원
            </p>
          </div>
        )}
      {result.status === "pending_payment" &&
        (result.paymentMethod === "kcp_test" ||
          result.paymentMethod === "kcp_live") && (
          <div className="mt-4 min-w-0 rounded-card bg-brand-soft p-3 @3xl/app:p-4">
            <p>카드 결제가 확인되면 예약이 확정돼요.</p>
          </div>
        )}
    </div>
  );
}
