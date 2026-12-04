"use client";

import { useRef, useState, useTransition } from "react";
import { ChatRoom, type ChatAlert } from "@/components/ai-saju/chat/chat-room";
import {
  sendChatQuestionAction,
  startChatThreadAction,
} from "@/lib/ai-saju/chat/actions";
import { suggestedQuestions } from "@/lib/ai-saju/chat/suggested";
import type { ChatRoomData } from "@/lib/ai-saju/chat/service";
import type { SajuInput } from "@/lib/saju/types";

export function ChatRoomClient({ initial }: { initial: ChatRoomData }) {
  const [room, setRoom] = useState(initial);
  const [draft, setDraft] = useState("");
  const [alert, setAlert] = useState<ChatAlert | null>(null);
  const [birthError, setBirthError] = useState<string | null>(null);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const inflight = useRef(false);

  function ask(question: string) {
    const value = question.trim();
    if (!value || inflight.current) return;
    inflight.current = true;
    setAlert(null);
    setBirthError(null);
    setDraft("");
    setPendingQuestion(value);
    startTransition(async () => {
      try {
        const result = await sendChatQuestionAction(room.characterKey, value);
        if (result.ok) {
          setRoom(result.room);
          setDraft("");
          return;
        }
        if (result.error === "need_birth") {
          setRoom((current) => ({ ...current, state: "need_birth" }));
          return;
        }
        if (result.error === "free_limit") {
          setDraft(value);
          setAlert("free_limit");
          return;
        }
        if (result.error === "ai_failed") setDraft(value);
        setAlert(result.error);
      } finally {
        setPendingQuestion(null);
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
          setDraft("");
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
    <ChatRoom
      character={room.characterKey}
      messages={room.messages}
      state={room.state}
      suggestedQuestions={suggestedQuestions(room.characterKey)}
      passRemaining={room.passRemaining ?? undefined}
      isMember={room.isMember}
      alert={alert}
      pendingQuestion={pendingQuestion}
      sending={isPending || pendingQuestion !== null}
      draftValue={draft}
      onDraftChange={setDraft}
      onSubmit={ask}
      onSuggestedQuestion={ask}
      onBirthSubmit={submitBirth}
      birthPending={isPending}
      birthError={birthError}
    />
  );
}
