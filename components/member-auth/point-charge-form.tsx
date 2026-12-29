"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition, type FormEvent } from "react";
import { inputClass, labelClass } from "@/components/member-auth/styles";
import { BankTransferAccount } from "@/components/payments/bank-transfer-account";
import { Button } from "@/components/ui/button";
import type { BankTransferConfig } from "@/lib/bank-transfer-config";
import type {
  PointChargeOption,
  PointChargeReceipt,
} from "@/lib/points/charge";
import {
  createPointChargeOrder,
  type PointChargeInput,
  type PointChargeResult,
} from "@/lib/points/charge-actions";

const number = new Intl.NumberFormat("ko-KR");
const disabledClass = "disabled:cursor-not-allowed disabled:opacity-50";

export function PointChargeReloadButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="secondary"
      className={`mt-3 ${disabledClass}`}
      disabled={pending}
      onClick={() => startTransition(() => router.refresh())}
    >
      {pending ? "다시 불러오는 중…" : "다시 불러오기"}
    </Button>
  );
}

export function PointChargeDepositDetails({
  receipt,
  account,
}: {
  receipt: PointChargeReceipt;
  account: BankTransferConfig;
}) {
  const rows = [
    ["주문번호", receipt.orderNo],
    ["입금 금액", `${number.format(receipt.amount)}원`],
    ["입금자명", receipt.depositorName],
    ["입금 기한 (한국 시간)", receipt.dueAtLabel],
  ];
  return (
    <div className="space-y-3 text-body wrap-anywhere">
      <dl className="space-y-2">
        {rows.map(([label, value]) => (
          <div
            key={label}
            className="flex flex-wrap items-baseline justify-between gap-x-3"
          >
            <dt className="text-muted">{label}</dt>
            <dd className="font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="rounded-input bg-brand-soft p-3 text-brand-deep">
        <p className="font-bold">입금 계좌</p>
        <BankTransferAccount account={account} />
      </div>
      <p>입금을 확인하면 포인트를 드려요.</p>
      <p className="text-caption text-muted">
        이미 입금하셨다면 다시 입금하지 마세요.
      </p>
    </div>
  );
}

export function PointChargeForm({
  options,
  canDeposit,
}: {
  options: PointChargeOption[] | null;
  canDeposit: boolean;
}) {
  const router = useRouter();
  const [amount, setAmount] = useState<PointChargeOption["amount"]>(10_000);
  const [depositorName, setDepositorName] = useState("");
  const [attempt, setAttempt] = useState<PointChargeInput | null>(null);
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<Extract<
    PointChargeResult,
    { status: "created" }
  > | null>(null);
  const [pending, startTransition] = useTransition();
  const inFlight = useRef(false);
  const option = options?.find((item) => item.amount === amount);
  const blocked = !option || !canDeposit;
  const bonusPoints = attempt?.expectedBonusPoints ?? option?.bonusPoints;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || pending || result) return;

    let request = attempt;
    if (!request) {
      if (blocked || !option) return;
      request = {
        requestKey: crypto.randomUUID(),
        amount: option.amount,
        expectedBonusPoints: option.bonusPoints,
        depositorName,
      };
    }

    const retrying = attempt !== null;
    inFlight.current = true;
    setAttempt(request);
    setMessage("");
    startTransition(async () => {
      try {
        const response = await createPointChargeOrder(request);
        if (response.status === "created") {
          setResult(response);
          setAttempt(null);
          router.refresh();
          return;
        }
        setMessage(response.message);
        if (
          response.status !== "retry" &&
          !(retrying && response.status === "blocked")
        ) {
          setAttempt(null);
        }
        if (
          response.status === "bonus_changed" ||
          response.status === "rejected" ||
          response.status === "blocked"
        ) {
          router.refresh();
        }
      } catch {
        setMessage(
          "주문 결과를 받지 못했어요. 같은 요청 번호로 다시 확인해 주세요.",
        );
      } finally {
        inFlight.current = false;
      }
    });
  }

  if (result) {
    return (
      <section
        aria-labelledby="point-charge-receipt"
        className="space-y-3 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
      >
        <h2 id="point-charge-receipt" className="text-title font-bold">
          충전 주문이 접수됐어요
        </h2>
        <PointChargeDepositDetails
          receipt={result.receipt}
          account={result.account}
        />
        <Button
          type="button"
          variant="secondary"
          className="w-full"
          onClick={() => {
            setResult(null);
            setDepositorName("");
          }}
        >
          새로 충전하기
        </Button>
      </section>
    );
  }

  return (
    <form
      onSubmit={submit}
      aria-busy={pending}
      className="space-y-4 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
    >
      <fieldset disabled={pending || attempt !== null}>
        <legend className="mb-3 text-title font-bold">충전 금액</legend>
        {options && (
          <div className="grid grid-cols-2 gap-2">
            {options.map((item) => (
              <label key={item.amount} className="min-w-0">
                <input
                  type="radio"
                  name="charge-amount"
                  value={item.amount}
                  checked={amount === item.amount}
                  onChange={() => setAmount(item.amount)}
                  className="peer sr-only"
                />
                <span className="flex min-h-11 cursor-pointer items-center justify-center rounded-full border border-border bg-surface px-2 text-label font-bold peer-checked:border-brand peer-checked:bg-brand-soft peer-checked:text-brand-deep peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand peer-disabled:cursor-not-allowed">
                  {number.format(item.amount)}원
                </span>
              </label>
            ))}
          </div>
        )}
        {bonusPoints !== undefined && (
          <dl
            aria-live="polite"
            className="mt-3 space-y-2 rounded-input bg-brand-soft p-3 text-body"
          >
            <div className="flex flex-wrap justify-between gap-x-3">
              <dt>충전 포인트</dt>
              <dd>{number.format(amount)}포인트</dd>
            </div>
            <div className="flex flex-wrap justify-between gap-x-3">
              <dt>보너스</dt>
              <dd>{number.format(bonusPoints)}포인트</dd>
            </div>
            <div className="flex flex-wrap justify-between gap-x-3 font-bold text-brand-deep">
              <dt>모두 받는 포인트</dt>
              <dd>{number.format(amount + bonusPoints)}포인트</dd>
            </div>
          </dl>
        )}
        {(options || attempt) && (
          <div className="mt-4">
            <label htmlFor="point-charge-depositor" className={labelClass}>
              입금자명
            </label>
            <input
              id="point-charge-depositor"
              type="text"
              value={depositorName}
              onChange={(event) => setDepositorName(event.target.value)}
              className={inputClass}
              aria-describedby="point-charge-depositor-hint"
              required
            />
            <p
              id="point-charge-depositor-hint"
              className="mt-1 text-caption text-muted"
            >
              실제로 입금할 때 표시되는 이름을 20자 이내로 적어 주세요.
            </p>
          </div>
        )}
      </fieldset>
      {message && (
        <p role="alert" className="text-label font-semibold text-error">
          {message}
        </p>
      )}
      {blocked && !attempt ? (
        <div>
          <p role="status" className="text-body text-muted">
            {!option
              ? "충전 금액과 보너스를 불러오지 못했어요. 다시 불러와 주세요."
              : "입금 계좌를 준비하고 있어요. 잠시 후 다시 시도해 주세요."}
          </p>
          <PointChargeReloadButton />
        </div>
      ) : (
        <Button
          type="submit"
          disabled={pending}
          className={`w-full ${disabledClass}`}
        >
          {pending
            ? "주문 확인 중…"
            : attempt
              ? "같은 요청으로 다시 확인"
              : "무통장입금 주문하기"}
        </Button>
      )}
    </form>
  );
}
