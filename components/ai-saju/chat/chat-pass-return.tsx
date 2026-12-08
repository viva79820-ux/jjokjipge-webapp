"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { confirmSajuChatPassReturn } from "@/lib/ai-saju/chat/pass-return-action";

export function ChatPassReturn() {
  const searchParams = useSearchParams();
  const paymentIds = searchParams.getAll("paymentId");
  const characters = searchParams.getAll("character");
  const paymentId = paymentIds.length === 1 ? paymentIds[0] : null;
  const character = characters.length === 1 ? characters[0] : null;
  return (
    <ChatPassConfirmation
      key={JSON.stringify([paymentId, character])}
      paymentId={paymentId}
      character={character}
    />
  );
}

function ChatPassConfirmation({
  paymentId,
  character,
}: {
  paymentId: string | null;
  character: string | null;
}) {
  const router = useRouter();
  const [status, setStatus] = useState<"checking" | "unavailable" | "retry">(
    "checking",
  );
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!paymentId) return;
    let active = true;
    void confirmSajuChatPassReturn(paymentId, character).then(
      (result) => {
        if (!active) return;
        if (result.status === "confirmed") {
          router.replace(result.href);
          return;
        }
        setStatus(result.status);
      },
      () => {
        if (active) setStatus("retry");
      },
    );
    return () => {
      active = false;
    };
  }, [attempt, character, paymentId, router]);

  if (!paymentId || status === "unavailable") {
    return (
      <>
        <p role="alert" className="text-body">
          결제 정보를 확인할 수 없어요. 결제에 사용한 계정인지 확인해 주세요.
        </p>
        <Button href="/ai-saju/chat" variant="secondary" className="self-start">
          대화 목록으로
        </Button>
      </>
    );
  }

  if (status === "retry") {
    return (
      <>
        <p role="alert" className="text-body">
          결제 확인이 끝나지 않았어요. 잠시 후 다시 확인해 주세요.
        </p>
        <Button
          type="button"
          className="self-start"
          onClick={() => {
            setStatus("checking");
            setAttempt((current) => current + 1);
          }}
        >
          다시 확인하기
        </Button>
      </>
    );
  }

  return (
    <p role="status" className="text-body text-muted">
      결제를 확인하고 있어요.
    </p>
  );
}
