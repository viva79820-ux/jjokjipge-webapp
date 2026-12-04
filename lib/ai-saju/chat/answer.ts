// 대화 답 JSON의 칸을 검사하고, 화면으로 보낼 때 잠금 칸을 뺀다. AI를 호출하지 않는다.

export const CHAT_PROMPT_VERSION = "chat-v1";

export const CHAT_SCHEMA_NAME = "saju_chat_answer";

const CONCLUSION_LIMIT = 60;
const SUGGESTED_QUESTION_LIMIT = 30;
const SUGGESTED_QUESTION_COUNT = 3;

const suggestedQuestionSchema = {
  type: "string",
};

export const CHAT_ANSWER_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  properties: {
    conclusion: { type: "string" },
    reason: { type: "string" },
    timing: { type: "string" },
    advice: { type: "string" },
    suggested_questions: {
      type: "array",
      items: suggestedQuestionSchema,
    },
  },
  required: ["conclusion", "reason", "timing", "advice", "suggested_questions"],
};

export type SajuChatAnswer = {
  conclusion: string;
  reason: string;
  timing: string;
  advice: string;
  suggested_questions: string[];
};

export type ChatAnswerParseResult =
  | { ok: true; answer: SajuChatAnswer; warnings: string[] }
  | { ok: false; reason: "empty_conclusion" | "invalid_shape" };

export type SajuChatMessageView =
  | {
      conclusion: string;
      suggested_questions: string[];
      locked: true;
    }
  | {
      conclusion: string;
      reason: string;
      timing: string;
      advice: string;
      suggested_questions: string[];
      locked: false;
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fail(
  reason: "empty_conclusion" | "invalid_shape",
): ChatAnswerParseResult {
  return { ok: false, reason };
}

function readText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return value.trim();
}

export function parseChatAnswer(data: unknown): ChatAnswerParseResult {
  if (!isRecord(data)) return fail("invalid_shape");
  const conclusion = readText(data.conclusion);
  const reason = readText(data.reason);
  const timing = readText(data.timing);
  const advice = readText(data.advice);
  const questions = data.suggested_questions;
  if (
    conclusion === null ||
    reason === null ||
    timing === null ||
    advice === null ||
    !Array.isArray(questions)
  ) {
    return fail("invalid_shape");
  }
  if (conclusion === "") return fail("empty_conclusion");

  const warnings: string[] = [];
  let clippedConclusion = conclusion;
  if (clippedConclusion.length > CONCLUSION_LIMIT) {
    warnings.push("conclusion_length");
    clippedConclusion = clippedConclusion.slice(0, CONCLUSION_LIMIT);
  }

  const cleaned: string[] = [];
  let trimmedQuestion = false;
  for (const item of questions) {
    const text = readText(item);
    if (text === null) return fail("invalid_shape");
    if (text === "") continue;
    if (text.length > SUGGESTED_QUESTION_LIMIT) {
      trimmedQuestion = true;
      cleaned.push(text.slice(0, SUGGESTED_QUESTION_LIMIT));
      continue;
    }
    cleaned.push(text);
  }
  if (trimmedQuestion) warnings.push("suggested_question_length");

  let suggested = cleaned;
  if (cleaned.length > SUGGESTED_QUESTION_COUNT) {
    warnings.push("suggested_questions_count");
    suggested = cleaned.slice(0, SUGGESTED_QUESTION_COUNT);
  }

  return {
    ok: true,
    answer: {
      conclusion: clippedConclusion,
      reason,
      timing,
      advice,
      suggested_questions: suggested,
    },
    warnings,
  };
}

// 저장은 답 전체를 두고, 화면에는 상담권이 있을 때만 이유·시기·조언을 보낸다.
export function toChatMessageView(
  answer: SajuChatAnswer,
  options: { unlocked: boolean },
): SajuChatMessageView {
  const suggested = answer.suggested_questions.slice();
  if (!options.unlocked) {
    return {
      conclusion: answer.conclusion,
      suggested_questions: suggested,
      locked: true,
    };
  }
  return {
    conclusion: answer.conclusion,
    reason: answer.reason,
    timing: answer.timing,
    advice: answer.advice,
    suggested_questions: suggested,
    locked: false,
  };
}
