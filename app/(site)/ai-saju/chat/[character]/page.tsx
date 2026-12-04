import { Suspense } from "react";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { ChatRoom } from "@/components/ai-saju/chat/chat-room";
import {
  aiSajuCharacterByKey,
  isAiSajuCharacterKey,
} from "@/components/ai-saju/shell/characters";
import { isAiSajuEnabled } from "@/lib/ai-saju/feature";
import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";

// 시안 B의 추천 질문. 상담사별 문장은 아직 없는 화면이라 네 줄을 그대로 넘긴다.
const suggestedQuestions = [
  "올해 이직해도 될까요?",
  "올해 재물운은 어때요?",
  "가을에 움직여도 될까요?",
  "제 귀인은 누구예요?",
];

export async function generateMetadata({
  params,
}: {
  params: Promise<{ character: string }>;
}): Promise<Metadata> {
  await connection();
  if (!isAiSajuEnabled()) return { title: `AI 사주 | ${siteConfig.name}` };
  const key = (await params).character;
  if (!isAiSajuCharacterKey(key)) notFound();
  return {
    title: `${aiSajuCharacterByKey[key].name} 대화 | ${siteConfig.name}`,
  };
}

async function ChatRoute({
  params,
}: {
  params: Promise<{ character: string }>;
}) {
  await connection();
  if (!isAiSajuEnabled()) redirect("/ai-saju");
  const key = (await params).character;
  if (!isAiSajuCharacterKey(key)) notFound();
  return (
    <ChatRoom
      character={key}
      messages={[]}
      state="ready"
      suggestedQuestions={suggestedQuestions}
      inputDisabled
    />
  );
}

export default function Page(props: {
  params: Promise<{ character: string }>;
}) {
  if (!isAiSajuEnabled()) redirect("/ai-saju");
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
