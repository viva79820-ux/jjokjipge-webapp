"use client";

import { useRef, useState, useTransition } from "react";
import { BankPassOrderForm } from "@/components/ai-saju/chat/bank-pass-order-form";
import { ChatRoom, type ChatAlert } from "@/components/ai-saju/chat/chat-room";
import {
  reopenChatRoomAction,
  sendChatQuestionAction,
  startChatThreadAction,
} from "@/lib/ai-saju/chat/actions";
import { createSajuChatPassOrder } from "@/lib/ai-saju/chat/pass-order-actions";
import { suggestedQuestions } from "@/lib/ai-saju/chat/suggested";
import type { ChatRoomData } from "@/lib/ai-saju/chat/service";
import type { SajuInput } from "@/lib/saju/types";

const checkoutFailed = "결제창을 열지 못했어요. 다시 시도해 주세요.";
const answerCheckInterval = 3_000;
const answerCheckLimit = 60_000;

async function checkForAnswer(
  send: () => ReturnType<typeof sendChatQuestionAction>,
) {
  const timedOut = { ok: false, error: "answer_check_timeout" } as const;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  let checking = true;
  const timeout = new Promise<typeof timedOut>((resolve) => {
    timeoutId = setTimeout(() => resolve(timedOut), answerCheckLimit);
  });

  async function poll() {
    while (checking) {
      await new Promise((resolve) => setTimeout(resolve, answerCheckInterval));
      if (!checking) break;
      const result = await send();
      if (result.ok || result.error !== "in_progress") return result;
    }
    return timedOut;
  }

  try {
    return await Promise.race([poll(), timeout]);
  } finally {
    checking = false;
    clearTimeout(timeoutId);
  }
}

type QuestionRequest = {
  id: string;
  threadId: string;
  question: string;
  allowPass: boolean;
};

export function ChatRoomClient({
  initial,
  characterName,
  paymentMethod = "bank_transfer",
}: {
  initial: ChatRoomData;
  characterName: string;
  paymentMethod?: "bank_transfer" | "portone_test";
}) {
  const [room, setRoom] = useState(initial);
  const [draft, setDraft] = useState("");
  const [alert, setAlert] = useState<ChatAlert | null>(null);
  const [birthError, setBirthError] = useState<string | null>(null);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [checkingAnswer, setCheckingAnswer] = useState(false);
  const [isPending, startTransition] = useTransition();
  const inflight = useRef(false);
  const retryQuestion = useRef<QuestionRequest>(null);
  const checkoutInFlight = useRef(false);
  const checkoutRequestKey = useRef<string>(null);
  const [checkoutPending, setCheckoutPending] = useState(false);
  const [checkoutMessage, setCheckoutMessage] = useState<string | null>(null);
  const [bankOrderOpen, setBankOrderOpen] = useState(false);

  async function purchaseWithPortone() {
    if (!room.isMember || checkoutInFlight.current) return;
    checkoutInFlight.current = true;
    setCheckoutPending(true);
    setCheckoutMessage(null);

    try {
      // 주문 응답을 잃거나 결제창을 닫아도 같은 요청 키로 조회한다.
      const requestKey = (checkoutRequestKey.current ??= crypto.randomUUID());
      const order = await createSajuChatPassOrder(requestKey);
      if (!order.ok) {
        setCheckoutMessage(
          order.error === "login_required"
            ? "로그인 상태를 확인한 뒤 다시 시도해 주세요."
            : "상담권 주문을 준비하지 못했어요. 다시 시도해 주세요.",
        );
        return;
      }

      const returnUrl = new URL(
        "/ai-saju/chat/pay/return",
        window.location.origin,
      );
      returnUrl.searchParams.set("character", room.characterKey);
      const { requestSajuChatPassPayment } =
        await import("@/lib/payments/portone-client");
      const result = await requestSajuChatPassPayment({
        paymentId: order.paymentId,
        orderName: "AI 사주 대화 상담권",
        amount: order.amount,
        redirectUrl: returnUrl.toString(),
      });
      if (!result.ok) {
        setCheckoutMessage(
          result.reason === "cancelled" ? "결제를 취소했어요." : checkoutFailed,
        );
        return;
      }
      if (result.paymentId !== order.paymentId) {
        setCheckoutMessage(
          "결제 정보를 확인하지 못했어요. 다시 시도해 주세요.",
        );
        return;
      }

      returnUrl.searchParams.set("paymentId", result.paymentId);
      window.location.assign(returnUrl);
    } catch {
      setCheckoutMessage(checkoutFailed);
    } finally {
      checkoutInFlight.current = false;
      setCheckoutPending(false);
    }
  }

  function ask(question: string) {
    const value = question.trim();
    const { characterKey, threadId } = room;
    if (!value || inflight.current || alert === "thread_unavailable") return;
    if (!threadId) {
      setDraft(question);
      setAlert("thread_unavailable");
      return;
    }
    const previous = retryQuestion.current;
    const request =
      previous?.threadId === threadId && previous.question === value
        ? previous
        : {
            id: crypto.randomUUID(),
            threadId,
            question: value,
            allowPass: room.state === "pass_active",
          };
    retryQuestion.current = request;
    inflight.current = true;
    setAlert(null);
    setBirthError(null);
    setDraft("");
    setPendingQuestion(value);
    startTransition(async () => {
      try {
        const send = () =>
          sendChatQuestionAction(
            characterKey,
            threadId,
            value,
            request.id,
            request.allowPass,
          );
        const first = await send();
        let result: Awaited<ReturnType<typeof checkForAnswer>> = first;
        if (!first.ok && first.error === "in_progress") {
          setCheckingAnswer(true);
          result = await checkForAnswer(send);
        }
        if (result.ok) {
          retryQuestion.current = null;
          setRoom(result.room);
          return;
        }
        setDraft(question);
        const { error } = result;
        if (error === "released") retryQuestion.current = null;
        if (
          room.state === "pass_active" &&
          (error === "pass_empty" || error === "free_used")
        ) {
          setRoom((current) => ({
            ...current,
            state: error,
            passRemaining: null,
          }));
          return;
        }
        setAlert(error);
      } catch {
        setDraft(question);
        setAlert("ai_failed");
      } finally {
        setCheckingAnswer(false);
        setPendingQuestion(null);
        inflight.current = false;
      }
    });
  }

  function reopen() {
    if (inflight.current) return;
    inflight.current = true;
    startTransition(async () => {
      try {
        const result = await reopenChatRoomAction(room.characterKey);
        if (result.ok) {
          setRoom(result.room);
          setAlert(null);
        } else {
          setAlert(result.error);
        }
      } catch {
        setAlert("thread_unavailable");
      } finally {
        inflight.current = false;
      }
    });
  }

  function submitBirth(gender: "female" | "male", birth: SajuInput) {
    if (inflight.current) return;
    inflight.current = true;
    setAlert(null);
    setBirthError(null);
    startTransition(async () => {
      try {
        const result = await startChatThreadAction(
          room.characterKey,
          gender,
          birth,
        );
        if (result.ok) {
          setRoom(result.room);
          setAlert(null);
          return;
        }
        if (result.error === "disabled") {
          setAlert("disabled");
          return;
        }
        setBirthError("사주 정보를 다시 확인해 주세요.");
      } finally {
        inflight.current = false;
      }
    });
  }

  return (
    <>
      <ChatRoom
        character={room.characterKey}
        characterName={characterName}
        messages={room.messages}
        state={room.state}
        suggestedQuestions={suggestedQuestions(room.characterKey)}
        passRemaining={room.passRemaining ?? undefined}
        passRefundStatus={room.passRefundStatus}
        isMember={room.isMember}
        alert={alert}
        onReopen={reopen}
        pendingQuestion={pendingQuestion}
        checkingAnswer={checkingAnswer}
        sending={isPending || pendingQuestion !== null}
        draftValue={draft}
        onDraftChange={setDraft}
        onSubmit={ask}
        onSuggestedQuestion={ask}
        purchase={
          paymentMethod === "portone_test"
            ? {
                start: purchaseWithPortone,
                pending: checkoutPending,
                message: checkoutMessage,
              }
            : {
                start: () => setBankOrderOpen(true),
                pending: false,
                message: null,
              }
        }
        onBirthSubmit={submitBirth}
        birthPending={isPending}
        birthError={birthError}
      />
      {paymentMethod === "bank_transfer" && room.isMember ? (
        <BankPassOrderForm
          characterKey={room.characterKey}
          open={bankOrderOpen}
          onClose={() => setBankOrderOpen(false)}
        />
      ) : null}
    </>
  );
}
