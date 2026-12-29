"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  withdrawAccount,
  type WithdrawPoints,
  type WithdrawState,
} from "@/lib/member-auth/account";
import type { WithdrawCharges } from "@/lib/points/withdraw-check";
import { siteConfig } from "@/lib/site-config";
import { alertClass } from "./styles";

function chargeCheckFailed(charges?: WithdrawCharges) {
  return (
    charges?.pendingRefund === "unavailable" ||
    charges?.pendingOrder === "unavailable"
  );
}

export function WithdrawForm({
  points,
  charges,
}: {
  points?: WithdrawPoints;
  charges?: WithdrawCharges;
}) {
  const feedbackRef = useRef<HTMLDivElement>(null);
  const [state, action, pending] = useActionState<WithdrawState, FormData>(
    withdrawAccount,
    {},
  );
  const [confirmation, setConfirmation] = useState<WithdrawState | null>(null);
  const noDeposit = confirmation === state;
  const currentPoints = state.points ?? points;
  const currentCharges = state.charges ?? charges;
  const balance = currentPoints === "unavailable" ? undefined : currentPoints;
  const paidBalance = balance?.paidBalance ?? 0;
  const freeBalance = balance?.freeBalance ?? 0;
  const needsRefund = paidBalance > 0;
  const pendingRefund = currentCharges?.pendingRefund === true;
  const pendingOrder = currentCharges?.pendingOrder === true;
  const balanceUnavailable = currentPoints === "unavailable";
  const chargesUnavailable = chargeCheckFailed(currentCharges);

  useEffect(() => {
    if (state.message || state.points || state.charges) {
      feedbackRef.current?.focus();
    }
  }, [state]);

  return (
    <form action={action} className="mt-5 space-y-3">
      <input type="hidden" name="confirm" value="withdraw" />
      {(needsRefund || freeBalance > 0) && (
        <div className="space-y-1 rounded-card border border-border bg-surface p-3 text-body wrap-anywhere">
          {needsRefund && (
            <p>남은 충전 포인트: {paidBalance.toLocaleString("ko-KR")}포인트</p>
          )}
          {freeBalance > 0 && (
            <>
              <p>
                남은 무료 포인트: {freeBalance.toLocaleString("ko-KR")}포인트
              </p>
              <p>탈퇴하면 남은 무료 포인트는 사라지고 돌려드리지 않아요.</p>
            </>
          )}
        </div>
      )}
      {(balanceUnavailable ||
        chargesUnavailable ||
        needsRefund ||
        pendingRefund ||
        pendingOrder ||
        state.message) && (
        <div
          ref={feedbackRef}
          tabIndex={-1}
          role="alert"
          className={alertClass}
        >
          {balanceUnavailable && (
            <p>포인트 잔액을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.</p>
          )}
          {chargesUnavailable && (
            <p>
              충전 주문과 환불 내역을 확인하지 못했어요. 잠시 후 다시 시도해
              주세요.
            </p>
          )}
          {needsRefund && <p>충전 포인트를 먼저 환불받은 뒤 탈퇴해 주세요.</p>}
          {pendingRefund && (
            <p>진행 중인 충전 환불이 있어요. 환불금을 받은 뒤 탈퇴해 주세요.</p>
          )}
          {pendingOrder && (
            <p>
              입금 대기 중인 충전 주문이 있어요. 이미 입금했다면 탈퇴하지 말고
              먼저 문의해 주세요. 탈퇴하면 포인트를 받을 수 없어요.
            </p>
          )}
          {(needsRefund || pendingRefund || pendingOrder) && (
            <p>환불 문의: {siteConfig.phone}</p>
          )}
          {state.message && <p>{state.message}</p>}
        </div>
      )}
      {pendingOrder && (
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-label">
          <input
            type="checkbox"
            name="noDeposit"
            value="confirmed"
            required
            checked={noDeposit}
            onChange={(event) =>
              setConfirmation(event.target.checked ? state : null)
            }
            className="size-4 shrink-0 cursor-pointer accent-brand"
          />
          아직 입금하지 않았어요.
        </label>
      )}
      <Button
        type="submit"
        disabled={
          pending ||
          needsRefund ||
          pendingRefund ||
          points === "unavailable" ||
          chargeCheckFailed(charges) ||
          (pendingOrder && !noDeposit)
        }
        className="w-full disabled:cursor-not-allowed disabled:opacity-50"
      >
        {pending ? "탈퇴 처리 중..." : "탈퇴하기"}
      </Button>
      <Button href="/mypage" variant="secondary" className="w-full">
        마이페이지로 돌아가기
      </Button>
    </form>
  );
}
