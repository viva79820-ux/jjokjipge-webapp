import { cache, Suspense } from "react";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { ChatRoomClient } from "@/components/ai-saju/chat/chat-room-client";
import { getSajuCharacterNames } from "@/lib/ai-saju/character-names";
import { isSajuChatCharacterKey } from "@/lib/ai-saju/chat/character-key";
import { loadChatRoom } from "@/lib/ai-saju/chat/service";
import { isAiSajuChatEnabled, isAiSajuEnabled } from "@/lib/ai-saju/feature";
import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";

const robots = { index: false, follow: false } satisfies Metadata["robots"];

const loadCharacterNames = cache(getSajuCharacterNames);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ character: string }>;
}): Promise<Metadata> {
  await connection();
  if (!isAiSajuEnabled()) {
    return { title: `AI 사주 | ${siteConfig.name}`, robots };
  }
  if (!isAiSajuChatEnabled()) {
    return { title: `AI 사주 대화 | ${siteConfig.name}`, robots };
  }
  const key = (await params).character;
  if (!isSajuChatCharacterKey(key)) notFound();
  const names = await loadCharacterNames();
  return {
    title: `${names[key]} 대화 | ${siteConfig.name}`,
    robots,
  };
}

async function ChatRoute({
  params,
}: {
  params: Promise<{ character: string }>;
}) {
  await connection();
  if (!isAiSajuEnabled()) redirect("/ai-saju");
  if (!isAiSajuChatEnabled()) redirect("/ai-saju/chat");
  const key = (await params).character;
  if (!isSajuChatCharacterKey(key)) notFound();
  const [room, names] = await Promise.all([
    loadChatRoom(key),
    loadCharacterNames(),
  ]);
  return <ChatRoomClient key={key} initial={room} characterName={names[key]} />;
}

export default function Page(props: {
  params: Promise<{ character: string }>;
}) {
  if (!isAiSajuEnabled()) redirect("/ai-saju");
  if (!isAiSajuChatEnabled()) redirect("/ai-saju/chat");
  return (
    <Suspense
      fallback={
        <p
          data-pc-wide=""
          className="px-4 py-5 text-body text-muted desk:mx-auto desk:box-border desk:w-full desk:max-w-[720px] desk:self-center desk:px-0!"
        >
          대화를 준비하고 있어요.
        </p>
      }
    >
      <ChatRoute {...props} />
    </Suspense>
  );
}
