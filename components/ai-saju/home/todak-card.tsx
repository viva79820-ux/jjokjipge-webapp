import Link from "next/link";
import { AiBadge } from "@/components/ai-saju/shell/ai-badge";
import { CharacterAvatar } from "@/components/ai-saju/shell/character-avatar";
import { aiSajuCharacterByKey } from "@/components/ai-saju/shell/characters";
import { Chip } from "@/components/ui/chip";
import { isAiSajuChatEnabled } from "@/lib/ai-saju/feature";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

const chatLink = `inline-flex h-12 cursor-pointer items-center justify-center rounded-full border border-brand bg-surface px-5 text-body font-bold text-brand ${focus}`;

export function TodakCard({ characterName }: { characterName: string }) {
  const character = aiSajuCharacterByKey.todak;
  const chatOpen = isAiSajuChatEnabled();
  return (
    <>
      <article className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4 pc:hidden">
        <div className="flex items-center gap-3">
          <Link
            href={`/ai-saju/characters/${character.key}`}
            className={`flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg ${focus}`}
          >
            <CharacterAvatar
              characterKey="todak"
              characterName={characterName}
              size={48}
            />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex items-center gap-1.5 text-body font-extrabold">
                <span className="min-w-0 wrap-anywhere">{characterName}</span>
                <AiBadge />
              </span>
              <span className="text-caption text-muted">
                {character.cardRole}
              </span>
            </span>
          </Link>
          {chatOpen ? null : (
            <span className="shrink-0">
              <Chip>준비 중</Chip>
            </span>
          )}
        </div>
        <p className="text-caption text-brand-deep">{character.productNote}</p>
        <Link href="/ai-saju/chat" className={`${chatLink} w-full`}>
          대화 탭 보기
        </Link>
      </article>
      <article className="hidden items-center gap-3.5 rounded-card border border-border bg-surface px-5 py-4 pc:flex">
        <Link
          href={`/ai-saju/characters/${character.key}`}
          aria-label={`${characterName} 소개`}
          className={`inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer rounded-full ${focus}`}
        >
          <CharacterAvatar
            characterKey="todak"
            characterName={characterName}
            size={52}
          />
        </Link>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <Link
            href={`/ai-saju/characters/${character.key}`}
            className={`inline-flex min-h-11 items-center gap-1.5 text-body font-extrabold ${focus}`}
          >
            <span className="min-w-0 wrap-anywhere">{characterName}</span>
            <AiBadge />
          </Link>
          <p className="text-caption text-muted">
            대화 전용 · 첫 답 한 줄 무료{chatOpen ? "" : " · 준비 중"}
          </p>
        </div>
        <Link href="/ai-saju/chat" className={`${chatLink} shrink-0`}>
          대화 탭 보기
        </Link>
      </article>
    </>
  );
}
