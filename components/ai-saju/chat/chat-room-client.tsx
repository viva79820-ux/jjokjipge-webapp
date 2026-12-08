"use client";

import { useRef, useState, useTransition } from "react";
import { ChatRoom, type ChatAlert } from "@/components/ai-saju/chat/chat-room";
import {
  reopenChatRoomAction,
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
    const { characterKey, threadId } = room;
    if (!value || inflight.current || alert === "thread_unavailable") return;
    if (!threadId) {
      setDraft(question);
      setAlert("thread_unavailable");
      return;
    }
    inflight.current = true;
    setAlert(null);
    setBirthError(null);
    setDraft("");
    setPendingQuestion(value);
    startTransition(async () => {
      try {
        const result = await sendChatQuestionAction(
          characterKey,
          threadId,
          value,
        );
        if (result.ok) {
          setRoom(result.room);
          return;
        }
        setDraft(question);
        setAlert(result.error);
      } catch {
        setDraft(question);
        setAlert("ai_failed");
      } finally {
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
    <ChatRoom
      character={room.characterKey}
      messages={room.messages}
      state={room.state}
      suggestedQuestions={suggestedQuestions(room.characterKey)}
      passRemaining={room.passRemaining ?? undefined}
      isMember={room.isMember}
      alert={alert}
      onReopen={reopen}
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
