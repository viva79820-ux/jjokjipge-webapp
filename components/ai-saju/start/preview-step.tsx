"use client";

import { Info, Lock } from "lucide-react";
import { AiBadge } from "@/components/ai-saju/shell/ai-badge";
import { CharacterAvatar } from "@/components/ai-saju/shell/character-avatar";
import { aiSajuCharacterByKey } from "@/components/ai-saju/shell/characters";
import { Button } from "@/components/ui/button";
import type { PreviewPillar, SajuPreview } from "@/lib/ai-saju/preview-actions";
import type { AiSajuProduct } from "@/lib/ai-saju/product-detail";

const actionBarClass =
  "fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] left-1/2 z-20 w-full max-w-app -translate-x-1/2 border-t border-border bg-surface px-4 pt-3 pb-3 pc:max-w-pc @3xl/app:px-6";

const elementRows = [
  { key: "목", mark: "木" },
  { key: "화", mark: "火" },
  { key: "토", mark: "土" },
  { key: "금", mark: "金" },
  { key: "수", mark: "水" },
] as const;

export function showsTermDayNotice(termDayNotice: boolean) {
  return termDayNotice;
}

export function elementSharePercent(count: number, elementTotal: number) {
  if (elementTotal <= 0) return 0;
  return Math.min(100, Math.round((count / (elementTotal / 2)) * 100));
}

export function salePriceLabel(price: number) {
  return `${new Intl.NumberFormat("ko-KR").format(price)}원`;
}

export function listPriceLabel(listPrice: number | null) {
  if (listPrice == null) return null;
  return `${new Intl.NumberFormat("ko-KR").format(listPrice)}원`;
}

function Glyph({
  glyph,
  label,
  tone,
  highlight,
}: {
  glyph: string;
  label: string | null;
  tone: "stem" | "branch";
  highlight: boolean;
}) {
  return (
    <span
      className={`flex h-15 flex-col items-center justify-center rounded-lg leading-none font-extrabold ${tone === "stem" ? "bg-brand text-display text-on-brand" : "bg-brand-soft text-display text-brand-deep"} ${highlight ? "outline outline-[3px] outline-halo" : ""}`}
    >
      {glyph}
      <small className="mt-1 text-fine font-semibold">{label}</small>
    </span>
  );
}

function UnknownHour() {
  return (
    <span
      aria-label="시간 미입력"
      className="row-span-2 flex items-center justify-center rounded-lg border border-dashed border-brand px-1 text-center text-caption font-bold text-muted"
    >
      시간
      <br />
      미입력
    </span>
  );
}

function Pillars({ pillars }: { pillars: PreviewPillar[] }) {
  return (
    <div className="grid grid-cols-4 gap-1.5 text-center">
      {pillars.map((pillar) => (
        <span
          key={pillar.position}
          className={
            pillar.position === "일주"
              ? "text-caption font-extrabold text-brand"
              : "text-caption font-semibold text-muted"
          }
        >
          {pillar.position === "일주" ? "일주 · 나" : pillar.position}
        </span>
      ))}
      {pillars.map((pillar) =>
        pillar.hanja ? (
          <Glyph
            key={`${pillar.position}-stem`}
            glyph={pillar.hanja.stem}
            label={pillar.stemLabel}
            tone="stem"
            highlight={pillar.position === "일주"}
          />
        ) : (
          <UnknownHour key={`${pillar.position}-unknown`} />
        ),
      )}
      {pillars.map((pillar) =>
        pillar.hanja ? (
          <Glyph
            key={`${pillar.position}-branch`}
            glyph={pillar.hanja.branch}
            label={pillar.branchLabel}
            tone="branch"
            highlight={false}
          />
        ) : null,
      )}
    </div>
  );
}

export function PreviewStep({
  product,
  preview,
  onPay,
}: {
  product: AiSajuProduct;
  preview: SajuPreview;
  onPay?: () => void;
}) {
  const character = aiSajuCharacterByKey[preview.characterKey];
  const listPrice = listPriceLabel(product.listPrice);
  const salePrice = salePriceLabel(product.price);
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <p className="text-caption font-extrabold text-brand">무료 미리보기</p>
        <h2 className="text-display font-extrabold">내 사주 한눈에 보기</h2>
        <p className="text-label text-muted">{preview.birthLabel}</p>
      </div>
      <section className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4">
        <h3 className="text-subtitle">사주 네 기둥</h3>
        <Pillars pillars={preview.pillars} />
        <p className="text-label text-brand-deep">{preview.dayMasterExplain}</p>
      </section>
      {showsTermDayNotice(preview.termDayNotice) ? (
        <div
          role="note"
          className="flex gap-2.5 rounded-card border border-halo bg-halo/30 px-4 py-3.5"
        >
          <Info
            size={20}
            aria-hidden="true"
            className="mt-px shrink-0 text-foreground"
          />
          <div className="flex flex-col gap-1">
            <p className="text-body font-extrabold">
              태어난 시간에 따라 달라질 수 있어요
            </p>
            <p className="text-caption">
              절기가 바뀌는 날에 태어나셨어요. 시간을 알게 되면 다시 입력해
              주세요.
            </p>
          </div>
        </div>
      ) : null}
      <section className="flex flex-col gap-2.5 rounded-card border border-border bg-surface p-4">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-subtitle">오행</h3>
          <span className="text-caption text-muted">
            입력한 {preview.elementTotal}글자 기준
          </span>
        </div>
        <div className="grid grid-cols-[56px_1fr_24px] items-center gap-x-2 gap-y-2.5 text-label font-bold">
          {elementRows.map((row) => {
            const count = preview.elements[row.key];
            const percent = elementSharePercent(count, preview.elementTotal);
            return (
              <div key={row.key} className="contents">
                <span>
                  {row.key} {row.mark}
                </span>
                <div className="h-2.5 overflow-hidden rounded-full bg-brand-soft">
                  {percent > 0 ? (
                    <div
                      className="h-full bg-brand"
                      style={{ width: `${percent}%` }}
                    />
                  ) : null}
                </div>
                <span
                  className={`text-right ${count === 0 ? "text-muted" : ""}`}
                >
                  {count}
                </span>
              </div>
            );
          })}
        </div>
      </section>
      <section className="flex flex-col gap-3 rounded-card border border-brand-soft bg-brand-soft p-4">
        <div className="flex items-center gap-2.5">
          <CharacterAvatar characterKey={preview.characterKey} size={48} />
          <div>
            <p className="flex items-center gap-1.5 text-body font-extrabold">
              {character.name} <AiBadge />
            </p>
            <p className="text-caption text-muted">무료 오행 풀이</p>
          </div>
        </div>
        <p className="text-body">“{preview.characterText}”</p>
        <p className="text-body font-extrabold text-brand-deep">
          “{preview.closing}”
        </p>
        {preview.characterKey !== "dosa" ? (
          <button
            type="button"
            disabled
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full border border-border bg-surface px-3 text-label font-bold text-muted"
          >
            {character.name}에게 질문하기
            <span className="inline-flex h-6 items-center rounded-full bg-brand-soft px-2 text-fine font-semibold text-brand-deep">
              준비 중
            </span>
          </button>
        ) : null}
      </section>
      <section className="flex flex-col rounded-card border border-border bg-surface px-4 pt-4 pb-1">
        <h3 className="text-subtitle">결과지에서 읽을 수 있어요</h3>
        <p className="mt-1 mb-3 text-caption text-muted">
          장마다 본문과 질문·답이 하나씩 담겨요.
        </p>
        {product.toc.map((item, index) => (
          <div
            key={`${index}-${item}`}
            className="flex items-center gap-2.5 border-t border-border py-3 text-body font-bold"
          >
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-soft text-caption font-bold text-brand-deep">
              {index + 1}
            </span>
            <span className="min-w-0 flex-1">{item}</span>
            <Lock
              size={20}
              aria-hidden="true"
              className="shrink-0 text-muted"
            />
          </div>
        ))}
      </section>
      {onPay ? (
        <>
          <section className="flex items-center justify-between gap-3 rounded-card border border-border bg-surface p-4">
            <div className="min-w-0">
              <p className="text-body font-extrabold">
                {product.displayName} 결과지
              </p>
              <p className="text-caption text-muted">
                결제 후 1년 동안 다시 볼 수 있어요
              </p>
            </div>
            <div className="shrink-0 text-right">
              {listPrice ? (
                <s className="text-caption text-muted">{listPrice}</s>
              ) : null}
              <p className="text-price font-extrabold text-pink">{salePrice}</p>
            </div>
          </section>
          <div className={`${actionBarClass} flex flex-col gap-1.5`}>
            <Button type="button" onClick={onPay} className="h-13 w-full">
              {salePrice} 결과지 · 테스트 결제로 이동
            </Button>
            <p className="text-center text-fine font-bold text-muted">
              <span className="rounded-md bg-halo px-1.5 text-foreground">
                테스트 결제
              </span>{" "}
              실제 청구 없음
            </p>
          </div>
        </>
      ) : null}
    </>
  );
}
