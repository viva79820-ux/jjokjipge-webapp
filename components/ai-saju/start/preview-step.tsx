"use client";

import { Info, Lock } from "lucide-react";
import { AiBadge } from "@/components/ai-saju/shell/ai-badge";
import { CharacterAvatar } from "@/components/ai-saju/shell/character-avatar";
import { Button } from "@/components/ui/button";
import type {
  PreviewGlyph,
  PreviewPillar,
  SajuPreview,
} from "@/lib/ai-saju/preview-actions";
import { previewElements } from "@/lib/ai-saju/preview-elements";
import type { TraditionalPreview } from "@/lib/ai-saju/preview-text";
import type { AiSajuProduct } from "@/lib/ai-saju/product-detail";

const actionBarClass =
  "fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] left-1/2 z-20 w-full max-w-app -translate-x-1/2 border-t border-border bg-surface px-4 pt-3 pb-3 pc:max-w-pc @3xl/app:px-6";

const readingSectionClass =
  "flex flex-col gap-1 border-t border-saju-preview-border pt-3";

const elementColors = {
  wood: {
    tile: "border-saju-wood/30 bg-saju-wood/15 text-saju-wood",
    fill: "bg-saju-wood",
  },
  fire: {
    tile: "border-saju-fire/30 bg-saju-fire/15 text-saju-fire",
    fill: "bg-saju-fire",
  },
  earth: {
    tile: "border-saju-earth/40 bg-saju-earth/15 text-saju-earth-ink",
    fill: "bg-saju-earth",
  },
  metal: {
    tile: "border-saju-metal bg-saju-metal/20 text-saju-metal-ink",
    fill: "bg-saju-metal",
  },
  water: {
    tile: "border-saju-water/30 bg-saju-water/15 text-saju-water",
    fill: "bg-saju-water",
  },
};

export function showsTermDayNotice(termDayNotice: boolean) {
  return termDayNotice;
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
  isDayMaster = false,
}: {
  glyph: PreviewGlyph;
  isDayMaster?: boolean;
}) {
  const element = previewElements.find(({ key }) => key === glyph.element);
  return (
    <span
      className={`flex min-h-14 flex-col items-center justify-center rounded-input border py-1 font-extrabold ${elementColors[glyph.element].tile} ${isDayMaster ? "outline-2 -outline-offset-1 outline-current" : ""}`}
    >
      <span className="text-display leading-none">{glyph.hanja}</span>
      <span className="mt-0.5 max-w-full text-caption font-semibold wrap-anywhere">
        {glyph.hangul} · {element?.label}
      </span>
    </span>
  );
}

function UnknownHour() {
  return (
    <span className="flex flex-1 items-center justify-center rounded-input border border-dashed border-border px-1 text-center text-caption font-bold text-muted break-keep">
      시간 미입력
    </span>
  );
}

function Pillars({ pillars }: { pillars: PreviewPillar[] }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,4em),1fr))] gap-2 text-center text-caption">
      {pillars.map(({ position, glyphs }) => {
        const isDay = position === "일주";
        return (
          <div key={position} className="flex min-w-0 flex-col gap-1">
            <span
              className={`text-caption ${isDay ? "font-extrabold text-brand" : "font-semibold text-muted"}`}
            >
              {isDay ? "일주 · 나" : position}
            </span>
            {glyphs ? (
              <>
                <Glyph glyph={glyphs.stem} isDayMaster={isDay} />
                <Glyph glyph={glyphs.branch} />
              </>
            ) : (
              <UnknownHour />
            )}
          </div>
        );
      })}
    </div>
  );
}

function traditionalReportTeaser(toc: AiSajuProduct["toc"]) {
  if (
    toc.includes("기질과 강점") &&
    toc.includes("직업·사업") &&
    toc.includes("올해 흐름과 실천 조언")
  ) {
    return "타고난 강점이 일에서 어떻게 쓰이는지, 올해 흐름에서 무엇을 살필지 결과지에서 짚어 드립니다.";
  }
  const first = toc.find((item) => item.trim());
  return first ? `결과지의 ‘${first}’에서 이어서 살펴봅니다.` : null;
}

function TraditionalReading({
  reading,
  distribution,
  toc,
}: {
  reading: TraditionalPreview;
  distribution: string;
  toc: AiSajuProduct["toc"];
}) {
  const teaser = traditionalReportTeaser(toc);
  return (
    <>
      <div className={readingSectionClass}>
        <p className="text-body font-bold">{reading.headline}</p>
        <p className="text-caption text-muted">
          {reading.birthSeason} {distribution}
        </p>
      </div>
      {[
        { title: "타고난 강점", lines: reading.strengths },
        { title: "지치기 쉬운 지점", lines: reading.fatigue },
      ].map(({ title, lines }) => (
        <div key={title} className={readingSectionClass}>
          <h4 className="text-body font-bold">{title}</h4>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-body">
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ))}
      <div className={readingSectionClass}>
        <h4 className="text-body font-bold">분야별 맛보기</h4>
        <dl className="flex flex-col gap-2 text-body">
          {reading.fields.map(({ label, text }) => (
            <div key={label}>
              <dt className="inline font-bold">{label}</dt>{" "}
              <dd className="inline">{text}</dd>
            </div>
          ))}
        </dl>
        {teaser ? (
          <p className="mt-1 text-body font-semibold">{teaser}</p>
        ) : null}
      </div>
    </>
  );
}

export function PreviewStep({
  product,
  characterName,
  preview,
  onPay,
}: {
  product: AiSajuProduct;
  characterName: string;
  preview: SajuPreview;
  onPay?: () => void;
}) {
  const listPrice = listPriceLabel(product.listPrice);
  const salePrice = salePriceLabel(product.price);
  const { newYear, traditional, zeroExplanation } = preview.text;
  const compactToc = Boolean(newYear || traditional);
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <h2 className="text-display font-extrabold">내 사주 한눈에 보기</h2>
        <p className="text-label text-muted">{preview.birthLabel}</p>
      </div>
      <section className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-subtitle font-bold">사주 네 기둥</h3>
          <span className="text-caption text-muted">
            {preview.elementTotal}글자
          </span>
        </div>
        <Pillars pillars={preview.pillars} />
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
          <div className="flex flex-col gap-1 break-keep">
            <p className="text-body font-extrabold">
              태어난 시간에 따라 달라질 수 있어요
            </p>
            <p className="text-caption">
              절기가 바뀌는 날에 태어나셨어요. 태어난 시각에 따라 연주나 월주,
              오행 개수가 달라질 수 있어요. 시간을 알게 되면 다시 입력해 주세요.
            </p>
          </div>
        </div>
      ) : null}
      <section className="flex flex-col gap-2.5 rounded-card border border-border bg-surface p-4">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-subtitle font-bold">내 오행 분포</h3>
          <span className="text-caption text-muted">
            명식 {preview.elementTotal}글자 기준
          </span>
        </div>
        <ul className="flex flex-col gap-2 text-label font-bold">
          {previewElements.map(({ key, label, hanja }) => {
            const count = preview.elements[key];
            const colors = elementColors[key];
            return (
              <li
                key={key}
                className="grid grid-cols-[48px_minmax(0,1fr)_44px] items-center gap-2"
              >
                <span className="flex items-center gap-1">
                  <span
                    className={`grid size-6 place-items-center rounded-input border ${colors.tile}`}
                  >
                    {hanja}
                  </span>
                  {label}
                </span>
                <span
                  aria-hidden="true"
                  className={`grid gap-0.5 ${preview.elementTotal === 8 ? "grid-cols-8" : "grid-cols-6"}`}
                >
                  {Array.from({ length: preview.elementTotal }, (_, index) => (
                    <span
                      key={index}
                      className={`h-2.5 rounded-sm ${index < count ? colors.fill : "bg-surface-muted"}`}
                    />
                  ))}
                </span>
                <span className="text-right">{count}글자</span>
              </li>
            );
          })}
        </ul>
        <p className="text-caption text-muted">
          막대의 한 칸은 명식의 글자 한 개예요.
        </p>
        {traditional && zeroExplanation ? (
          <p className="text-caption text-muted break-keep">
            {zeroExplanation}
          </p>
        ) : null}
      </section>
      <section className="flex flex-col gap-3 rounded-card border border-saju-preview-border bg-saju-preview-surface p-4 break-keep">
        <div className="flex items-center gap-2.5">
          <CharacterAvatar
            characterKey={preview.characterKey}
            characterName={characterName}
            size={48}
          />
          <div className="min-w-0">
            <h3 className="flex flex-wrap items-center gap-x-1.5 text-subtitle font-bold">
              <span className="wrap-anywhere">
                {newYear
                  ? "마고할머니가 본 너의 2027년"
                  : traditional
                    ? `${characterName}가 본 나의 사주`
                    : `${characterName}의 무료 풀이`}
              </span>
              <AiBadge />
            </h3>
          </div>
        </div>
        {newYear ? (
          <>
            <div className={readingSectionClass}>
              <p className="text-body font-bold">{newYear.headline}</p>
              <p className="text-body">{newYear.overview}</p>
            </div>
            <div className={readingSectionClass}>
              <h4 className="text-body font-bold">올해 분야별 맛보기</h4>
              <dl className="flex flex-col gap-2 text-body">
                {newYear.fields.map(({ label, text }) => (
                  <div key={label}>
                    <dt className="inline font-bold">{label}</dt>{" "}
                    <dd className="inline">{text}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div className={readingSectionClass}>
              <h4 className="text-body font-bold">상반기·하반기 흐름</h4>
              <p className="text-body">
                <strong>상반기(2~7월)</strong> {newYear.firstHalf}
              </p>
              <p className="text-body">
                <strong>하반기(8월~이듬해 1월)</strong> {newYear.secondHalf}
              </p>
              <p className="text-body font-semibold">{newYear.reportTeaser}</p>
            </div>
          </>
        ) : traditional ? (
          <TraditionalReading
            reading={traditional}
            distribution={preview.text.distribution}
            toc={product.toc}
          />
        ) : (
          <>
            <div className={readingSectionClass}>
              <h4 className="text-body font-bold">나를 뜻하는 글자</h4>
              <p className="text-body">{preview.text.dayMaster}</p>
            </div>
            <div className={readingSectionClass}>
              <h4 className="text-body font-bold">오행을 생활에 빗대어 보면</h4>
              <p className="text-body">{preview.text.distribution}</p>
              <p className="text-body">{preview.text.example}</p>
            </div>
          </>
        )}
        {!traditional && zeroExplanation ? (
          <div className={readingSectionClass}>
            <h4 className="text-body font-bold">0글자는 어떤 뜻인가요?</h4>
            <p className="text-body">{zeroExplanation}</p>
          </div>
        ) : null}
        <div className="flex flex-col gap-1 rounded-input bg-saju-preview-action p-3">
          <h4 className="text-body font-bold text-saju-preview-action-ink">
            오늘 해볼 일
          </h4>
          <p className="text-body">{preview.text.dailyAction}</p>
        </div>
        {!newYear && preview.characterKey !== "dosa" ? (
          <button
            type="button"
            disabled
            className="inline-flex min-h-11 flex-wrap items-center justify-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1 text-label font-bold text-muted"
          >
            <span className="wrap-anywhere">{characterName}에게 질문하기</span>
            <span className="inline-flex h-6 items-center rounded-full bg-brand-soft px-2 text-fine font-semibold text-brand-deep">
              준비 중
            </span>
          </button>
        ) : null}
      </section>
      <section className="flex flex-col rounded-card border border-border bg-surface px-4 pt-4 pb-1">
        <h3
          className={
            compactToc ? "mb-3 text-subtitle font-bold" : "text-subtitle"
          }
        >
          {compactToc
            ? "결과지에서 더 볼 수 있는 것"
            : "결과지에서 읽을 수 있어요"}
        </h3>
        {!compactToc ? (
          <p className="mt-1 mb-3 text-caption text-muted">
            장마다 본문과 질문·답이 하나씩 담겨요.
          </p>
        ) : null}
        {product.toc.map((item, index) => (
          <div
            key={`${index}-${item}`}
            className="flex items-center gap-2.5 border-t border-border py-3 text-body font-bold"
          >
            {!compactToc ? (
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-soft text-caption font-bold text-brand-deep">
                {index + 1}
              </span>
            ) : null}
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
                입금 확인일부터 1년 동안 다시 볼 수 있어요.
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
            <Button
              type="button"
              onClick={onPay}
              className="min-h-13 w-full py-2"
            >
              <span className="min-w-0 text-center wrap-anywhere break-keep">
                결과지 주문하기
              </span>
            </Button>
            <p className="text-center text-caption font-bold text-muted">
              무통장입금 · {salePrice}
            </p>
          </div>
        </>
      ) : null}
    </>
  );
}
