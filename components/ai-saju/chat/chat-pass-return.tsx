"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { kcpFailureMessages } from "@/components/ai-saju/pay/payment-id";
import { Button } from "@/components/ui/button";
import { readSajuChatPassReturn } from "@/lib/ai-saju/chat/pass-return-action";

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const testPaymentNote = "테스트 결제 · 실제 청구 없음";

function single(params: URLSearchParams, key: string) {
  const values = params.getAll(key);
  if (values.length > 1) return null;
  return values[0] ?? "";
}

function readPassReturn(params: URLSearchParams) {
  const result = single(params, "result");
  const order = single(params, "order");
  const code = single(params, "code");
  if (result === null || order === null || code === null) {
    return { result: "invalid" } as const;
  }
  if (result === "failed") {
    const message =
      code && Object.hasOwn(kcpFailureMessages, code)
        ? kcpFailureMessages[code as keyof typeof kcpFailureMessages]
        : kcpFailureMessages.invalid;
    return { result, message } as const;
  }
  const orderId = order.toLowerCase();
  if (result === "paid" && uuidPattern.test(orderId)) {
    return { result, orderId } as const;
  }
  return { result: "invalid" } as const;
}

function ChatLink() {
  return (
    <Button href="/ai-saju/chat" variant="secondary" className="self-start">
      대화 목록으로
    </Button>
  );
}

function FailedPass({ message }: { message: string }) {
  return (
    <>
      <p role="alert" className="text-body">
        결제가 완료되지 않았어요.
      </p>
      <p className="text-caption text-muted">{message}</p>
      <ChatLink />
    </>
  );
}

function UnavailablePass() {
  return (
    <>
      <p role="alert" className="text-body">
        결제 정보를 확인할 수 없어요. 결제에 사용한 계정인지 확인해 주세요.
      </p>
      <ChatLink />
    </>
  );
}

function PaidPass({ orderId }: { orderId: string }) {
  const [view, setView] = useState<
    Awaited<ReturnType<typeof readSajuChatPassReturn>> | "checking"
  >("checking");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    void readSajuChatPassReturn(orderId).then(
      (result) => {
        if (active) setView(result);
      },
      () => {
        if (active) setView({ status: "retry" });
      },
    );
    return () => {
      active = false;
    };
  }, [attempt, orderId]);

  if (view === "checking") {
    return (
      <p role="status" className="text-body text-muted">
        결제를 확인하고 있어요.
      </p>
    );
  }
  if (view.status === "issued") {
    return (
      <>
        <p role="status" className="text-body">
          상담권이 발급되었어요.
        </p>
        <p className="text-body font-bold text-brand-deep">
          남은 질문 {view.remaining}개
        </p>
        {view.paymentMethod === "kcp_test" ? (
          <p className="text-caption text-muted">{testPaymentNote}</p>
        ) : null}
        <ChatLink />
      </>
    );
  }
  if (view.status === "retry") {
    return (
      <>
        <p role="alert" className="text-body">
          결제 확인이 끝나지 않았어요. 잠시 후 다시 확인해 주세요.
        </p>
        <Button
          type="button"
          className="self-start"
          onClick={() => {
            setView("checking");
            setAttempt((current) => current + 1);
          }}
        >
          다시 확인하기
        </Button>
      </>
    );
  }
  return <UnavailablePass />;
}

export function ChatPassReturn() {
  const parsed = readPassReturn(useSearchParams());
  if (parsed.result === "paid") {
    return <PaidPass key={parsed.orderId} orderId={parsed.orderId} />;
  }
  if (parsed.result === "failed")
    return <FailedPass message={parsed.message} />;
  return <UnavailablePass />;
}
