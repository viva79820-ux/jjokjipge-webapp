import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import {
  firstTermMentions,
  omitCounselorIntro,
  splitReportBody,
} from "@/lib/ai-saju/report/prose";
import { TermNote } from "./term-note";

export function ChapterProse({
  body,
  highlight,
}: {
  body: string;
  highlight?: string;
}) {
  const { lead, preview, more } = splitReportBody(omitCounselorIntro(body));
  const seen = new Set<string>();
  const emphasized = highlight
    ? [lead, ...preview, ...more].findIndex((text) => text.includes(highlight))
    : -1;

  function render(text: string, paragraph: number) {
    const start =
      paragraph === emphasized && highlight ? text.indexOf(highlight) : -1;
    const end = start + (highlight?.length ?? 0);

    function segment(from: number, to: number) {
      if (start < 0 || to <= start || from >= end) return text.slice(from, to);
      return (
        <>
          {text.slice(from, Math.max(from, start))}
          <strong>
            {text.slice(Math.max(from, start), Math.min(to, end))}
          </strong>
          {text.slice(Math.min(to, end), to)}
        </>
      );
    }

    const parts: ReactNode[] = [];
    let cursor = 0;
    for (const { term, index, meaning } of firstTermMentions(text, seen)) {
      const next = index + term.length;
      parts.push(segment(cursor, index));
      parts.push(
        <TermNote key={index} meaning={meaning}>
          {segment(index, next)}
        </TermNote>,
      );
      cursor = next;
    }
    parts.push(segment(cursor, text.length));
    return parts;
  }

  const leadParts = render(lead, 0);
  const previewParts = preview.map((text, index) => render(text, index + 1));
  const moreParts = more.map((text, index) =>
    render(text, index + preview.length + 1),
  );
  return (
    <div className="flex min-w-0 flex-col gap-3 break-keep wrap-anywhere">
      <div className="rounded-input bg-brand-soft p-3">
        <p className="text-caption font-bold text-brand-deep">핵심 한 줄</p>
        <p className="mt-1 text-title font-bold">{leadParts}</p>
      </div>
      {previewParts.map((paragraph, index) => (
        <p
          key={index}
          className="text-body desk:text-[17px] desk:leading-[29px]"
        >
          {paragraph}
        </p>
      ))}
      {more.length > 0 ? (
        <details className="group flex flex-col gap-3">
          <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 self-start rounded-full border border-brand px-4 text-label font-bold text-brand-deep group-open:order-last focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
            <span className="group-open:hidden">더 읽기</span>
            <span className="hidden group-open:inline">접기</span>
            <ChevronDown
              size={16}
              aria-hidden="true"
              className="group-open:rotate-180"
            />
          </summary>
          <div className="space-y-3 text-body desk:text-[17px] desk:leading-[29px]">
            {moreParts.map((paragraph, index) => (
              <p key={index}>{paragraph}</p>
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}
