// 대화 답 JSON의 칸을 검사하고, 화면으로 보낼 때 잠금 칸을 뺀다. AI를 호출하지 않는다.

import type { ChatMessageView } from "@/components/ai-saju/chat/types";

export const CHAT_PROMPT_VERSION = "chat-v5";

export const CHAT_SCHEMA_NAME = "saju_chat_answer";

const CONCLUSION_LIMIT = 60;
const SUGGESTED_QUESTION_LIMIT = 30;
const SUGGESTED_QUESTION_COUNT = 3;

const suggestedQuestionSchema = {
  type: "string",
  description: "손님 상황에 맞는 다음 질문 한 개, 30자 이내.",
};

export const CHAT_ANSWER_SCHEMA: Record<string, unknown> = {
  type: "object",
  description: "결론·이유·시기·조언을 합쳐 160~300자를 목표로 한다.",
  additionalProperties: false,
  properties: {
    conclusion: {
      type: "string",
      description:
        "손님 질문의 낱말로 방향을 먼저 말하는 한 문장, 60자 이내. 말투에 맞는 이미지 하나. 자기소개는 넣지 않는다.",
    },
    reason: {
      type: "string",
      description:
        "70~110자. 사주 근거 하나를 생활 말로 푼다. 용어는 같은 문장에서 뜻을 푼다. 관련 근거가 없으면 손님이 말한 상황을 바탕으로 설명한다.",
    },
    timing: {
      type: "string",
      description:
        "근거가 있을 때만 계절이나 몇 월 단위로 20~40자. 근거가 없으면 빈 문자열.",
    },
    advice: {
      type: "string",
      description: "50~90자. 오늘이나 이번 주에 할 수 있는 행동 하나.",
    },
    suggested_questions: {
      type: "array",
      description: "다음에 궁금해할 질문 1~2개. 칸은 0개에서 3개.",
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

// 저장은 답 전체를 두고, 잠긴 응답의 답변 내용은 결론만 보낸다.
export function toChatMessageView(
  answer: SajuChatAnswer,
  options: { unlocked: boolean; id?: string; createdAt?: string },
): ChatMessageView {
  const view: ChatMessageView = {
    id: options.id ?? "",
    role: "assistant",
    conclusion: answer.conclusion,
    locked: !options.unlocked,
    createdAt: options.createdAt ?? "",
  };
  if (!options.unlocked) return view;
  return {
    ...view,
    reason: answer.reason,
    timing: answer.timing,
    advice: answer.advice,
    suggestedQuestions: answer.suggested_questions.slice(),
  };
}
