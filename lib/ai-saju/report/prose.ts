import { reportTermMeanings } from "@/lib/ai-saju/report/terms";

const sentences = new Intl.Segmenter("ko", { granularity: "sentence" });
const terms = new RegExp(
  Object.keys(reportTermMeanings)
    .sort((left, right) => right.length - left.length)
    .join("|"),
  "g",
);
const counselorIntro =
  /AI\s*가상\s*상담사|AI\s*상담사|AI가 만든 가상 상담사|가상\s*상담사(?:입니다|예요|에요|다(?![가-힣]))/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function omitCounselorIntro(text: string) {
  const parts = Array.from(sentences.segment(text), ({ segment }) => segment);
  if (!parts.some((segment) => counselorIntro.test(segment))) return text;
  return parts
    .filter((segment) => !counselorIntro.test(segment))
    .join("")
    .trim();
}

export function omitReportCounselorIntro(content: unknown) {
  if (!isRecord(content)) return content;
  const next: Record<string, unknown> = { ...content };
  for (const key of ["title", "headline", "summary", "closing"]) {
    if (typeof next[key] === "string") {
      next[key] = omitCounselorIntro(next[key]);
    }
  }
  if (Array.isArray(next.sections)) {
    next.sections = next.sections.map((section) => {
      if (!isRecord(section)) return section;
      const copy: Record<string, unknown> = { ...section };
      for (const key of ["body", "question", "answer"]) {
        if (typeof copy[key] === "string") {
          copy[key] = omitCounselorIntro(copy[key]);
        }
      }
      return copy;
    });
  }
  return next;
}

export function reportSummaryText(summary: string) {
  return omitCounselorIntro(summary);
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

export function firstTermMentions(text: string, seen: Set<string>) {
  return Array.from(text.matchAll(terms)).flatMap(({ 0: word, index }) => {
    const meaning = reportTermMeanings[word];
    // 앞이 한글이면 단어의 일부일 수 있다. 뒤에는 조사가 붙을 수 있다.
    if (!meaning || seen.has(word) || /[가-힣]/.test(text.charAt(index - 1))) {
      return [];
    }
    if (word === "정인" && /^적/.test(text.slice(index + word.length))) {
      return [];
    }
    seen.add(word);
    return [{ term: word, index, meaning }];
  });
}
