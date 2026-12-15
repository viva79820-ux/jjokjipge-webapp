import type { ReportMonthCell } from "@/components/ai-saju/report/report-text";

const toneClass = {
  good: "border border-transparent bg-brand text-on-brand",
  steady: "border border-transparent bg-brand-soft text-brand-deep",
  care: "border border-border bg-surface text-foreground",
} as const;

export function MonthGrid({ cells }: { cells: readonly ReportMonthCell[] }) {
  return (
    <div className="flex flex-col gap-3.5">
      <div className="grid grid-cols-4 gap-1.5 pc:grid-cols-6 desk:grid-cols-6 desk:gap-2">
        {cells.map((cell, index) => (
          <p
            key={`${cell.label}-${index}`}
            className={`min-w-0 rounded-[10px] py-2 text-center text-caption leading-[18px] font-bold desk:rounded-input desk:px-2.5 desk:py-2.5 desk:text-left ${toneClass[cell.tone]}`}
          >
            {cell.label}
            <br />
            {cell.keyword}
          </p>
        ))}
      </div>
      <p className="text-caption leading-[19px] text-muted">
        사주의 한 해는 입춘(2월 4일 무렵)부터 시작해요. 그래서 2월부터 이듬해
        1월까지 보여 드려요.
      </p>
    </div>
  );
}
