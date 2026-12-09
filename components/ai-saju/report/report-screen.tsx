"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, Phone } from "lucide-react";
import { AiBadge } from "@/components/ai-saju/shell/ai-badge";
import { CharacterAvatar } from "@/components/ai-saju/shell/character-avatar";
import { HighlightText } from "@/components/ai-saju/report/highlight-text";
import { ReportHeader } from "@/components/ai-saju/report/report-header";
import { SectionBlock } from "@/components/ai-saju/report/section-block";
import {
  formatReportExpiryDate,
  formatReportPaidDate,
  reportHeadlineLabel,
  reportProductLabel,
  reportScreenTitle,
  showsHeadline,
  showsMonthCells,
  showsQuarterCells,
  type ReportMonthCell,
  type ReportPillar,
  type ReportQuarterCell,
  type ReportScreenData,
} from "@/components/ai-saju/report/report-text";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

function mobilePillarClass(pillar: ReportPillar) {
  if (!pillar.hanja) {
    return "rounded-input border border-dashed border-brand py-2";
  }
  if (pillar.position === "일주") {
    return "rounded-input bg-brand py-1.5 text-subtitle text-on-brand";
  }
  return "rounded-input bg-brand-soft py-1.5 text-subtitle text-brand-deep";
}

function pcPillarClass(pillar: ReportPillar) {
  if (!pillar.hanja) {
    return "rounded-input border border-dashed border-brand py-[9px] text-fine text-muted";
  }
  if (pillar.position === "일주") {
    return "rounded-input bg-brand py-1.5 text-[16px] leading-6 text-on-brand";
  }
  return "rounded-input bg-brand-soft py-1.5 text-[16px] leading-6 text-brand-deep";
}

function PillarChart({ pillars }: { pillars: ReportPillar[] }) {
  return (
    <>
      <div className="grid grid-cols-4 gap-1 text-center text-fine font-bold text-muted pc:hidden">
        {pillars.map((pillar) => (
          <span
            key={`${pillar.position}-label`}
            className={pillar.position === "일주" ? "text-brand" : undefined}
          >
            {pillar.position}
          </span>
        ))}
        {pillars.map((pillar) => (
          <span
            key={`${pillar.position}-value`}
            className={mobilePillarClass(pillar)}
          >
            {pillar.hanja ?? "미입력"}
          </span>
        ))}
      </div>
      <div className="hidden grid-cols-4 gap-1.5 text-center font-bold pc:grid">
        {pillars.map((pillar) => (
          <span key={pillar.position} className={pcPillarClass(pillar)}>
            {pillar.hanja
              ? `${pillar.hanja} ${pillar.position}`
              : `${pillar.position} 미입력`}
          </span>
        ))}
      </div>
    </>
  );
}

function CharacterCard({
  view,
  characterName,
}: {
  view: ReportScreenData;
  characterName: string;
}) {
  const headline = view.report.headline;
  const label = reportHeadlineLabel(view.productSlug, view.targetYear);
  const line = showsHeadline(headline);
  return (
    <section className="flex flex-col gap-2.5 rounded-card bg-brand-soft px-4 py-[18px] pc:flex-row pc:items-center pc:gap-4 pc:px-6 pc:py-5">
      <div className="flex items-center gap-2.5 pc:contents">
        <span className="pc:hidden">
          <CharacterAvatar
            characterKey={view.characterKey}
            characterName={characterName}
            size={48}
            priority
          />
        </span>
        <span className="hidden pc:inline-flex">
          <CharacterAvatar
            characterKey={view.characterKey}
            characterName={characterName}
            size={72}
          />
        </span>
        <div className="min-w-0 pc:flex pc:flex-col pc:gap-1">
          <p
            className={`flex flex-wrap items-center gap-1.5 text-[15px] leading-[22px] font-extrabold ${line ? "pc:text-caption pc:text-brand" : ""}`}
          >
            <span className="wrap-anywhere">{characterName}</span>
            <AiBadge />
            {line ? <span className="hidden pc:inline"> · {label}</span> : null}
          </p>
          <p
            className={`text-caption leading-[19px] text-muted ${line ? "pc:hidden" : ""}`}
          >
            AI가 만든 가상 상담사
          </p>
          {showsHeadline(headline) ? (
            <p className="hidden text-[21px] leading-[31px] font-extrabold wrap-anywhere pc:block">
              “{headline}”
            </p>
          ) : null}
        </div>
      </div>
      {showsHeadline(headline) ? (
        <>
          <p className="text-caption font-extrabold text-brand pc:hidden">
            {label}
          </p>
          <p className="text-[20px] leading-[30px] font-extrabold wrap-anywhere pc:hidden">
            “{headline}”
          </p>
        </>
      ) : null}
    </section>
  );
}

export function ReportScreen({
  view,
  characterName,
}: {
  view: ReportScreenData;
  characterName: string;
}) {
  const [open, setOpen] = useState(() => new Set([0, 1]));
  const expiry = formatReportExpiryDate(view.expiresAt);
  const paid = formatReportPaidDate(view.paidAt);
  function openSection(index: number) {
    setOpen((current) => {
      if (current.has(index)) return current;
      const next = new Set(current);
      next.add(index);
      return next;
    });
  }
  return (
    <div data-ai-saju-report="ready">
      <ReportHeader />
      <main className="flex flex-col gap-4 px-4 pt-4 pb-10 pc:gap-[18px] pc:px-6 pc:pt-6 pc:pb-12">
        <div className="flex flex-col gap-1.5">
          <p className="text-caption font-extrabold text-brand">
            {reportProductLabel(
              view.productSlug,
              view.productName,
              view.targetYear,
            )}
          </p>
          <h2 className="text-display font-extrabold wrap-anywhere pc:text-[30px] pc:leading-[38px]">
            {reportScreenTitle(
              view.productSlug,
              view.customerName,
              view.targetYear,
            )}
          </h2>
          <p className="text-label font-bold text-brand-deep pc:text-[15px] pc:leading-5">
            {expiry}까지 다시 볼 수 있어요
          </p>
          <p className="text-caption leading-[19px] text-muted pc:hidden">
            {view.birthLabel}
            <br />
            결제 {paid}
          </p>
          <p className="hidden text-label text-muted pc:block">
            {view.birthLabel}
          </p>
          <p className="hidden text-label text-muted pc:block">결제 {paid}</p>
        </div>
        <CharacterCard view={view} characterName={characterName} />
        <nav aria-label="목차">
          <div className="rounded-card border border-border bg-surface px-4 pt-3.5 pb-1 pc:rounded-none pc:border-0 pc:bg-transparent pc:p-0">
            <p className="mb-1.5 text-[15px] leading-[22px] font-extrabold pc:mb-2.5">
              목차 보기
              <span className="hidden font-semibold text-muted pc:inline">
                {" "}
                누르면 그 장이 펼쳐지며 이동해요
              </span>
            </p>
            <div className="flex flex-col pc:flex-row pc:flex-wrap pc:gap-2">
              {view.report.sections.map((section, index) => (
                <a
                  key={`${section.heading}-${index}`}
                  href={`#s${index + 1}`}
                  onClick={() => openSection(index)}
                  className={`flex cursor-pointer items-center gap-2.5 border-t border-border py-[11px] text-[15px] leading-[22px] font-bold text-foreground pc:inline-flex pc:h-9 pc:gap-0 pc:rounded-full pc:border pc:bg-surface pc:px-3.5 pc:py-0 ${focus}`}
                >
                  <span className="w-6 shrink-0 font-extrabold text-brand pc:mr-1.5 pc:w-auto">
                    {index + 1}
                  </span>
                  <span className="min-w-0 wrap-anywhere">
                    {section.heading}
                  </span>
                  <ChevronDown
                    size={18}
                    aria-hidden="true"
                    className="ml-auto shrink-0 text-muted pc:hidden"
                  />
                </a>
              ))}
            </div>
          </div>
        </nav>
        <section className="flex flex-col gap-3.5 rounded-card border border-border bg-surface px-4 py-5 pc:px-6 pc:py-6">
          <h3 className="text-[19px] leading-[26px] font-extrabold pc:text-title pc:leading-7">
            총평
          </h3>
          <PillarChart pillars={view.pillars} />
          <HighlightText
            text={view.report.summary}
            highlight={view.report.summaryHighlight}
          />
        </section>
        {view.report.sections.map((section, index) => {
          let monthCells: readonly ReportMonthCell[] | null = null;
          if (
            index === 0 &&
            showsMonthCells(view.productSlug, view.monthCells)
          ) {
            monthCells = view.monthCells;
          }
          let quarterCells: readonly ReportQuarterCell[] | null = null;
          if (
            index === 4 &&
            showsQuarterCells(view.productSlug, view.quarterCells)
          ) {
            quarterCells = view.quarterCells;
          }
          return (
            <SectionBlock
              key={`${section.heading}-${index}`}
              id={`s${index + 1}`}
              number={index + 1}
              section={section}
              characterKey={view.characterKey}
              characterName={characterName}
              open={open.has(index)}
              onOpen={() => openSection(index)}
              monthCells={monthCells}
              quarterCells={quarterCells}
            />
          );
        })}
        <section className="flex flex-col items-center gap-2.5 rounded-card border border-border bg-surface px-4 py-5 text-center pc:flex-row pc:items-center pc:gap-4 pc:px-6 pc:py-6 pc:text-left">
          <CharacterAvatar
            characterKey={view.characterKey}
            characterName={characterName}
            size={56}
          />
          <div className="flex min-w-0 flex-col gap-1">
            <p className="text-caption leading-[19px] font-bold text-muted">
              마무리 한마디
            </p>
            <p className="text-[18px] leading-7 font-extrabold wrap-anywhere pc:text-[19px] pc:leading-[29px]">
              “{view.report.closing}”
            </p>
          </div>
        </section>
        <p className="text-center text-label leading-[21px] text-muted pc:text-[15px] pc:leading-[22px]">
          본 결과는 참고용이며 전화상담을 대체하지 않습니다.
        </p>
        <section className="flex flex-col gap-3 rounded-card bg-brand px-4 py-5 text-on-brand pc:flex-row pc:items-center pc:gap-4 pc:p-6">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5 pc:gap-1.5">
            <p className="text-[18px] leading-[26px] font-extrabold pc:text-[19px] pc:leading-7">
              사람 선생님께 직접 들어 보세요
            </p>
            <p className="text-label leading-[21px] text-brand-soft">
              쪽집게천사 선생님이 예약한 시간에 전화로 더 자세히 풀어 드려요.
            </p>
          </div>
          <Link
            href="/consult"
            className={`flex h-[52px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-surface px-5 text-[16px] leading-6 font-extrabold text-brand pc:px-[22px] ${focus}`}
          >
            <Phone size={18} aria-hidden="true" />
            전화상담 예약하기
          </Link>
        </section>
      </main>
    </div>
  );
}
