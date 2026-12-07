import Image from "next/image";
import Link from "next/link";
import { Info } from "lucide-react";
import { redirect } from "next/navigation";
import { AiBadge } from "@/components/ai-saju/shell/ai-badge";
import {
  aiSajuCharacters,
  characterImageSrc,
} from "@/components/ai-saju/shell/characters";
import { isAiSajuChatEnabled, isAiSajuEnabled } from "@/lib/ai-saju/feature";
import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

export const metadata: Metadata = {
  title: `AI 사주 대화 | ${siteConfig.name}`,
};

export default function AiSajuChatPage() {
  if (!isAiSajuEnabled()) redirect("/ai-saju");
  const chatOpen = isAiSajuChatEnabled();
  return (
    <div
      data-ai-saju-panel="chat"
      className="flex flex-col gap-3.5 px-4 py-5 @3xl/app:px-6"
    >
      <div className="flex flex-col gap-1.5">
        <p className="text-caption font-extrabold text-brand">
          {chatOpen ? "대화" : "대화 · 1/31 열려요"}
        </p>
        <h1 className="text-display font-extrabold">누구에게 물어볼까요?</h1>
        {chatOpen ? (
          <Link
            href="/ai-saju/chat/history"
            className={`inline-flex min-h-11 cursor-pointer items-center self-start text-label font-bold text-brand ${focus}`}
          >
            이전 대화
          </Link>
        ) : null}
      </div>
      <p className="flex gap-2 rounded-xl bg-brand-soft px-3.5 py-3 text-caption text-brand-deep">
        <Info size={18} aria-hidden="true" className="mt-px shrink-0" />
        <span>
          <strong className="font-bold">AI가 만든 가상 상담사입니다.</strong>{" "}
          사람 선생님이 아니에요.
        </span>
      </p>
      <div className="grid grid-cols-3 gap-2">
        {aiSajuCharacters.map((character) => (
          <article
            key={character.key}
            className="flex min-w-0 flex-col overflow-hidden rounded-card border border-border bg-surface"
          >
            <div className="relative h-[150px] bg-brand-soft">
              <Image
                src={characterImageSrc(character.key, "tall")}
                alt={character.alt}
                fill
                sizes="180px"
                className="object-cover"
                style={{ objectPosition: "center 20%" }}
              />
            </div>
            <div className="flex flex-col items-center gap-1 px-2 pt-2.5 pb-3 text-center">
              <p className="text-label font-extrabold whitespace-nowrap">
                {character.name}
              </p>
              <AiBadge />
              <p className="text-fine text-muted">
                {character.chatTopics[0]}
                <br />
                {character.chatTopics[1]}
              </p>
              {chatOpen ? (
                <Link
                  href={`/ai-saju/chat/${character.key}`}
                  className={`mt-1 inline-flex h-12 w-full cursor-pointer items-center justify-center rounded-full bg-brand text-body font-extrabold text-on-brand ${focus}`}
                >
                  대화하기
                </Link>
              ) : (
                <p className="mt-1 inline-flex h-12 w-full items-center justify-center rounded-full bg-surface-muted text-label font-bold text-muted">
                  1/31 열려요
                </p>
              )}
            </div>
          </article>
        ))}
      </div>
      <section className="flex flex-col gap-1 rounded-card border border-halo bg-halo px-4 py-3.5">
        <p className="text-body font-extrabold">첫 답 한 줄은 무료예요</p>
        <p className="text-caption">
          이어지는 답은 상담권이 필요해요. 9,900원 · 질문 10개 · 결제 후 14일
        </p>
      </section>
      <p className="text-caption text-muted">
        어느 상담사에게나 아무 질문을 해도 돼요. 사주는 내 정보에 저장된 값을
        써요.
      </p>
    </div>
  );
}
