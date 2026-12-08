import { Suspense } from "react";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { chatCharacterProfile } from "@/components/ai-saju/chat/character-profile";
import { ChatRoomClient } from "@/components/ai-saju/chat/chat-room-client";
import { isSajuChatCharacterKey } from "@/lib/ai-saju/chat/character-key";
import { loadChatRoom } from "@/lib/ai-saju/chat/service";
import { isAiSajuChatEnabled, isAiSajuEnabled } from "@/lib/ai-saju/feature";
import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ character: string }>;
}): Promise<Metadata> {
  await connection();
  if (!isAiSajuEnabled()) return { title: `AI 사주 | ${siteConfig.name}` };
  if (!isAiSajuChatEnabled()) {
    return { title: `AI 사주 대화 | ${siteConfig.name}` };
  }
  const key = (await params).character;
  if (!isSajuChatCharacterKey(key)) notFound();
  return {
    title: `${chatCharacterProfile(key).name} 대화 | ${siteConfig.name}`,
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
  const room = await loadChatRoom(key);
  return <ChatRoomClient key={key} initial={room} />;
}

export default function Page(props: {
  params: Promise<{ character: string }>;
}) {
  if (!isAiSajuEnabled()) redirect("/ai-saju");
  if (!isAiSajuChatEnabled()) redirect("/ai-saju/chat");
  return (
    <Suspense
      fallback={
        <p className="px-4 py-5 text-body text-muted">
          대화를 준비하고 있어요.
        </p>
      }
    >
      <ChatRoute {...props} />
    </Suspense>
  );
}
