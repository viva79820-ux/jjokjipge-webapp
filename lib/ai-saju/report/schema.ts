// 결과지 JSON의 칸과 길이를 검사한다. AI를 호출하지 않는다.

import { validateJsonSchema } from "@/lib/ai/validate";

export type ReportProductSlug =
  | "love-marriage"
  | "newyear"
  | "traditional-saju";

export const TRADITIONAL_SAJU_TOC = [
  "기질과 강점",
  "직업·사업",
  "재물과 소비",
  "계약·문서",
  "올해 흐름과 실천 조언",
] as const;

export const REPORT_SCHEMA_NAME = "saju_report";

const sectionSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    heading: { type: "string" },
    body: { type: "string" },
    highlight: { type: "string" },
    question: { type: "string" },
    answer: { type: "string" },
  },
  required: ["heading", "body", "highlight", "question", "answer"],
};

const monthSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    keyword: { type: "string" },
    tone: { type: "string", enum: ["good", "steady", "care"] },
  },
  required: ["keyword", "tone"],
};

const quarterSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    task: { type: "string" },
  },
  required: ["task"],
};

export const REPORT_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  properties: {
    title: { type: "string" },
    headline: { type: "string" },
    summary: { type: "string" },
    summary_highlight: { type: "string" },
    sections: {
      type: "array",
      items: sectionSchema,
    },
    months: {
      type: "array",
      items: monthSchema,
    },
    quarters: {
      type: "array",
      items: quarterSchema,
    },
    closing: { type: "string" },
  },
  required: [
    "title",
    "headline",
    "summary",
    "summary_highlight",
    "sections",
    "months",
    "quarters",
    "closing",
  ],
};

export type SajuReportSection = {
  heading: string;
  body: string;
  highlight?: string;
  question: string;
  answer: string;
};

export type SajuReportMonth = {
  keyword: string;
  tone: "good" | "steady" | "care";
};

export type SajuReportQuarter = {
  task: string;
};

// 화면이 읽는 타입은 예전 저장본도 받는다. 새 응답의 필수 칸은 validateReportContent가 본다.
export type SajuReportContent = {
  title: string;
  headline?: string;
  summary: string;
  summary_highlight?: string;
  sections: SajuReportSection[];
  months?: SajuReportMonth[];
  quarters?: SajuReportQuarter[];
  closing: string;
};

export type ReportContentResult =
  { ok: true; warnings: string[] } | { ok: false; reason: string };

const TOC_LENGTH = 5;
const MONTH_TONES = new Set(["good", "steady", "care"]);

const TEXT_LIMIT = {
  title: [1, 40],
  headline: [5, 40],
  summary: [50, 600],
  summaryHighlight: [2, 30],
  body: [200, 1200],
  highlight: [2, 30],
  question: [5, 80],
  answer: [80, 600],
  closing: [1, 200],
  keyword: [1, 4],
  task: [2, 30],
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

function warnMonths(
  months: unknown[],
  expectCount: number,
  warnings: string[],
) {
  if (months.length !== expectCount) warnings.push("months_count");
  for (const month of months) {
    if (!isRecord(month)) {
      warnings.push("month_shape");
      continue;
    }
    const keyword = month.keyword;
    const tone = month.tone;
    if (typeof keyword !== "string" || typeof tone !== "string") {
      warnings.push("month_shape");
      continue;
    }
    if (!inRange(keyword, TEXT_LIMIT.keyword[0], TEXT_LIMIT.keyword[1])) {
      warnings.push("keyword_length");
    }
    if (!MONTH_TONES.has(tone)) warnings.push("month_tone");
  }
}

function warnQuarters(
  quarters: unknown[],
  expectCount: number,
  warnings: string[],
) {
  if (quarters.length !== expectCount) warnings.push("quarters_count");
  for (const quarter of quarters) {
    if (!isRecord(quarter)) {
      warnings.push("quarter_shape");
      continue;
    }
    const task = quarter.task;
    if (typeof task !== "string") {
      warnings.push("quarter_shape");
      continue;
    }
    if (!inRange(task, TEXT_LIMIT.task[0], TEXT_LIMIT.task[1])) {
      warnings.push("task_length");
    }
  }
}

export function validateReportContent(
  content: unknown,
  toc: string[],
  productSlug: ReportProductSlug,
): ReportContentResult {
  const traditional = productSlug === "traditional-saju";
  if (
    !traditional &&
    productSlug !== "love-marriage" &&
    productSlug !== "newyear"
  ) {
    return fail("product_slug");
  }
  if (!Array.isArray(toc) || toc.length !== TOC_LENGTH) {
    return fail("toc_count");
  }
  if (!toc.every((item) => typeof item === "string")) {
    return fail("toc_count");
  }
  if (
    traditional &&
    TRADITIONAL_SAJU_TOC.some((heading, index) => heading !== toc[index])
  ) {
    return fail("heading_mismatch");
  }
  if (!isRecord(content)) return fail("invalid_shape");
  if (traditional && validateJsonSchema(REPORT_SCHEMA, content)) {
    return fail("invalid_shape");
  }

  const title = content.title;
  const headline = content.headline;
  const summary = content.summary;
  const summaryHighlight = content.summary_highlight;
  const closing = content.closing;
  const sections = content.sections;
  const months = content.months;
  const quarters = content.quarters;
  if (
    typeof title !== "string" ||
    typeof headline !== "string" ||
    typeof summary !== "string" ||
    typeof summaryHighlight !== "string" ||
    typeof closing !== "string" ||
    !Array.isArray(sections) ||
    !Array.isArray(months) ||
    !Array.isArray(quarters)
  ) {
    return fail("invalid_shape");
  }
  if (sections.length !== toc.length) return fail("toc_count");

  const warnings: string[] = [];
  for (let index = 0; index < toc.length; index += 1) {
    const section = sections[index];
    if (!isRecord(section)) return fail("invalid_shape");
    const heading = section.heading;
    const body = section.body;
    const highlight = section.highlight;
    const question = section.question;
    const answer = section.answer;
    if (
      typeof heading !== "string" ||
      typeof body !== "string" ||
      typeof highlight !== "string" ||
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
    if (!inRange(highlight, TEXT_LIMIT.highlight[0], TEXT_LIMIT.highlight[1])) {
      warnings.push("highlight_length");
    }
    if (!body.includes(highlight)) warnings.push("highlight_not_in_body");
  }

  const titleReason = checkText(
    title,
    TEXT_LIMIT.title[0],
    TEXT_LIMIT.title[1],
    "title_length",
  );
  if (titleReason) return fail(titleReason);
  if (!inRange(headline, TEXT_LIMIT.headline[0], TEXT_LIMIT.headline[1])) {
    warnings.push("headline_length");
  }
  const summaryReason = checkText(
    summary,
    TEXT_LIMIT.summary[0],
    TEXT_LIMIT.summary[1],
    "summary_length",
  );
  if (summaryReason) return fail(summaryReason);
  if (
    !inRange(
      summaryHighlight,
      TEXT_LIMIT.summaryHighlight[0],
      TEXT_LIMIT.summaryHighlight[1],
    )
  ) {
    warnings.push("summary_highlight_length");
  }
  if (!summary.includes(summaryHighlight)) {
    warnings.push("summary_highlight_not_in_summary");
  }
  const closingReason = checkText(
    closing,
    TEXT_LIMIT.closing[0],
    TEXT_LIMIT.closing[1],
    "closing_length",
  );
  if (closingReason) return fail(closingReason);

  if (traditional) {
    if (months.length > 0) return fail("months_count");
    if (quarters.length > 0) return fail("quarters_count");
    return { ok: true, warnings };
  }
  const monthCount = productSlug === "newyear" ? 12 : 0;
  const quarterCount = productSlug === "newyear" ? 4 : 0;
  warnMonths(months, monthCount, warnings);
  warnQuarters(quarters, quarterCount, warnings);
  return { ok: true, warnings };
}
