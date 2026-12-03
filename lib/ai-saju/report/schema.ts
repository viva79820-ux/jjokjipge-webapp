// 결과지 JSON의 칸과 길이를 검사한다. AI를 호출하지 않는다.

export const REPORT_SCHEMA_NAME = "saju_report";

const sectionSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    heading: { type: "string" },
    body: { type: "string" },
    question: { type: "string" },
    answer: { type: "string" },
  },
  required: ["heading", "body", "question", "answer"],
};

export const REPORT_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  properties: {
    title: { type: "string" },
    summary: { type: "string" },
    sections: {
      type: "array",
      items: sectionSchema,
    },
    closing: { type: "string" },
  },
  required: ["title", "summary", "sections", "closing"],
};

export type SajuReportSection = {
  heading: string;
  body: string;
  question: string;
  answer: string;
};

export type SajuReportContent = {
  title: string;
  summary: string;
  sections: SajuReportSection[];
  closing: string;
};

export type ReportContentResult = { ok: true } | { ok: false; reason: string };

const TOC_LENGTH = 5;

const TEXT_LIMIT = {
  title: [1, 40],
  summary: [50, 600],
  body: [200, 1200],
  question: [5, 80],
  answer: [80, 600],
  closing: [1, 200],
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fail(reason: string): ReportContentResult {
  return { ok: false, reason };
}

function inRange(value: string, min: number, max: number) {
  return value.length >= min && value.length <= max;
}

function checkText(
  value: string,
  min: number,
  max: number,
  lengthReason: string,
): string | null {
  if (value === "") return "empty_text";
  if (!inRange(value, min, max)) return lengthReason;
  return null;
}

export function validateReportContent(
  content: unknown,
  toc: string[],
): ReportContentResult {
  if (!Array.isArray(toc) || toc.length !== TOC_LENGTH) {
    return fail("toc_count");
  }
  if (!toc.every((item) => typeof item === "string")) {
    return fail("toc_count");
  }
  if (!isRecord(content)) return fail("invalid_shape");

  const title = content.title;
  const summary = content.summary;
  const closing = content.closing;
  const sections = content.sections;
  if (
    typeof title !== "string" ||
    typeof summary !== "string" ||
    typeof closing !== "string" ||
    !Array.isArray(sections)
  ) {
    return fail("invalid_shape");
  }
  if (sections.length !== toc.length) return fail("toc_count");

  for (let index = 0; index < toc.length; index += 1) {
    const section = sections[index];
    if (!isRecord(section)) return fail("invalid_shape");
    const heading = section.heading;
    const body = section.body;
    const question = section.question;
    const answer = section.answer;
    if (
      typeof heading !== "string" ||
      typeof body !== "string" ||
      typeof question !== "string" ||
      typeof answer !== "string"
    ) {
      return fail("invalid_shape");
    }
    if (heading === "" || body === "" || question === "" || answer === "") {
      return fail("empty_text");
    }
    if (heading !== toc[index]) return fail("heading_mismatch");
    const bodyReason = checkText(
      body,
      TEXT_LIMIT.body[0],
      TEXT_LIMIT.body[1],
      "body_length",
    );
    if (bodyReason) return fail(bodyReason);
    const questionReason = checkText(
      question,
      TEXT_LIMIT.question[0],
      TEXT_LIMIT.question[1],
      "question_length",
    );
    if (questionReason) return fail(questionReason);
    const answerReason = checkText(
      answer,
      TEXT_LIMIT.answer[0],
      TEXT_LIMIT.answer[1],
      "answer_length",
    );
    if (answerReason) return fail(answerReason);
  }

  const titleReason = checkText(
    title,
    TEXT_LIMIT.title[0],
    TEXT_LIMIT.title[1],
    "title_length",
  );
  if (titleReason) return fail(titleReason);
  const summaryReason = checkText(
    summary,
    TEXT_LIMIT.summary[0],
    TEXT_LIMIT.summary[1],
    "summary_length",
  );
  if (summaryReason) return fail(summaryReason);
  const closingReason = checkText(
    closing,
    TEXT_LIMIT.closing[0],
    TEXT_LIMIT.closing[1],
    "closing_length",
  );
  if (closingReason) return fail(closingReason);

  return { ok: true };
}
