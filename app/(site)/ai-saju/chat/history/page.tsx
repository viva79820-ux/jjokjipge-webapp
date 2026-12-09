import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { ChatHistoryView } from "@/components/ai-saju/chat/chat-history-view";
import { getSajuCharacterNames } from "@/lib/ai-saju/character-names";
import { isAiSajuChatEnabled, isAiSajuEnabled } from "@/lib/ai-saju/feature";
import {
  loadChatHistory,
  loadChatHistoryRoom,
  type ChatHistoryListResult,
  type ChatHistoryRoomResult,
} from "@/lib/ai-saju/chat/service";
import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: `이전 대화 | ${siteConfig.name}`,
  robots: { index: false, follow: false },
};

type HistorySearch = {
  thread?: string | string[];
  page?: string | string[];
};

function requestedThread(search: HistorySearch) {
  const value = Array.isArray(search.thread) ? search.thread[0] : search.thread;
  if (typeof value !== "string") return null;
  const id = value.trim();
  return id.length > 0 ? id : null;
}

function requestedPage(search: HistorySearch) {
  const value = Array.isArray(search.page) ? search.page[0] : search.page;
  if (value == null || value === "") return 1;
  if (!/^[1-9]\d{0,6}$/.test(value)) return null;
  return Number(value);
}

async function listView(result: ChatHistoryListResult) {
  if (!result.ok) {
    return (
      <ChatHistoryView
        kind={result.error === "unavailable" ? "unavailable" : "error"}
      />
    );
  }
  if (result.reader === "none") return <ChatHistoryView kind="none" />;
  const characterNames = await getSajuCharacterNames();
  return (
    <ChatHistoryView
      kind="list"
      reader={result.reader}
      items={result.items}
      characterNames={characterNames}
      page={result.page}
      hasNext={result.hasNext}
    />
  );
}

async function roomView(result: ChatHistoryRoomResult) {
  if (!result.ok) {
    return (
      <ChatHistoryView
        kind={result.error === "unavailable" ? "unavailable" : "error"}
      />
    );
  }
  if (result.reader === "none") return <ChatHistoryView kind="none" />;
  if (!result.room) return <ChatHistoryView kind="missing" />;
  const names = await getSajuCharacterNames();
  return (
    <ChatHistoryView
      kind="room"
      threadId={result.room.threadId}
      page={result.room.page}
      hasNext={result.room.hasNext}
      room={result.room}
      characterName={names[result.room.characterKey]}
    />
  );
}

async function HistoryRoute({
  searchParams,
}: {
  searchParams: Promise<HistorySearch>;
}) {
  await connection();
  if (!isAiSajuEnabled()) redirect("/ai-saju");
  if (!isAiSajuChatEnabled()) redirect("/ai-saju/chat");
  const search = await searchParams;
  const page = requestedPage(search);
  if (page == null) return <ChatHistoryView kind="error" />;
  const thread = requestedThread(search);
  if (thread) return roomView(await loadChatHistoryRoom(thread, page));
  return listView(await loadChatHistory(page));
}

export default function Page(props: { searchParams: Promise<HistorySearch> }) {
  if (!isAiSajuEnabled()) redirect("/ai-saju");
  if (!isAiSajuChatEnabled()) redirect("/ai-saju/chat");
  return (
    <Suspense
      fallback={
        <p className="px-4 py-5 text-body text-muted">
          이전 대화를 준비하고 있어요.
        </p>
      }
    >
      <HistoryRoute {...props} />
    </Suspense>
  );
}
