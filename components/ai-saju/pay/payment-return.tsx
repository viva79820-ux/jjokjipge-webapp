"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { readSajuKcpPaidMethod } from "@/lib/ai-saju/kcp-checkout-actions";
import { Button } from "@/components/ui/button";
import { readKcpPaymentReturn } from "./payment-id";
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

function PaidReturn({ orderId }: { orderId: string }) {
  const [paymentMethod, setPaymentMethod] =
    useState<Awaited<ReturnType<typeof readSajuKcpPaidMethod>>>();

  useEffect(() => {
    let active = true;
    void readSajuKcpPaidMethod(orderId)
      .then((method) => {
        if (active) setPaymentMethod(method);
      })
      .catch(() => {
        if (active) setPaymentMethod(null);
      });
    return () => {
      active = false;
    };
  }, [orderId]);

  if (paymentMethod === undefined) {
    return (
      <PayNotice title="결제">
        <p role="status" className="text-body">
          결제를 확인하고 있어요.
        </p>
      </PayNotice>
    );
  }
  if (!paymentMethod) {
    return (
      <PayNotice title="결제">
        <p role="alert" className="text-body">
          결제 완료를 확인하지 못했어요.
        </p>
        <Button href="/ai-saju/me" className="h-12 w-full">
          내 정보에서 확인하기
        </Button>
      </PayNotice>
    );
  }
  return (
    <PaymentWaiting
      paymentMethod={paymentMethod}
      reportHref={`/ai-saju/report/${orderId}`}
    />
  );
}

export function PaymentReturn() {
  const redirectResult = readKcpPaymentReturn(useSearchParams());
  if (redirectResult.result === "paid") {
    return (
      <PaidReturn
        key={redirectResult.orderId}
        orderId={redirectResult.orderId}
      />
    );
  }
  if (redirectResult.result === "failed") {
    return (
      <PayNotice title="결제">
        <p role="alert" className="text-body">
          결제가 완료되지 않았어요.
        </p>
        <p className="text-caption text-muted">{redirectResult.message}</p>
        <Button href="/ai-saju/me" className="h-12 w-full">
          내 정보에서 확인하기
        </Button>
      </PayNotice>
    );
  }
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
