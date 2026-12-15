import { CharacterAvatar } from "@/components/ai-saju/shell/character-avatar";
import type { ReportVisualData } from "@/lib/ai-saju/report/visual-data";
import { splitParagraphs } from "@/lib/ai-saju/report-highlight";
import { omitCounselorIntro } from "@/lib/ai-saju/report/prose";
import { ChapterEvidence } from "./chapter-evidence";
import { ChapterIcon } from "./chapter-icons";
import { ChapterProse } from "./chapter-prose";
import { MonthGrid } from "./month-grid";
import { QuarterList } from "./quarter-list";
import type {
  ReportCharacterKey,
  ReportMonthCell,
  ReportQuarterCell,
  ReportSection,
} from "./report-text";

export function SectionBlock({
  index,
  section,
  productSlug,
  characterKey,
  characterName,
  visuals,
  quarterCells,
  monthCells,
}: {
  index: number;
  section: ReportSection;
  productSlug: string;
  characterKey: ReportCharacterKey;
  characterName: string;
  visuals: ReportVisualData | null;
  quarterCells: readonly ReportQuarterCell[] | null;
  monthCells: readonly ReportMonthCell[] | null;
}) {
  const id = `s${index + 1}`;
  return (
    <section
      id={id}
      tabIndex={-1}
      aria-labelledby={`${id}-heading`}
      className="flex min-w-0 flex-col gap-3 rounded-card border border-border bg-surface p-3 focus-visible:outline-2 focus-visible:outline-brand @3xl/app:p-4 desk:scroll-mt-6 desk:gap-4 desk:p-6"
    >
      <p className="hidden text-caption font-extrabold text-brand desk:block">
        {index + 1}장
      </p>
      <h3
        id={`${id}-heading`}
        className="flex items-center gap-2 text-title font-bold desk:-mt-2 desk:text-[22px] desk:leading-[30px]"
      >
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-brand text-label font-bold text-on-brand desk:hidden">
          {index + 1}
        </span>
        <span className="inline-flex shrink-0 desk:hidden">
          <ChapterIcon productSlug={productSlug} index={index} />
        </span>
        <span className="min-w-0 wrap-anywhere">{section.heading}</span>
      </h3>
      <ChapterProse body={section.body} highlight={section.highlight} />
      <ChapterEvidence
        data={visuals}
        productSlug={productSlug}
        index={index}
        hideMonthTimeline={monthCells !== null}
      />
      {monthCells ? (
        <div className="hidden desk:block">
          <MonthGrid cells={monthCells} />
        </div>
      ) : null}
      {quarterCells ? <QuarterList cells={quarterCells} /> : null}
      <div className="flex min-w-0 flex-col gap-2 rounded-input border border-border bg-background p-3 wrap-anywhere">
        <div className="ml-4 rounded-input bg-brand-soft p-3">
          <p className="text-caption font-bold text-brand-deep">질문</p>
          <p className="text-body font-bold">{section.question}</p>
        </div>
        <div className="flex items-start gap-2">
          <CharacterAvatar
            characterKey={characterKey}
            characterName={characterName}
            size={32}
          />
          <div className="min-w-0 space-y-1 rounded-input border border-border bg-surface p-3">
            <p className="text-caption font-bold text-brand-deep">
              {characterName}의 답
            </p>
            {splitParagraphs(omitCounselorIntro(section.answer)).map(
              (paragraph, index) => (
                <p
                  key={index}
                  className="text-body desk:text-[17px] desk:leading-[29px]"
                >
                  {paragraph}
                </p>
              ),
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
