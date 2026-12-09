import type { ReactNode } from "react";
import Link from "next/link";
import { ChatRoom } from "@/components/ai-saju/chat/chat-room";
import type {
  ChatMessageView,
  ChatRoomState,
} from "@/components/ai-saju/chat/types";
import type { SajuCharacterKey } from "@/lib/ai-saju/character-names";
import type { SajuChatCharacterKey } from "@/lib/ai-saju/chat/character-key";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

const seoulTime = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "long",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export type ChatHistoryListItem = {
  id: string;
  characterKey: SajuChatCharacterKey;
  createdAt: string;
  lastUsedAt: string;
};

export type ChatHistoryRoomView = {
  characterKey: SajuChatCharacterKey;
  state: ChatRoomState;
  messages: ChatMessageView[];
  passRemaining: number | null;
  isMember: boolean;
};

type ChatHistoryViewProps =
  | { kind: "unavailable" }
  | { kind: "error" }
  | { kind: "none" }
  | { kind: "missing" }
  | {
      kind: "list";
      reader: "member" | "guest";
      items: ChatHistoryListItem[];
      characterNames: Record<SajuCharacterKey, string>;
      page: number;
      hasNext: boolean;
    }
  | {
      kind: "room";
      threadId: string;
      page: number;
      hasNext: boolean;
      room: ChatHistoryRoomView;
      characterName: string;
    };

const pagerClass = `inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border border-brand bg-surface px-4 text-label font-bold text-brand ${focus}`;

function listPageHref(page: number) {
  if (page <= 1) return "/ai-saju/chat/history";
  return `/ai-saju/chat/history?page=${page}`;
}

function roomPageHref(threadId: string, page: number) {
  const params = new URLSearchParams({ thread: threadId });
  if (page > 1) params.set("page", String(page));
  return `/ai-saju/chat/history?${params.toString()}`;
}

function HistoryPager({
  label,
  page,
  hasNext,
  hrefFor,
}: {
  label: string;
  page: number;
  hasNext: boolean;
  hrefFor: (page: number) => string;
}) {
  if (!Number.isInteger(page) || page < 1 || (page <= 1 && !hasNext)) {
    return null;
  }
  return (
    <nav aria-label={label} className="flex flex-wrap items-center gap-2">
      {page > 1 ? (
        <Link href={hrefFor(page - 1)} className={pagerClass}>
          이전
        </Link>
      ) : null}
      {hasNext ? (
        <Link href={hrefFor(page + 1)} className={pagerClass}>
          다음
        </Link>
      ) : null}
    </nav>
  );
}

function formatHistoryTime(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return seoulTime.format(date);
}

function HistoryFrame({ children }: { children: ReactNode }) {
  return (
    <div
      data-ai-saju-panel="chat-history"
      className="flex flex-col gap-3.5 px-4 py-5 break-keep @3xl/app:px-6"
    >
      {children}
    </div>
  );
}

function CounselorLink() {
  return (
    <Link
      href="/ai-saju/chat"
      className={`inline-flex min-h-11 cursor-pointer items-center self-start text-label font-bold text-brand ${focus}`}
    >
      상담사 고르기
    </Link>
  );
}

function PassHistoryLink() {
  return (
    <Link
      href="/ai-saju/chat/history/passes"
      prefetch={false}
      className={`self-start ${pagerClass}`}
    >
      내 상담권
    </Link>
  );
}

function HistoryNotice({ children }: { children: string }) {
  return (
    <p className="rounded-card border border-border bg-surface px-3.5 py-3 text-body">
      {children}
    </p>
  );
}

export function ChatHistoryView(props: ChatHistoryViewProps) {
  if (props.kind === "room") {
    return (
      <>
        <ChatRoom
          character={props.room.characterKey}
          characterName={props.characterName}
          messages={props.room.messages}
          state={props.room.state}
          suggestedQuestions={[]}
          passRemaining={props.room.passRemaining ?? undefined}
          isMember={props.room.isMember}
          readOnly
        />
        {props.page > 1 || props.hasNext ? (
          <div className="px-4 pb-5 @3xl/app:px-6">
            <HistoryPager
              label="메시지 페이지"
              page={props.page}
              hasNext={props.hasNext}
              hrefFor={(page) => roomPageHref(props.threadId, page)}
            />
          </div>
        ) : null}
      </>
    );
  }

  if (props.kind === "unavailable") {
    return (
      <HistoryFrame>
        <h1 className="text-display font-extrabold">이전 대화</h1>
        <HistoryNotice>
          로그인 상태를 확인하지 못했어요. 잠시 뒤 다시 열어 주세요.
        </HistoryNotice>
        <CounselorLink />
      </HistoryFrame>
    );
  }

  if (props.kind === "error") {
    return (
      <HistoryFrame>
        <h1 className="text-display font-extrabold">이전 대화</h1>
        <HistoryNotice>
          대화를 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.
        </HistoryNotice>
        <CounselorLink />
      </HistoryFrame>
    );
  }

  if (props.kind === "none") {
    return (
      <HistoryFrame>
        <h1 className="text-display font-extrabold">이전 대화</h1>
        <PassHistoryLink />
        <HistoryNotice>이 브라우저에서 이용한 대화가 없어요.</HistoryNotice>
        <CounselorLink />
      </HistoryFrame>
    );
  }

  if (props.kind === "missing") {
    return (
      <HistoryFrame>
        <h1 className="text-display font-extrabold">이전 대화</h1>
        <HistoryNotice>이 대화를 찾을 수 없어요.</HistoryNotice>
        <Link
          href="/ai-saju/chat/history"
          className={`inline-flex min-h-11 cursor-pointer items-center self-start text-label font-bold text-brand ${focus}`}
        >
          대화 목록
        </Link>
      </HistoryFrame>
    );
  }

  return (
    <HistoryFrame>
      <h1 className="text-display font-extrabold">이전 대화</h1>
      <PassHistoryLink />
      <p className="text-caption text-muted">
        {props.reader === "member"
          ? "로그인한 계정의 대화예요."
          : "이 브라우저에서 이용한 대화예요."}
      </p>
      {props.items.length === 0 ? (
        <HistoryNotice>저장된 대화가 없어요.</HistoryNotice>
      ) : (
        <ul className="flex flex-col gap-2">
          {props.items.map((item) => {
            const when = formatHistoryTime(item.lastUsedAt);
            return (
              <li key={item.id}>
                <Link
                  href={`/ai-saju/chat/history?thread=${item.id}`}
                  className={`flex min-h-11 cursor-pointer flex-col justify-center gap-0.5 rounded-card border border-border bg-surface px-3.5 py-3 ${focus}`}
                >
                  <span className="text-subtitle font-bold wrap-anywhere">
                    {props.characterNames[item.characterKey]}
                  </span>
                  {when ? (
                    <span className="text-caption text-muted">{when}</span>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <HistoryPager
        label="대화 목록 페이지"
        page={props.page}
        hasNext={props.hasNext}
        hrefFor={listPageHref}
      />
      <CounselorLink />
    </HistoryFrame>
  );
}
