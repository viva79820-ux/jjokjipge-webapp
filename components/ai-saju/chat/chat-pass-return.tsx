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
  // 포트원 V2의 code는 실패 신호다. 취소는 기존 결제창과 같은 문구로 판별한다.
  const cancelled =
    new Set(searchParams.keys()).size === searchParams.size &&
    Boolean(searchParams.get("code")?.trim()) &&
    searchParams.get("message") === "사용자가 결제를 취소하였습니다.";
  return (
    <ChatPassConfirmation
      key={JSON.stringify([paymentId, character, cancelled])}
      paymentId={paymentId}
      character={character}
      cancelled={cancelled}
    />
  );
}

function ChatPassConfirmation({
  paymentId,
  character,
  cancelled,
}: {
  paymentId: string | null;
  character: string | null;
  cancelled: boolean;
}) {
  const router = useRouter();
  const [status, setStatus] = useState<"checking" | "unavailable" | "retry">(
    "checking",
  );
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!paymentId || (cancelled && attempt === 0)) return;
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
  }, [attempt, cancelled, character, paymentId, router]);

  const showCancellation = cancelled && attempt === 0;
  if (!showCancellation && (!paymentId || status === "unavailable")) {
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

  if (showCancellation || status === "retry") {
    return (
      <>
        <p role="alert" className="text-body">
          {showCancellation
            ? "결제를 취소했어요."
            : "결제 확인이 끝나지 않았어요. 잠시 후 다시 확인해 주세요."}
        </p>
        {paymentId && (
          <>
            {showCancellation && (
              <p className="text-body text-muted">
                이미 결제했다면 같은 주문을 다시 확인할 수 있어요.
              </p>
            )}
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
        )}
        {showCancellation && (
          <Button
            href="/ai-saju/chat"
            variant="secondary"
            className="self-start"
          >
            대화 목록으로
          </Button>
        )}
      </>
    );
  }

  return (
    <p role="status" className="text-body text-muted">
      결제를 확인하고 있어요.
    </p>
  );
}
