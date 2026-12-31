"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronLeft, Lock, Send } from "lucide-react";
import { AiBadge } from "@/components/ai-saju/shell/ai-badge";
import { CharacterAvatar } from "@/components/ai-saju/shell/character-avatar";
import { chatCharacterProfile } from "@/components/ai-saju/chat/character-profile";
import { ChatBirthForm } from "@/components/ai-saju/chat/chat-birth-form";
import type {
  ChatMessageView,
  ChatRoomState,
} from "@/components/ai-saju/chat/types";
import type { SajuInput } from "@/lib/saju/types";
import type {
  ChatFreeLimitAlert,
  ChatRoomData,
} from "@/lib/ai-saju/chat/service";
import type { SajuChatCharacterKey } from "@/lib/ai-saju/chat/character-key";

export type ChatAlert =
  | "thread_unavailable"
  | "need_login"
  | "free_used"
  | ChatFreeLimitAlert
  | "monthly_limit"
  | "pass_empty"
  | "in_progress"
  | "released"
  | "answer_check_timeout"
  | "ai_failed"
  | "invalid"
  | "disabled";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

const passButtonClass = `inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-brand px-5 text-body font-extrabold text-on-brand disabled:cursor-not-allowed disabled:bg-border disabled:text-muted disabled:opacity-100 ${focus}`;

type PassPurchase = {
  start: () => void;
  pending: boolean;
  message: string | null;
};

const passValidityCopy =
  "결제 확인 후 발급되며, 발급일부터 14일 동안 질문 10개를 쓸 수 있어요.";

const refundCopy =
  "14일 안에 사용한 질문이 없으면 전액, 일부 사용했다면 청약철회 기간 안에 답변을 받지 않은 질문 수에 비례해 환불해 드려요.";

const privacyNotice =
  "이름·연락처, 다른 사람의 개인정보나 건강처럼 민감한 내용은 적지 마세요.";

const koreaTime = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function isFinePointer() {
  if (typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

function filled(value: string | undefined) {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : null;
}

function answerDetails(message: ChatMessageView) {
  if (message.role !== "assistant" || message.locked) return [];
  return [message.reason, message.timing, message.advice]
    .map(filled)
    .filter((part): part is string => part !== null);
}

function showsLowPass(state: ChatRoomState, passRemaining: number | undefined) {
  return (
    state === "pass_active" &&
    typeof passRemaining === "number" &&
    passRemaining <= 2
  );
}

function PassButton({ purchase }: { purchase?: PassPurchase }) {
  return (
    <button
      type="button"
      disabled={!purchase || purchase.pending}
      onClick={purchase?.start}
      className={passButtonClass}
    >
      {purchase?.pending ? "결제창 여는 중…" : "상담권 9,900원"}
      {!purchase ? (
        <span className="inline-flex h-6 items-center rounded-full bg-surface px-2 text-fine font-semibold text-muted">
          곧 열려요
        </span>
      ) : null}
    </button>
  );
}

const loginClass = `inline-flex h-12 w-full cursor-pointer items-center justify-center rounded-full bg-brand px-5 text-body font-extrabold text-on-brand ${focus}`;

function LoginLink({ href }: { href: string }) {
  return (
    <Link href={href} className={loginClass}>
      로그인
    </Link>
  );
}

function FollowUpLock({
  isMember,
  loginHref,
  purchase,
}: {
  isMember: boolean;
  loginHref: string;
  purchase?: PassPurchase;
}) {
  return (
    <section className="ml-10 flex flex-col gap-2.5 rounded-card border border-border bg-surface p-3.5">
      <h2 className="text-body font-extrabold">이어서 답변 받기</h2>
      <p className="text-label leading-[21px]">
        왜 그런지, 언제 움직이면 좋은지는 상담권으로 이어서 들을 수 있어요.
      </p>
      {isMember ? (
        <PassButton purchase={purchase} />
      ) : (
        <LoginLink href={loginHref} />
      )}
      <p className="text-caption text-muted">
        {passValidityCopy} {refundCopy}
      </p>
    </section>
  );
}

function ChatAlertCard({
  alert,
  isMember,
  loginHref,
  purchase,
  onReopen,
  sending,
}: {
  alert: ChatAlert;
  isMember: boolean;
  loginHref: string;
  purchase?: PassPurchase;
  onReopen?: () => void;
  sending: boolean;
}) {
  if (alert === "thread_unavailable") {
    return (
      <div className="flex flex-col items-start gap-1">
        <p role="alert" className="text-label text-error">
          이 대화방에 질문을 보낼 수 없어요. 대화방을 다시 열어 주세요.
        </p>
        <button
          type="button"
          onClick={onReopen}
          disabled={sending}
          className={`min-h-11 cursor-pointer rounded-full border border-brand bg-surface px-4 text-label font-bold text-brand disabled:cursor-not-allowed ${focus}`}
        >
          대화방 다시 열기
        </button>
      </div>
    );
  }
  if (alert === "need_login" || (alert === "free_used" && !isMember)) {
    return (
      <section
        role="alert"
        className="flex flex-col gap-2.5 rounded-card border border-border bg-surface p-3.5"
      >
        <p className="text-label leading-[21px]">
          이어지는 답은 회원 로그인 뒤 상담권으로 볼 수 있어요.
        </p>
        <LoginLink href={loginHref} />
      </section>
    );
  }
  if (alert === "free_used") {
    return (
      <section
        role="alert"
        className="flex flex-col gap-2.5 rounded-card border border-border bg-surface p-3.5"
      >
        <p className="text-label leading-[21px]">
          상담권으로 이어서 물어볼 수 있어요.
        </p>
        <PassButton purchase={purchase} />
      </section>
    );
  }
  if (typeof alert === "object" || alert === "monthly_limit") {
    let message =
      "지금은 무료 질문을 잠시 쉬고 있어요. 상담권으로는 바로 물어볼 수 있어요.";
    if (typeof alert === "object") {
      const [hour, minute] = koreaTime
        .format(new Date(alert.retryAt))
        .split(":");
      message = `이 네트워크에서 최근 24시간 무료 질문이 많아요. ${hour}시 ${minute}분부터 다시 쓸 수 있어요.`;
    }
    return (
      <section
        role="alert"
        className="flex flex-col gap-2.5 rounded-card border border-border bg-surface p-3.5"
      >
        <p className="text-label leading-[21px]">{message}</p>
        {isMember ? (
          <PassButton purchase={purchase} />
        ) : (
          <LoginLink href={loginHref} />
        )}
      </section>
    );
  }
  if (alert === "pass_empty") {
    return (
      <section
        role="alert"
        className="flex flex-col gap-2.5 rounded-card border border-border bg-surface p-3.5"
      >
        <p className="text-label leading-[21px]">상담권 질문을 모두 썼어요.</p>
        {isMember ? (
          <PassButton purchase={purchase} />
        ) : (
          <LoginLink href={loginHref} />
        )}
        <Link
          href="/consult"
          className={`inline-flex h-12 w-full cursor-pointer items-center justify-center rounded-full border border-brand bg-surface px-5 text-body font-bold text-brand ${focus}`}
        >
          선생님께 직접 상담
        </Link>
      </section>
    );
  }
  const messages = {
    ai_failed: "답을 만들지 못했어요. 잠시 뒤 다시 물어봐 주세요.",
    invalid: "질문은 1~300자로 적어 주세요.",
    disabled: "지금은 대화를 쓸 수 없어요.",
    in_progress: "답변을 만드는 중이에요.",
    released: "질문권은 차감되지 않았어요. 다시 보내 주세요.",
    answer_check_timeout: "잠시 후 대화를 새로 고쳐 주세요.",
  };
  return (
    <p role="alert" className="text-label text-error">
      {messages[alert]}
    </p>
  );
}

function FreeUsedNotice({
  isMember,
  loginHref,
  purchase,
}: {
  isMember: boolean;
  loginHref: string;
  purchase?: PassPurchase;
}) {
  if (!isMember) {
    return (
      <div className="flex flex-col gap-2.5">
        <p className="text-label leading-[21px]">
          이어지는 답과 질문은 회원 로그인 뒤 상담권으로 볼 수 있어요.
        </p>
        <LoginLink href={loginHref} />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2.5">
      <p className="text-label leading-[21px]">
        상담권으로 이어서 물어볼 수 있어요.
      </p>
      <PassButton purchase={purchase} />
    </div>
  );
}

function PassEmpty({
  purchase,
  isMember,
  loginHref,
}: {
  purchase?: PassPurchase;
  isMember: boolean;
  loginHref: string;
}) {
  return (
    <section className="flex flex-col gap-2.5 rounded-card border border-border bg-surface p-3.5">
      <h2 className="text-body font-extrabold">상담권이 끝났어요</h2>
      <p className="text-label leading-[21px]">{passValidityCopy}</p>
      {isMember ? (
        <PassButton purchase={purchase} />
      ) : (
        <LoginLink href={loginHref} />
      )}
      <Link
        href="/consult"
        className={`inline-flex h-12 w-full cursor-pointer items-center justify-center rounded-full border border-brand bg-surface px-5 text-body font-bold text-brand ${focus}`}
      >
        선생님께 직접 상담
      </Link>
      <p className="text-caption text-muted">{refundCopy}</p>
    </section>
  );
}

export function ChatRoom({
  character,
  characterName,
  messages,
  state,
  suggestedQuestions,
  passRemaining,
  passRefundStatus,
  isMember = true,
  alert = null,
  pendingQuestion = null,
  checkingAnswer = false,
  sending = false,
  inputDisabled = false,
  draftValue,
  onDraftChange,
  onSubmit,
  onSuggestedQuestion,
  purchase: passPurchase,
  onBirthSubmit,
  onReopen,
  birthPending = false,
  birthError = null,
  readOnly = false,
}: {
  character: SajuChatCharacterKey;
  characterName: string;
  messages: ChatMessageView[];
  state: ChatRoomState;
  suggestedQuestions: readonly string[];
  passRemaining?: number;
  passRefundStatus?: ChatRoomData["passRefundStatus"];
  isMember?: boolean;
  alert?: ChatAlert | null;
  pendingQuestion?: string | null;
  checkingAnswer?: boolean;
  sending?: boolean;
  inputDisabled?: boolean;
  draftValue?: string;
  onDraftChange?: (value: string) => void;
  onSubmit?: (text: string) => void;
  onSuggestedQuestion?: (question: string) => void;
  purchase?: PassPurchase;
  onBirthSubmit?: (gender: "female" | "male", birth: SajuInput) => void;
  onReopen?: () => void;
  birthPending?: boolean;
  birthError?: string | null;
  readOnly?: boolean;
}) {
  const profile = chatCharacterProfile(character);
  const messageAvatar = (
    <CharacterAvatar
      characterKey={character}
      characterName={characterName}
      size={32}
    />
  );
  const [storedDraft, setStoredDraft] = useState("");
  const draft = draftValue ?? storedDraft;
  const shellRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const [composerFocused, setComposerFocused] = useState(false);
  const loginHref = `/login?next=/ai-saju/chat/${character}`;
  const backHref = readOnly ? "/ai-saju/chat/history" : "/ai-saju/chat";
  const backLabel = readOnly ? "대화 목록" : "뒤로";
  const purchase = isMember && !readOnly ? passPurchase : undefined;
  const enteringBirth = state === "need_birth" && !readOnly;
  const pinned = !readOnly && !enteringBirth;
  const asking =
    !readOnly &&
    (state === "ready" || state === "pass_active") &&
    alert !== "thread_unavailable" &&
    !inputDisabled &&
    !sending;
  const showGreeting =
    state === "ready" && messages.length === 0 && !pendingQuestion;
  const showSuggestions =
    !readOnly &&
    state === "ready" &&
    messages.length === 0 &&
    suggestedQuestions.length > 0;
  const lockedAnswer = messages.some((message) => message.locked);
  const lowPass = showsLowPass(state, passRemaining);
  let lastOpenAnswerId: string | null = null;
  for (const message of messages) {
    if (message.role === "assistant" && !message.locked) {
      lastOpenAnswerId = message.id;
    }
  }

  function updateDraft(value: string) {
    onDraftChange?.(value);
    if (draftValue === undefined) setStoredDraft(value);
  }

  function send(text: string) {
    if (!asking || !onSubmit || !text.trim()) return;
    onSubmit(text);
  }

  function askSuggestion(question: string) {
    if (onSuggestedQuestion) {
      onSuggestedQuestion(question);
      return;
    }
    send(question);
  }

  useEffect(() => {
    if (!pinned) return;
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = previous;
    };
  }, [pinned]);

  useEffect(() => {
    const deskQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia(
            "(hover: hover) and (pointer: fine) and (min-width: 1024px)",
          )
        : null;
    if (!pinned || (!composerFocused && !deskQuery?.matches)) return;
    const shell = shellRef.current;
    const list = listRef.current;
    const viewport = window.visualViewport;
    // 아이폰은 입력 초점으로 문서를 밀어 머리말이 화면 밖으로 나간다.
    // 그 높이만큼 다시 띄우면 빈 띠가 남으므로, 보이는 화면만 채우고 스크롤은 되돌린다.
    // desk 고정 열은 PC 헤더 72px와 하위 탭 52px 아래를 채운다.
    const pinList = () => {
      if (list) list.scrollTop = list.scrollHeight;
    };
    const place = () => {
      if (!shell) return;
      const desk = deskQuery?.matches ?? false;
      if (!composerFocused && !desk) return;
      const scrolling = document.scrollingElement ?? document.documentElement;
      if (!desk && scrolling.scrollTop !== 0) scrolling.scrollTop = 0;
      const deskChrome = desk ? 72 + 52 : 0;
      const top = (viewport?.offsetTop ?? 0) + deskChrome;
      const height = (viewport?.height ?? window.innerHeight) - deskChrome;
      const nextTop = `${top}px`;
      const nextHeight = `${Math.max(0, height)}px`;
      const resized =
        shell.style.top !== nextTop || shell.style.height !== nextHeight;
      shell.style.top = nextTop;
      shell.style.height = nextHeight;
      if (resized && !desk) pinList();
    };
    const onDesk = () => {
      if (!composerFocused && !deskQuery?.matches) {
        if (shell) {
          shell.style.top = "";
          shell.style.height = "";
        }
        return;
      }
      place();
    };
    place();
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    window.addEventListener("scroll", place);
    deskQuery?.addEventListener("change", onDesk);
    return () => {
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
      window.removeEventListener("scroll", place);
      deskQuery?.removeEventListener("change", onDesk);
      if (shell) {
        shell.style.top = "";
        shell.style.height = "";
      }
      pinList();
      requestAnimationFrame(pinList);
    };
  }, [composerFocused, pinned]);

  useEffect(() => {
    if (enteringBirth) return;
    bottomRef.current?.scrollIntoView({ block: "end" });
    if (pinned && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [enteringBirth, messages, pendingQuestion, pinned]);

  return (
    <div
      ref={shellRef}
      data-ai-saju-chat="room"
      data-pc-wide=""
      data-chat-pinned={pinned ? "" : undefined}
      data-chat-state={state}
      className={
        pinned
          ? "fixed top-[var(--spacing-site-header)] left-1/2 z-10 flex h-[calc(100dvh-var(--spacing-site-header)-4.5rem-env(safe-area-inset-bottom))] w-full max-w-app -translate-x-1/2 flex-col overflow-hidden bg-background break-keep pc:max-w-pc desk:top-[calc(72px+52px)] desk:right-0! desk:left-0! desk:h-[calc(100dvh-72px-52px)] desk:w-auto! desk:max-w-none! desk:translate-x-0!"
          : "flex min-h-[calc(100dvh-var(--spacing-site-header)-7rem-env(safe-area-inset-bottom))] flex-col break-keep desk:w-full desk:max-w-none!"
      }
    >
      <header
        className={`flex min-h-16 items-center gap-2 border-b border-border bg-surface px-2 py-2 desk:px-0 ${pinned ? "shrink-0" : enteringBirth ? "" : "sticky top-[var(--spacing-site-header)] z-20"}`}
      >
        <div className="contents desk:mx-auto desk:flex desk:w-full desk:max-w-[720px] desk:items-center desk:gap-2">
          <Link
            href={backHref}
            aria-label={backLabel}
            className={`flex size-11 shrink-0 cursor-pointer items-center justify-center text-foreground ${focus}`}
          >
            <ChevronLeft size={24} aria-hidden="true" />
          </Link>
          <CharacterAvatar
            characterKey={character}
            characterName={characterName}
            size={40}
            priority
          />
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-subtitle font-extrabold">
              <span className="min-w-0 wrap-anywhere">{characterName}</span>
              <AiBadge />
            </p>
            <p className="text-caption text-muted">AI가 만든 가상 상담사</p>
          </div>
        </div>
      </header>
      <div
        ref={listRef}
        className={
          pinned
            ? "flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-4 pt-4 pb-6 @3xl/app:px-6 desk:mx-auto desk:box-border desk:w-full desk:max-w-[720px] desk:self-center desk:px-0!"
            : "flex flex-1 flex-col gap-3 px-4 py-4 @3xl/app:px-6 desk:mx-auto desk:box-border desk:w-full desk:max-w-[720px] desk:self-center desk:px-0!"
        }
      >
        {pinned ? (
          <p className="text-caption text-muted">{privacyNotice}</p>
        ) : null}
        {state === "ready" ? (
          <p className="self-center rounded-full border border-halo bg-halo px-3 py-1.5 text-center text-fine font-bold text-foreground">
            상담사마다 첫 질문 1회 무료 · 이어지는 답은 상담권이 필요해요
          </p>
        ) : null}
        {enteringBirth ? (
          <section aria-label="사주 정보 입력">
            <ChatBirthForm
              onSubmit={onBirthSubmit}
              pending={birthPending}
              error={birthError}
            />
          </section>
        ) : null}
        {state === "pass_active" && typeof passRemaining === "number" ? (
          <p className="text-caption font-bold text-brand-deep">
            남은 질문 {passRemaining}개
          </p>
        ) : passRefundStatus ? (
          <div className="space-y-1">
            <p className="text-caption font-bold text-brand-deep">
              남은 질문 0개
            </p>
            <p className="text-caption text-muted">
              {passRefundStatus === "refund_pending"
                ? "환불을 처리하고 있어요"
                : "남은 질문은 환불되었어요"}
            </p>
          </div>
        ) : null}
        {lowPass ? (
          <p
            role="status"
            className="rounded-card border border-halo bg-halo px-4 py-3 text-caption font-bold"
          >
            남은 질문이 {passRemaining}개예요
          </p>
        ) : null}
        {showGreeting ? (
          <div className="flex items-start gap-2">
            {messageAvatar}
            <p className="max-w-[84%] rounded-[4px_18px_18px_18px] border border-border bg-surface px-3.5 py-2.5 text-body">
              {profile.voice}
            </p>
          </div>
        ) : null}
        {showSuggestions ? (
          <div className="flex flex-col gap-2">
            <p className="text-caption font-extrabold text-brand-deep">
              {onSuggestedQuestion
                ? "추천 질문"
                : "추천 질문 · 누르면 입력창에 들어가요"}
            </p>
            <div className="flex flex-wrap gap-2">
              {suggestedQuestions.map((question) => (
                <button
                  key={question}
                  type="button"
                  disabled={!asking}
                  onClick={() => {
                    if (onSuggestedQuestion) {
                      onSuggestedQuestion(question);
                      return;
                    }
                    updateDraft(question);
                  }}
                  className={`inline-flex min-h-11 cursor-pointer items-center rounded-full border border-brand bg-surface px-3.5 text-label font-bold text-brand-deep disabled:cursor-not-allowed disabled:border-brand disabled:bg-surface disabled:text-brand-deep disabled:opacity-100 ${focus}`}
                >
                  {question}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <Messages
          avatar={messageAvatar}
          messages={messages}
          isMember={isMember}
          loginHref={loginHref}
          purchase={purchase}
          asking={asking}
          readOnly={readOnly}
          onAskSuggestion={askSuggestion}
          lastOpenAnswerId={lastOpenAnswerId}
          pendingQuestion={pendingQuestion}
        />
        {pendingQuestion ? (
          <PendingExchange
            avatar={messageAvatar}
            question={pendingQuestion}
            checkingAnswer={checkingAnswer}
          />
        ) : null}
        {state === "free_used" && !lockedAnswer ? (
          <FollowUpLock
            isMember={isMember}
            loginHref={loginHref}
            purchase={purchase}
          />
        ) : null}
        {state === "pass_empty" ? (
          <PassEmpty
            purchase={purchase}
            isMember={isMember}
            loginHref={loginHref}
          />
        ) : null}
        {alert ? (
          <ChatAlertCard
            alert={alert}
            isMember={isMember}
            loginHref={loginHref}
            purchase={purchase}
            onReopen={onReopen}
            sending={sending}
          />
        ) : null}
        <p className="mt-auto pt-2 text-center text-label text-muted">
          AI가 만든 참고용 답변이며 전화상담을 대체하지 않습니다.
        </p>
        <div ref={bottomRef} />
      </div>
      {!readOnly && !enteringBirth ? (
        <Composer
          state={state}
          draft={draft}
          asking={asking}
          inputDisabled={inputDisabled}
          isMember={isMember}
          loginHref={loginHref}
          purchase={purchase}
          onDraft={updateDraft}
          onSend={send}
          onFocusChange={setComposerFocused}
        />
      ) : null}
    </div>
  );
}

function Messages({
  avatar,
  messages,
  isMember,
  loginHref,
  purchase,
  asking,
  readOnly,
  onAskSuggestion,
  lastOpenAnswerId,
  pendingQuestion,
}: {
  avatar: ReactNode;
  messages: ChatMessageView[];
  isMember: boolean;
  loginHref: string;
  purchase?: PassPurchase;
  asking: boolean;
  readOnly: boolean;
  onAskSuggestion: (question: string) => void;
  lastOpenAnswerId: string | null;
  pendingQuestion: string | null;
}) {
  return (
    <>
      {messages.map((message) => (
        <MessageBubble
          key={message.id}
          avatar={avatar}
          message={message}
          isMember={isMember}
          loginHref={loginHref}
          purchase={purchase}
          asking={asking}
          readOnly={readOnly}
          onAskSuggestion={onAskSuggestion}
          isLastAnswer={message.id === lastOpenAnswerId}
          pendingQuestion={pendingQuestion}
        />
      ))}
    </>
  );
}

function PendingExchange({
  avatar,
  question,
  checkingAnswer,
}: {
  avatar: ReactNode;
  question: string;
  checkingAnswer: boolean;
}) {
  return (
    <>
      <p className="max-w-[76%] self-end rounded-[18px_18px_4px_18px] bg-brand px-3.5 py-2.5 text-body text-on-brand">
        {question}
      </p>
      <div className="flex items-start gap-2">
        {avatar}
        <p
          role="status"
          className="max-w-[84%] rounded-[4px_18px_18px_18px] border border-border bg-surface px-3.5 py-2.5 text-body text-muted"
        >
          {checkingAnswer ? "답변을 만드는 중이에요." : "생각하는 중…"}
        </p>
      </div>
    </>
  );
}

function MessageBubble({
  avatar,
  message,
  isMember,
  loginHref,
  purchase,
  asking,
  readOnly,
  onAskSuggestion,
  isLastAnswer,
  pendingQuestion,
}: {
  avatar: ReactNode;
  message: ChatMessageView;
  isMember: boolean;
  loginHref: string;
  purchase?: PassPurchase;
  asking: boolean;
  readOnly: boolean;
  onAskSuggestion: (question: string) => void;
  isLastAnswer: boolean;
  pendingQuestion: string | null;
}) {
  if (message.role === "user") {
    const text = filled(message.text);
    if (!text) return null;
    return (
      <p className="max-w-[76%] self-end rounded-[18px_18px_4px_18px] bg-brand px-3.5 py-2.5 text-body wrap-anywhere text-on-brand">
        {text}
      </p>
    );
  }
  if (message.locked) {
    const conclusion = filled(message.conclusion);
    return (
      <div className="flex flex-col gap-3">
        {conclusion ? (
          <div className="flex items-start gap-2">
            {avatar}
            <div className="flex min-w-0 max-w-[84%] flex-col gap-1">
              <span className="text-fine font-extrabold text-brand">
                무료 답변 · 한 줄
              </span>
              <p className="rounded-[4px_18px_18px_18px] border border-border bg-surface px-3.5 py-2.5 text-body font-extrabold">
                {conclusion}
              </p>
            </div>
          </div>
        ) : null}
        <FollowUpLock
          isMember={isMember}
          loginHref={loginHref}
          purchase={purchase}
        />
      </div>
    );
  }
  const conclusion = filled(message.conclusion);
  const details = answerDetails(message);
  const plain = filled(message.text);
  const suggestions = (message.suggestedQuestions ?? []).filter(
    (item) => item.trim().length > 0,
  );
  const showConsult = isLastAnswer && !pendingQuestion;
  if (
    !conclusion &&
    details.length === 0 &&
    !plain &&
    suggestions.length === 0 &&
    !showConsult
  ) {
    return null;
  }
  return (
    <div className="flex flex-col gap-2">
      {conclusion || details.length > 0 || plain ? (
        <div className="flex items-start gap-2">
          {avatar}
          <div className="min-w-0 max-w-[84%] rounded-[4px_18px_18px_18px] border border-border bg-surface px-3.5 py-2.5 text-body">
            {conclusion ? <p className="font-extrabold">{conclusion}</p> : null}
            {details.map((part, index) => (
              <p key={`${index}-${part}`} className="mt-2">
                {part}
              </p>
            ))}
            {plain ? (
              <p
                className={
                  conclusion || details.length > 0 ? "mt-2" : undefined
                }
              >
                {plain}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
      {suggestions.length > 0 ? (
        readOnly ? (
          <ul className="ml-10 flex flex-wrap gap-2">
            {suggestions.map((question) => (
              <li
                key={question}
                className="inline-flex min-h-6 items-center rounded-full bg-brand-soft px-2.5 text-fine font-semibold text-brand-deep"
              >
                {question}
              </li>
            ))}
          </ul>
        ) : (
          <div className="ml-10 flex flex-wrap gap-2">
            {suggestions.map((question) => (
              <button
                key={question}
                type="button"
                disabled={!asking}
                onClick={() => onAskSuggestion(question)}
                className={`inline-flex min-h-11 items-center px-3.5 text-label font-bold rounded-full border border-brand bg-surface text-brand-deep cursor-pointer disabled:cursor-not-allowed disabled:border-border disabled:text-muted disabled:opacity-100 ${focus}`}
              >
                {question}
              </button>
            ))}
          </div>
        )
      ) : null}
      {showConsult ? (
        <div className="ml-10 flex flex-wrap items-center gap-2">
          <p className="w-max max-w-full text-caption text-muted">
            더 자세한 상담을 원하시면 전문 선생님과 직접 이야기해 보세요.
          </p>
          <Link
            href="/consult"
            className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center rounded-full border border-brand bg-surface px-3.5 text-label font-bold text-brand-deep ${focus}`}
          >
            전화상담 보기
          </Link>
        </div>
      ) : null}
    </div>
  );
}

function Composer({
  state,
  draft,
  asking,
  inputDisabled,
  isMember,
  loginHref,
  purchase,
  onDraft,
  onSend,
  onFocusChange,
}: {
  state: ChatRoomState;
  draft: string;
  asking: boolean;
  inputDisabled: boolean;
  isMember: boolean;
  loginHref: string;
  purchase?: PassPurchase;
  onDraft: (value: string) => void;
  onSend: (text: string) => void;
  onFocusChange: (focused: boolean) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const placeholder = inputDisabled ? "대화 준비 중" : "질문을 입력해 주세요";
  const showCount = draft.length >= 250;

  return (
    <div
      data-chat-composer=""
      className="shrink-0 border-t border-border bg-surface px-4 pt-3 pb-3 desk:px-0"
    >
      <div className="contents desk:mx-auto desk:flex desk:w-full desk:max-w-[720px] desk:flex-col">
        {purchase?.message ? (
          <p role="status" className="mb-2 text-label text-muted">
            {purchase.message}
          </p>
        ) : null}
        {state === "free_used" ? (
          <FreeUsedNotice
            isMember={isMember}
            loginHref={loginHref}
            purchase={purchase}
          />
        ) : state === "pass_empty" ? (
          <p className="flex h-12 items-center gap-2 rounded-full border border-border bg-background px-4 text-label text-muted">
            <Lock size={16} aria-hidden="true" className="shrink-0" />
            이어지는 질문은 상담권으로 보낼 수 있어요
          </p>
        ) : (
          <form
            className="flex flex-col gap-1.5"
            onSubmit={(event) => {
              event.preventDefault();
              onSend(draft);
              if (!isFinePointer()) inputRef.current?.blur();
            }}
          >
            <div className="flex gap-2">
              <input
                ref={inputRef}
                aria-label="질문 입력"
                value={draft}
                disabled={!asking}
                placeholder={placeholder}
                onFocus={() => {
                  if (!isFinePointer()) onFocusChange(true);
                }}
                onBlur={() => onFocusChange(false)}
                onChange={(event) => onDraft(event.target.value)}
                className={`h-12 min-w-0 flex-1 rounded-full border bg-surface px-4 text-body text-foreground placeholder:text-muted disabled:bg-background disabled:text-muted disabled:opacity-100 ${asking && draft.trim().length > 0 ? "border-brand" : "border-border"}`}
              />
              <button
                type="submit"
                aria-label="보내기"
                disabled={!asking || draft.trim().length === 0}
                onMouseDown={(event) => {
                  if (!isFinePointer()) event.preventDefault();
                }}
                className={`flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-full bg-brand text-on-brand disabled:cursor-not-allowed disabled:bg-border disabled:text-muted ${focus}`}
              >
                <Send size={20} aria-hidden="true" />
              </button>
            </div>
            {showCount && (state === "ready" || state === "pass_active") ? (
              <p
                className={`px-2 text-right text-caption ${draft.length > 300 ? "text-error" : "text-muted"}`}
              >
                {draft.length}/300
              </p>
            ) : null}
          </form>
        )}
      </div>
    </div>
  );
}
