"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { finalizeSajuPayment } from "@/lib/ai-saju/report-actions";
import { parseSajuPaymentRedirect } from "@/lib/payments/portone-client";
import { Button } from "@/components/ui/button";
import { orderIdFromPaymentId } from "./payment-id";
import { PaymentWaiting } from "./payment-waiting";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

function PayNotice({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 px-4 py-5 @3xl/app:px-6">
      <h1 className="text-subtitle">{title}</h1>
      {children}
    </div>
  );
}

export function PaymentReturn() {
  const params = useSearchParams();
  const router = useRouter();
  const redirectResult = parseSajuPaymentRedirect(params);
  const orderId = orderIdFromPaymentId(redirectResult.paymentId);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!orderId || !redirectResult.ok) return;
    let active = true;
    void finalizeSajuPayment(orderId).then((result) => {
      if (!active) return;
      if (result.ok) {
        router.replace(`/ai-saju/report/${orderId}`);
        return;
      }
      setMessage(result.message);
      setPending(false);
    });
    return () => {
      active = false;
    };
  }, [attempt, orderId, redirectResult.ok, router]);

  if (!orderId) {
    return (
      <PayNotice title="결제">
        <p role="alert" className="text-body">
          결제 정보를 찾지 못했어요.
        </p>
        <Link
          href="/ai-saju"
          className={`inline-flex min-h-11 cursor-pointer items-center text-label font-bold text-brand ${focus}`}
        >
          AI 사주로 가기
        </Link>
      </PayNotice>
    );
  }

  if (!redirectResult.ok) {
    return (
      <PayNotice title="결제">
        <p role="alert" className="text-body">
          결제가 완료되지 않았어요.
        </p>
        {redirectResult.message ? (
          <p className="text-caption text-muted">{redirectResult.message}</p>
        ) : null}
        <Button href="/ai-saju" className="h-12 w-full">
          처음부터 다시 하기
        </Button>
      </PayNotice>
    );
  }

  return (
    <PaymentWaiting>
      {message ? (
        <div className="mt-4 flex flex-col gap-3">
          <p role="alert" className="text-caption text-error">
            {message}
          </p>
          <Button
            type="button"
            onClick={() => {
              setPending(true);
              setAttempt((current) => current + 1);
            }}
            disabled={pending}
            className="h-12 w-full disabled:opacity-60"
          >
            다시 확인하기
          </Button>
        </div>
      ) : null}
    </PaymentWaiting>
  );
}
