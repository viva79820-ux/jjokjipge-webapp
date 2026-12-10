import { tenGodCopy } from "@/lib/ai-saju/newyear-preview-copy";
import type { TenGod } from "@/lib/saju";

const sentences = new Intl.Segmenter("ko", { granularity: "sentence" });
const terms = new RegExp(Object.keys(tenGodCopy).join("|"), "g");

export function reportSummaryText(summary: string) {
  const first = sentences.segment(summary)[Symbol.iterator]().next()
    .value?.segment;
  if (
    !first ||
    !/^저는 AI가 만든 가상 상담사 [^.!?\n]{1,40}(?:입니다|예요)\.$/.test(
      first.trim(),
    )
  ) {
    return summary;
  }
  return summary.slice(first.length).trimStart();
}

export function splitReportBody(body: string) {
  const [lead = "", ...rest] = Array.from(
    sentences.segment(body.trim()),
    ({ segment }) => segment.trim(),
  ).filter(Boolean);
  const paragraphs = [];
  for (let index = 0; index < rest.length; index += 2) {
    paragraphs.push(rest.slice(index, index + 2).join(" "));
  }
  return { lead, preview: paragraphs.slice(0, 2), more: paragraphs.slice(2) };
}

export function firstTermMentions(text: string, seen: Set<TenGod>) {
  return Array.from(text.matchAll(terms)).flatMap(({ 0: word, index }) => {
    const term = word as TenGod;
    // 앞이 한글이면 단어의 일부일 수 있다. 뒤에는 조사가 붙을 수 있다.
    if (seen.has(term) || /[가-힣]/.test(text.charAt(index - 1))) return [];
    if (term === "정인" && /^적/.test(text.slice(index + term.length)))
      return [];
    seen.add(term);
    return [{ term, index, meaning: tenGodCopy[term].meaning }];
  });
}
