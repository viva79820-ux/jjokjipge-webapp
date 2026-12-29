"use client";

import { useActionState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import {
  withdrawAccount,
  type WithdrawPoints,
  type WithdrawState,
} from "@/lib/member-auth/account";
import { siteConfig } from "@/lib/site-config";
import { alertClass } from "./styles";

export function WithdrawForm({ points }: { points?: WithdrawPoints }) {
  const feedbackRef = useRef<HTMLParagraphElement>(null);
  const [state, action, pending] = useActionState<WithdrawState, FormData>(
    withdrawAccount,
    {},
  );
  const currentPoints = state.points ?? points;
  const balance = currentPoints === "unavailable" ? undefined : currentPoints;
  const paidBalance = balance?.paidBalance ?? 0;
  const freeBalance = balance?.freeBalance ?? 0;
  const needsRefund = paidBalance > 0;
  const message =
    currentPoints === "unavailable"
      ? "포인트 잔액을 확인하지 못했어요. 잠시 후 다시 시도해 주세요."
      : needsRefund
        ? "충전 포인트를 먼저 환불받은 뒤 탈퇴해 주세요."
        : state.message;

  useEffect(() => {
    if (state.message || state.points) feedbackRef.current?.focus();
  }, [state.message, state.points]);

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
      {message && (
        <p ref={feedbackRef} tabIndex={-1} role="alert" className={alertClass}>
          {message}
          {needsRefund && (
            <span className="block">환불 문의: {siteConfig.phone}</span>
          )}
        </p>
      )}
      <Button
        type="submit"
        disabled={pending || needsRefund || points === "unavailable"}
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
