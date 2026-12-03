// 06 화면은 splitParagraphs로 문단을 나눈 뒤 문단마다 splitHighlight를 써서, 핵심 문구가 들어 있는 문단만 굵게 한다.

export function splitHighlight(
  text: string,
  highlight?: string,
): { before: string; mark: string | null; after: string } {
  if (!highlight || !text.includes(highlight)) {
    return { before: text, mark: null, after: "" };
  }
  const index = text.indexOf(highlight);
  return {
    before: text.slice(0, index),
    mark: highlight,
    after: text.slice(index + highlight.length),
  };
}

export function splitParagraphs(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== "");
}
