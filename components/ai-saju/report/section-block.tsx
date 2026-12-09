import { ChevronDown } from "lucide-react";
import { CharacterAvatar } from "@/components/ai-saju/shell/character-avatar";
import { HighlightText } from "@/components/ai-saju/report/highlight-text";
import { MonthGrid } from "@/components/ai-saju/report/month-grid";
import { QuarterList } from "@/components/ai-saju/report/quarter-list";
import {
  reportReadingClass,
  type ReportCharacterKey,
  type ReportMonthCell,
  type ReportQuarterCell,
  type ReportSection,
} from "@/components/ai-saju/report/report-text";
import { splitParagraphs } from "@/lib/ai-saju/report-highlight";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

export function SectionBlock({
  id,
  number,
  section,
  characterKey,
  characterName,
  open,
  onOpen,
  monthCells,
  quarterCells,
}: {
  id: string;
  number: number;
  section: ReportSection;
  characterKey: ReportCharacterKey;
  characterName: string;
  open: boolean;
  onOpen: () => void;
  monthCells: readonly ReportMonthCell[] | null;
  quarterCells: readonly ReportQuarterCell[] | null;
}) {
  const cardClass = open
    ? "flex flex-col gap-3.5 rounded-card border border-border bg-surface px-4 py-5 pc:px-6 pc:py-6"
    : "flex flex-col gap-3.5 rounded-card border border-border bg-surface px-4 py-5 pc:hidden";
  return (
    <section id={id} className="min-w-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={onOpen}
        className={
          open
            ? "hidden"
            : `hidden w-full cursor-pointer items-center gap-3 rounded-card border border-border bg-surface px-6 py-[18px] text-left pc:flex ${focus}`
        }
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-soft text-label font-extrabold text-brand-deep">
          {number}
        </span>
        <span className="min-w-0 flex-1 text-[18px] leading-6 font-extrabold wrap-anywhere">
          {section.heading}
        </span>
        <span className="shrink-0 text-caption font-extrabold text-brand">
          펼치기
        </span>
        <ChevronDown
          size={20}
          aria-hidden="true"
          className="shrink-0 text-brand"
        />
      </button>
      <div className={cardClass}>
        <h3 className="flex items-center gap-2.5 text-[19px] leading-[26px] font-extrabold pc:text-title pc:leading-7">
          <span className="flex size-[30px] shrink-0 items-center justify-center rounded-full bg-brand text-label font-extrabold text-on-brand pc:size-8">
            {number}
          </span>
          <span className="min-w-0 wrap-anywhere">{section.heading}</span>
        </h3>
        <HighlightText text={section.body} highlight={section.highlight} />
        {monthCells ? <MonthGrid cells={monthCells} /> : null}
        {quarterCells ? <QuarterList cells={quarterCells} /> : null}
        <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-background p-3.5 pc:gap-2.5 pc:p-4">
          <div>
            <p className="text-fine font-extrabold text-muted">질문</p>
            <p className="text-[16px] leading-6 font-extrabold wrap-anywhere pc:text-[17px] pc:leading-[26px]">
              {section.question}
            </p>
          </div>
          <div className="flex gap-2 pc:gap-2.5">
            <span className="pc:hidden">
              <CharacterAvatar
                characterKey={characterKey}
                characterName={characterName}
                size={28}
              />
            </span>
            <span className="hidden pc:inline-flex">
              <CharacterAvatar
                characterKey={characterKey}
                characterName={characterName}
                size={32}
              />
            </span>
            <div className="min-w-0">
              <p className="text-fine font-extrabold wrap-anywhere text-brand">
                {characterName}의 답
              </p>
              {splitParagraphs(section.answer).map((paragraph, index) => (
                <p key={index} className={reportReadingClass}>
                  {paragraph}
                </p>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
