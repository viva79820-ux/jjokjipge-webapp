import Link from "next/link";
import { AiBadge } from "@/components/ai-saju/shell/ai-badge";
import { CharacterAvatar } from "@/components/ai-saju/shell/character-avatar";
import { aiSajuCharacterByKey } from "@/components/ai-saju/shell/characters";
import { Chip } from "@/components/ui/chip";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

const chatLink = `inline-flex h-12 cursor-pointer items-center justify-center rounded-full border border-brand bg-surface px-5 text-body font-bold text-brand ${focus}`;

export function TodakCard() {
  const character = aiSajuCharacterByKey.todak;
  return (
    <>
      <article className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4 pc:hidden">
        <div className="flex items-center gap-3">
          <CharacterAvatar characterKey="todak" size={48} />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <p className="flex items-center gap-1.5 text-body font-extrabold">
              {character.name}
              <AiBadge />
            </p>
            <p className="text-caption text-muted">{character.cardRole}</p>
          </div>
          <span className="shrink-0">
            <Chip>
              <span className="whitespace-nowrap">1/31 열려요</span>
            </Chip>
          </span>
        </div>
        <p className="text-caption text-brand-deep">{character.productNote}</p>
        <Link href="/ai-saju/chat" className={`${chatLink} w-full`}>
          대화 탭 보기
        </Link>
      </article>
      <article className="hidden items-center gap-3.5 rounded-card border border-border bg-surface px-5 py-4 pc:flex">
        <CharacterAvatar characterKey="todak" size={52} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="flex items-center gap-1.5 text-body font-extrabold">
            {character.name}
            <AiBadge />
          </p>
          <p className="text-caption text-muted">
            대화 전용 · 첫 답 한 줄 무료 · 1/31 열려요
          </p>
        </div>
        <Link href="/ai-saju/chat" className={chatLink}>
          대화 탭 보기
        </Link>
      </article>
    </>
  );
}
