import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { Info } from "lucide-react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { ChatPassPurchaseEntry } from "@/components/ai-saju/chat/chat-pass-purchase-entry";
import {
  chatRoomPaymentMethod,
  defaultChatPassCharacter,
  usablePassLabel,
} from "@/components/ai-saju/me/me-text";
import { Button } from "@/components/ui/button";
import { introOnlyCharacters } from "@/components/ai-saju/characters/intro-only-characters";
import { AiBadge } from "@/components/ai-saju/shell/ai-badge";
import {
  aiSajuCharacterByKey,
  aiSajuCharacters,
  characterImageSrc,
} from "@/components/ai-saju/shell/characters";
import { getSajuCharacterNames } from "@/lib/ai-saju/character-names";
import {
  CHAT_CHARACTER_KEYS,
  isSajuChatCharacterKey,
  type SajuChatCharacterKey,
} from "@/lib/ai-saju/chat/character-key";
import { loadChatPassHistory } from "@/lib/ai-saju/chat/pass-history";
import { loadChatHistory } from "@/lib/ai-saju/chat/service";
import { isAiSajuChatEnabled, isAiSajuEnabled } from "@/lib/ai-saju/feature";
import { siteConfig } from "@/lib/site-config";
import type { Metadata, ResolvingMetadata } from "next";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

const chatCharacters = [
  ...aiSajuCharacters.map((character) => ({
    ...character,
    portrait: characterImageSrc(character.key, "tall"),
  })),
  ...(
    [
      { key: "cheongnam", ...introOnlyCharacters.cheongnam },
      {
        key: "dosa",
        ...aiSajuCharacterByKey.dosa,
        portrait: characterImageSrc("dosa", "tall"),
      },
      { key: "dasibom", ...introOnlyCharacters.dasibom },
    ] as const
  ).map(({ key, portrait, fieldTags }) => ({
    key,
    portrait,
    chatTopics: [
      fieldTags.slice(0, 2).join("·"),
      fieldTags.slice(2, 4).join("·"),
    ],
  })),
];

export async function generateMetadata(
  _props: unknown,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  const title = `AI 사주 대화 | ${siteConfig.name}`;
  const description = "누구에게 물어볼까요? AI가 만든 가상 상담사입니다.";
  const url = "/ai-saju/chat";
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { ...(await parent).openGraph, title, description, url },
    ...(!isAiSajuChatEnabled() && {
      robots: { index: false, follow: false },
    }),
  };
}

async function recentMemberCharacter() {
  const history = await loadChatHistory(1);
  if (!history.ok || history.reader !== "member") return null;
  return history.items[0]?.characterKey ?? null;
}

function pickedCharacter(recent: string | null): SajuChatCharacterKey {
  const picked = defaultChatPassCharacter(recent, CHAT_CHARACTER_KEYS);
  if (isSajuChatCharacterKey(picked)) return picked;
  return CHAT_CHARACTER_KEYS[0];
}

function ChatCardName({ name }: { name: string }) {
  const open = name.indexOf("(");
  const parts = open > 0 ? [name.slice(0, open), name.slice(open)] : [name];
  return parts.map((part) => (
    <span
      key={part}
      className="max-w-full wrap-anywhere [min-width:min(100%,max-content)]"
    >
      {part}
    </span>
  ));
}

async function ChatPassBanner({
  characterNames,
}: {
  characterNames: Awaited<ReturnType<typeof getSajuCharacterNames>>;
}) {
  await connection();
  const passes = await loadChatPassHistory();
  const recent = passes.kind === "list" ? await recentMemberCharacter() : null;
  const passEntry =
    passes.kind === "login"
      ? {
          isMember: false as const,
          passLabel: null,
          characterKey: CHAT_CHARACTER_KEYS[0],
        }
      : passes.kind === "list"
        ? {
            isMember: true as const,
            passLabel: usablePassLabel(passes.items),
            characterKey: pickedCharacter(recent),
          }
        : null;
  if (!passEntry) return null;
  return (
    <ChatPassPurchaseEntry
      placement="banner"
      isMember={passEntry.isMember}
      paymentMethod={chatRoomPaymentMethod}
      chatEnabled
      passLabel={passEntry.passLabel}
      characterKey={passEntry.characterKey}
      characterOptions={CHAT_CHARACTER_KEYS.map((key) => ({
        key,
        name: characterNames[key],
      }))}
    />
  );
}

export default async function AiSajuChatPage() {
  if (!isAiSajuEnabled()) redirect("/ai-saju");
  const chatOpen = isAiSajuChatEnabled();
  const characterNames = await getSajuCharacterNames();
  return (
    <div
      data-ai-saju-panel="chat"
      data-pc-wide
      className="flex flex-col gap-3.5 px-4 py-5 @3xl/app:px-6 desk:mx-auto desk:box-content desk:grid desk:max-w-[1200px] desk:grid-cols-1 desk:items-start desk:gap-6 desk:px-10 desk:pt-10 desk:pb-16 desk:min-[1280px]:grid-cols-12"
    >
      {chatOpen ? (
        <div className="contents desk:min-[1280px]:hidden">
          <Suspense fallback={null}>
            <ChatPassBanner characterNames={characterNames} />
          </Suspense>
        </div>
      ) : null}
      <div data-ai-chat-slot="title" className="flex flex-col gap-1.5">
        <div className="flex flex-col gap-1.5">
          <p className="text-caption font-extrabold text-brand">
            {chatOpen ? "대화" : "대화 · 준비 중"}
          </p>
          <h1 className="text-display font-extrabold">누구에게 물어볼까요?</h1>
        </div>
        {chatOpen ? (
          <Button
            href="/ai-saju/chat/history"
            variant="secondary"
            className="self-start"
          >
            이전 대화
          </Button>
        ) : null}
      </div>
      <p
        data-ai-chat-slot="notice"
        className="flex gap-2 rounded-xl bg-brand-soft px-3.5 py-3 text-caption text-brand-deep"
      >
        <Info size={18} aria-hidden="true" className="mt-px shrink-0" />
        <span>
          <strong className="font-bold">AI가 만든 가상 상담사입니다.</strong>{" "}
          사람 선생님이 아니에요.
        </span>
      </p>
      <div
        data-ai-chat-slot="list"
        data-ai-chat-grid=""
        className="grid grid-cols-3 gap-2 desk:grid-cols-2 desk:gap-5 desk:min-[1280px]:grid-cols-3"
      >
        {chatCharacters.map((character) => (
          <article
            key={character.key}
            className="flex min-w-0 flex-col overflow-hidden rounded-card border border-border bg-surface"
          >
            <div
              data-chat-card-photo=""
              className="relative h-[150px] bg-brand-soft"
            >
              <Image
                src={character.portrait}
                alt={`${characterNames[character.key]} 이미지`}
                fill
                sizes="180px"
                className="object-cover"
                style={{ objectPosition: "center 20%" }}
              />
            </div>
            <div className="flex flex-col items-center gap-1 px-2 pt-2.5 pb-3 text-center">
              <p className="flex min-h-10 w-full flex-wrap items-center justify-center text-center text-label font-extrabold">
                <ChatCardName name={characterNames[character.key]} />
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
                  className={`mt-1 inline-flex min-h-12 w-full cursor-pointer items-center justify-center rounded-full bg-brand py-1 text-body font-extrabold wrap-anywhere text-on-brand ${focus}`}
                >
                  대화하기
                </Link>
              ) : (
                <p className="mt-1 inline-flex min-h-12 w-full items-center justify-center rounded-full bg-surface-muted py-1 text-label font-bold wrap-anywhere text-muted">
                  준비 중
                </p>
              )}
            </div>
          </article>
        ))}
      </div>
      <aside
        data-ai-chat-aside=""
        className="contents desk:min-[1280px]:col-span-4 desk:min-[1280px]:col-start-9 desk:min-[1280px]:row-span-3 desk:min-[1280px]:row-start-1 desk:min-[1280px]:mt-[76px] desk:min-[1280px]:flex desk:min-[1280px]:flex-col desk:min-[1280px]:gap-4 desk:min-[1280px]:self-start"
      >
        {chatOpen ? (
          <div className="hidden desk:min-[1280px]:block">
            <Suspense fallback={null}>
              <ChatPassBanner characterNames={characterNames} />
            </Suspense>
          </div>
        ) : null}
        <section
          data-ai-chat-slot="pass"
          className="flex flex-col gap-1 rounded-card border border-halo bg-halo px-4 py-3.5"
        >
          <p className="text-body font-extrabold">
            상담사마다 첫 질문 1회 무료
          </p>
          <p className="text-caption">
            이어지는 답은 상담권이 필요해요. 9,900원. 결제 확인 후 발급되며,
            발급일부터 14일 동안 질문 10개를 쓸 수 있어요.
          </p>
          <p className="hidden text-caption text-pretty text-muted desk:min-[1280px]:block">
            어느 상담사에게나 아무 질문을 해도 돼요.
            <br />
            사주는 내 정보에 저장된 값을 써요.
          </p>
        </section>
        <p
          data-ai-chat-slot="note"
          className="text-caption text-muted desk:min-[1280px]:hidden"
        >
          어느 상담사에게나 아무 질문을 해도 돼요. 사주는 내 정보에 저장된 값을
          써요.
        </p>
      </aside>
    </div>
  );
}
