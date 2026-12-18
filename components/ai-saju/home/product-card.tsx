import Link from "next/link";
import { Lock } from "lucide-react";
import { AiBadge } from "@/components/ai-saju/shell/ai-badge";
import { CharacterAvatar } from "@/components/ai-saju/shell/character-avatar";
import { aiSajuCharacterByKey } from "@/components/ai-saju/shell/characters";
import {
  aiSajuIntroText,
  aiSajuNewyearYear,
  formatSajuWon,
  sajuListPriceLabel,
  type AiSajuHomeProduct,
} from "@/lib/ai-saju/products";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

// Both layouts use the same source candidate so only one portrait is fetched.
// At 3x, keep the phone portrait at 96px, shared with the directory.
const productAvatarSizes = [
  "(min-resolution: 3dppx) and (hover: hover) and (pointer: fine) 42px",
  "(min-resolution: 3dppx) 32px",
  "(min-resolution: 2dppx) and (hover: hover) and (pointer: fine) 64px",
  "(min-resolution: 2dppx) 56px",
  "(hover: hover) and (pointer: fine) 128px",
  "112px",
].join(", ");

function TocList({
  items,
  className,
  wide = false,
}: {
  items: readonly string[];
  className: string;
  wide?: boolean;
}) {
  return (
    <ol className={className} data-ai-saju-toc={wide ? "" : undefined}>
      {items.map((item, index) => (
        <li key={`${index}-${item}`} className="flex items-center gap-2">
          <Lock size={15} aria-hidden="true" className="shrink-0 text-muted" />
          <span className="min-w-0">{item}</span>
        </li>
      ))}
    </ol>
  );
}

function StartLink({ slug, className }: { slug: string; className: string }) {
  return (
    <Link
      href={`/ai-saju/start/${slug}`}
      className={`inline-flex h-13 cursor-pointer items-center justify-center rounded-full bg-brand px-5 text-body font-bold text-on-brand desk:h-12 ${focus} ${className}`}
    >
      무료 미리보기 시작
    </Link>
  );
}

export async function ProductCard({
  product,
  characterName,
}: {
  product: AiSajuHomeProduct;
  characterName: string;
}) {
  const character = aiSajuCharacterByKey[product.characterKey];
  const year = await aiSajuNewyearYear();
  const intro = aiSajuIntroText(product.characterKey, product.summary, year);
  const priceLabel = formatSajuWon(product.price);
  const listPriceLabel = sajuListPriceLabel(product.listPrice);
  const area = character.cardRole.split(" · ")[0] ?? character.cardRole;
  const characterHref = `/ai-saju/characters/${product.characterKey}`;

  return (
    <article className="flex min-w-0 flex-col gap-3.5 rounded-card border border-border bg-surface px-4 pt-4.5 pb-4 pc:px-5 pc:py-5">
      <Link
        href={characterHref}
        className={`flex min-h-11 items-center gap-3 rounded-lg pc:hidden ${focus}`}
      >
        <CharacterAvatar
          characterKey={product.characterKey}
          characterName={characterName}
          size={56}
          sizes={productAvatarSizes}
        />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="flex items-center gap-1.5 text-body font-extrabold">
            <span className="min-w-0 wrap-anywhere">{characterName}</span>
            <AiBadge />
          </span>
          <span className="text-caption text-muted">{character.cardRole}</span>
        </span>
      </Link>
      <div className="flex flex-col gap-1.5 pc:hidden">
        <h3 className="text-title font-extrabold">{product.displayName}</h3>
        {intro ? <p className="text-label text-brand-deep">{intro}</p> : null}
      </div>
      {product.toc.length > 0 ? (
        <div className="flex flex-col gap-2 border-t border-border pt-3 pc:hidden">
          <p className="text-caption font-bold text-muted">
            결과지 목차 {product.toc.length}개 · 결제하면 열려요
          </p>
          <TocList
            items={product.toc}
            className="flex list-none flex-col gap-1.5 p-0 text-label"
          />
        </div>
      ) : null}
      <div className="flex flex-wrap items-baseline gap-2 border-t border-border pt-3 pc:hidden">
        <span className="text-price font-extrabold text-pink">
          {priceLabel}
        </span>
        {listPriceLabel ? (
          <s className="text-caption text-muted">{listPriceLabel}</s>
        ) : null}
        <span className="ml-auto text-caption text-muted">
          결제 확인일부터 1년 다시 보기
        </span>
      </div>
      <div className="flex flex-col gap-2 pc:hidden">
        <p className="text-caption text-brand-deep">
          <b className="font-bold">무료로 보는 내용</b> · 사주 네 기둥, 오행,
          짧은 풀이
        </p>
        <StartLink slug={product.slug} className="w-full" />
      </div>

      <div className="hidden items-center gap-3.5 pc:flex">
        <Link
          href={characterHref}
          aria-label={`${characterName} 소개`}
          className={`inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer rounded-full ${focus}`}
        >
          <span className="inline-flex desk:hidden">
            <CharacterAvatar
              characterKey={product.characterKey}
              characterName={characterName}
              size={64}
              sizes={productAvatarSizes}
            />
          </span>
          <span className="hidden desk:inline-flex">
            <CharacterAvatar
              characterKey={product.characterKey}
              characterName={characterName}
              size={72}
              sizes={productAvatarSizes}
            />
          </span>
        </Link>
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 className="text-title font-extrabold">{product.displayName}</h3>
          <p className="flex flex-wrap items-center gap-1.5 text-label text-muted">
            <Link
              href={characterHref}
              className={`inline-flex min-h-11 min-w-0 cursor-pointer items-center gap-1.5 rounded-lg text-foreground ${focus}`}
            >
              <span className="min-w-0 wrap-anywhere">{characterName}</span>
              <AiBadge />
            </Link>
            <span>· {area}</span>
          </p>
        </div>
        <div className="ml-auto shrink-0 text-right">
          <p className="text-price font-extrabold text-pink">{priceLabel}</p>
          {listPriceLabel ? (
            <s className="text-caption text-muted">{listPriceLabel}</s>
          ) : null}
        </div>
      </div>
      {intro ? (
        <p className="hidden text-body text-brand-deep pc:block">{intro}</p>
      ) : null}
      {product.toc.length > 0 ? (
        <TocList
          items={product.toc}
          wide
          className="hidden list-none flex-col gap-1.5 border-t border-border p-0 pt-3 text-body pc:flex desk:grid desk:grid-cols-2 desk:gap-x-4 desk:gap-y-2.5"
        />
      ) : null}
      <div className="hidden items-center gap-3 border-t border-border pt-3 pc:flex">
        <p className="min-w-0 flex-1 text-caption text-brand-deep">
          <b className="font-bold">무료로 보는 내용</b>
          <br />
          사주 네 기둥, 오행, 짧은 풀이
        </p>
        <StartLink slug={product.slug} className="shrink-0" />
      </div>
    </article>
  );
}
