import {
  splitHighlight,
  splitParagraphs,
} from "@/lib/ai-saju/report-highlight";
import { reportReadingClass } from "@/components/ai-saju/report/report-text";

export function HighlightText({
  text,
  highlight,
}: {
  text: string;
  highlight?: string;
}) {
  const paragraphs = splitParagraphs(text);
  return (
    <>
      {paragraphs.map((paragraph, index) => {
        const parts = splitHighlight(paragraph, highlight);
        return (
          <p
            key={index}
            className={`${reportReadingClass} desk:text-[17px] desk:leading-[29px]`}
          >
            {parts.before}
            {parts.mark ? <b className="font-bold">{parts.mark}</b> : null}
            {parts.after}
          </p>
        );
      })}
    </>
  );
}
