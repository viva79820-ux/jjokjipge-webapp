import type { AiJsonRequest } from "@/lib/ai/types";
import { isJsonRecord } from "@/lib/ai/validate";

export type AiMockResponder = (
  request: AiJsonRequest,
) => unknown | Promise<unknown>;

let responder: AiMockResponder | null = null;

export function setMockResponder(next: AiMockResponder | null): void {
  responder = next;
}

function declaredType(schema: Record<string, unknown>): string | null {
  const types = Array.isArray(schema.type) ? schema.type : [schema.type];
  for (const type of types) {
    if (typeof type === "string" && type !== "null") return type;
  }
  return null;
}

function sampleValue(schema: Record<string, unknown>): unknown {
  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    return schema.enum[0];
  }
  const type = declaredType(schema);
  if (type === "string") return "";
  if (type === "number" || type === "integer") return 0;
  if (type === "boolean") return false;
  if (type === "array") return [];
  if (type === "object" || isJsonRecord(schema.properties)) {
    return sampleObject(schema);
  }
  return null;
}

function sampleObject(
  schema: Record<string, unknown>,
): Record<string, unknown> {
  const properties = isJsonRecord(schema.properties) ? schema.properties : {};
  const required = Array.isArray(schema.required)
    ? schema.required.filter((key): key is string => typeof key === "string")
    : [];
  const keys = required.length > 0 ? required : Object.keys(properties);
  const sample: Record<string, unknown> = {};
  for (const key of keys) {
    const child = properties[key];
    if (isJsonRecord(child)) {
      sample[key] = sampleValue(child);
      continue;
    }
    if (isJsonRecord(schema.additionalProperties)) {
      sample[key] = sampleValue(schema.additionalProperties);
      continue;
    }
    if (schema.additionalProperties === false) continue;
    sample[key] = null;
  }
  return sample;
}

const CHAT_MOCK_ANSWER = {
  conclusion: "[mock] 올해는 서두르지 않는 편이 좋아요.",
  reason: "[mock] 올해 흐름이 버티는 쪽에 가깝기 때문이에요.",
  timing: "[mock] 올해는 계절을 나눠 보면 돼요.",
  advice: "[mock] 한 가지부터 천천히 정리해 보면 좋아요.",
  suggested_questions: ["[mock] 가을에는 어때요?"],
};

function chatMockAnswer(): unknown {
  return {
    ...CHAT_MOCK_ANSWER,
    suggested_questions: [...CHAT_MOCK_ANSWER.suggested_questions],
  };
}

const REPORT_HIGHLIGHT = "[mock] 천천히";
const REPORT_SENTENCE = `${REPORT_HIGHLIGHT} 살피면 돼요. `;
const REPORT_ANSWER = "[mock] 한 가지부터 보면 돼요. ";
const REPORT_KEYWORDS = [
  "준비",
  "시작",
  "확장",
  "점검",
  "쉼",
  "돌봄",
  "정리",
  "거둠",
  "살핌",
  "다짐",
  "보탬",
  "매듭",
];
const REPORT_TONES = ["good", "steady", "care"];
const REPORT_QUARTER_TASKS = [
  "[mock] 2~4월 준비",
  "[mock] 5~7월 기록",
  "[mock] 8~10월 쉼",
  "[mock] 11월~1월 정리",
];

function fillText(sentence: string, min: number, max: number): string {
  let text = sentence;
  while (text.length < min) text += sentence;
  if (text.length > max) return text.slice(0, max);
  return text;
}

function reportMaterial(request: AiJsonRequest): {
  toc: string[];
  newyear: boolean;
} {
  const user = request.messages.find((message) => message.role === "user");
  const content = user?.content ?? "";
  const start = content.indexOf("{");
  const end = content.lastIndexOf("}");
  if (start < 0 || end <= start) return { toc: [], newyear: false };
  try {
    const material = JSON.parse(content.slice(start, end + 1));
    if (!isJsonRecord(material)) return { toc: [], newyear: false };
    const toc = Array.isArray(material.toc) ? material.toc : [];
    if (toc.some((item) => typeof item !== "string")) {
      return { toc: [], newyear: false };
    }
    return {
      toc,
      newyear: Array.isArray(material.month_flows),
    };
  } catch {
    return { toc: [], newyear: false };
  }
}

function reportMockAnswer(request: AiJsonRequest): unknown {
  const material = reportMaterial(request);
  return {
    title: "[mock] 올해의 흐름",
    headline: "[mock] 올해는 천천히",
    summary: fillText(REPORT_SENTENCE, 50, 600),
    summary_highlight: REPORT_HIGHLIGHT,
    sections: material.toc.map((heading) => ({
      heading,
      body: fillText(REPORT_SENTENCE, 200, 1200),
      highlight: REPORT_HIGHLIGHT,
      question: "[mock] 올해는 어떤가요?",
      answer: fillText(REPORT_ANSWER, 80, 600),
    })),
    months: material.newyear
      ? REPORT_KEYWORDS.map((keyword, index) => ({
          keyword,
          tone: REPORT_TONES[index % REPORT_TONES.length],
        }))
      : [],
    quarters: material.newyear
      ? REPORT_QUARTER_TASKS.map((task) => ({ task }))
      : [],
    closing: "[mock] 천천히 가면 돼요.",
  };
}

export async function mockJson(request: AiJsonRequest): Promise<unknown> {
  if (responder) return responder(request);
  if (request.schemaName === "saju_chat_answer") return chatMockAnswer();
  if (request.schemaName === "saju_report") return reportMockAnswer(request);
  return sampleValue(request.schema);
}
