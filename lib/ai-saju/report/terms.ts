import { tenGodCopy } from "@/lib/ai-saju/newyear-preview-copy";

// 화면에서 처음 나온 말에만 뜻을 붙인다. 십신 뜻은 미리보기와 같은 문장을 쓴다.
export const reportTermMeanings: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries(tenGodCopy).map(([term, copy]) => [term, copy.meaning]),
  ),
  원국: "타고난 사주",
  비겁: "나와 비슷한 사람과 겨루는 힘",
  식상: "표현하고 일을 펼치는 힘",
  관성: "규칙과 책임을 맡는 힘",
  인성: "배우고 도움을 받는 힘",
};
