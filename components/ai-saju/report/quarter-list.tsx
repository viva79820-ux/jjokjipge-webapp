import type { ReportQuarterCell } from "@/components/ai-saju/report/report-text";

export function QuarterList({
  cells,
}: {
  cells: readonly ReportQuarterCell[];
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-border text-body leading-[22px] desk:rounded-card desk:text-[17px] desk:leading-[29px]">
      {cells.map((cell, index) => (
        <div
          key={`${cell.label}-${index}`}
          className={`grid grid-cols-[64px_minmax(0,1fr)] px-3 py-2.5 desk:px-3.5 ${index > 0 ? "border-t border-border" : ""}`}
        >
          <b className="font-bold text-brand">{cell.label}</b>
          <span className="min-w-0 wrap-anywhere">{cell.task}</span>
        </div>
      ))}
    </div>
  );
}
