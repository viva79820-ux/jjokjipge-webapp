// 명식과 대화 이력으로 대화 AI 요청을 만든다. AI를 호출하지 않고 DB도 건드리지 않는다.
// 이름, 연락처, 생년월일 원문은 자료에 넣지 않는다.

import type { AiJsonRequest, AiMessage } from "@/lib/ai/types";
import type { SajuChart } from "@/lib/saju/types";

import {
  CHAT_ANSWER_SCHEMA,
  CHAT_SCHEMA_NAME,
  type SajuChatAnswer,
} from "./answer";
import {
  chartSummaryText,
  chatSystemPrompt,
  isSajuChatGender,
  isSajuChatRequestCharacterKey,
  type SajuChatGender,
  type SajuChatRequestCharacterKey,
} from "./prompt";

const HISTORY_TURN_LIMIT = 10;
const QUESTION_LIMIT = 300;

export type SajuChatHistoryTurn =
  { role: "user"; text: string } | ({ role: "assistant" } & SajuChatAnswer);

export type ChatRequestInput = {
  characterKey: SajuChatRequestCharacterKey;
  characterName?: string;
  chart: SajuChart;
  gender: SajuChatGender;
  history: SajuChatHistoryTurn[];
  question: string;
};

export type ChatRequestError =
  | "empty_question"
  | "invalid_chart"
  | "invalid_character"
  | "invalid_gender"
  | "invalid_history";

export type ChatRequestResult =
  { ok: true; request: AiJsonRequest } | { ok: false; error: ChatRequestError };

function reject(error: ChatRequestError): ChatRequestResult {
  return { ok: false, error };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function answerOf(
  turn: SajuChatHistoryTurn & { role: "assistant" },
): SajuChatAnswer {
  return {
    conclusion: turn.conclusion,
    reason: turn.reason,
    timing: turn.timing,
    advice: turn.advice,
    suggested_questions: turn.suggested_questions,
  };
}

function readHistoryTurn(value: unknown): SajuChatHistoryTurn | null {
  if (!isRecord(value)) return null;
  if (value.role === "user") {
    if (typeof value.text !== "string" || value.text.trim() === "") return null;
    return { role: "user", text: value.text };
  }
  if (value.role !== "assistant") return null;
  const questions = value.suggested_questions;
  if (
    typeof value.conclusion !== "string" ||
    value.conclusion.trim() === "" ||
    typeof value.reason !== "string" ||
    typeof value.timing !== "string" ||
    typeof value.advice !== "string" ||
    !Array.isArray(questions)
  ) {
    return null;
  }
  const suggested = questions.filter(
    (item): item is string => typeof item === "string",
  );
  if (suggested.length !== questions.length) return null;
  return {
    role: "assistant",
    conclusion: value.conclusion,
    reason: value.reason,
    timing: value.timing,
    advice: value.advice,
    suggested_questions: suggested,
  };
}

function historyMessage(turn: SajuChatHistoryTurn): AiMessage {
  if (turn.role === "user") {
    return { role: "user", content: turn.text };
  }
  return { role: "assistant", content: JSON.stringify(answerOf(turn)) };
}

export function buildChatRequest(input: ChatRequestInput): ChatRequestResult {
  if (!isRecord(input)) return reject("invalid_character");
  if (
    typeof input.characterKey !== "string" ||
    !isSajuChatRequestCharacterKey(input.characterKey)
  ) {
    return reject("invalid_character");
  }
  if (typeof input.gender !== "string" || !isSajuChatGender(input.gender)) {
    return reject("invalid_gender");
  }
  if (typeof input.question !== "string") return reject("empty_question");
  const question = input.question.trim();
  if (question === "") return reject("empty_question");
  if (!Array.isArray(input.history)) return reject("invalid_history");

  const history: SajuChatHistoryTurn[] = [];
  for (const item of input.history) {
    const turn = readHistoryTurn(item);
    if (!turn) return reject("invalid_history");
    history.push(turn);
  }

  const summary = chartSummaryText(input.chart, input.gender);
  if (!summary) return reject("invalid_chart");

  const clipped =
    question.length > QUESTION_LIMIT
      ? question.slice(0, QUESTION_LIMIT)
      : question;
  const recent = history.slice(-HISTORY_TURN_LIMIT);
  const messages: AiMessage[] = [
    {
      role: "system",
      content: chatSystemPrompt(input.characterKey, input.characterName),
    },
    ...recent.map(historyMessage),
    {
      role: "user",
      content: `[명식 요약]\n${summary}\n\n[질문]\n${clipped}`,
    },
  ];

  return {
    ok: true,
    request: {
      messages,
      schemaName: CHAT_SCHEMA_NAME,
      schema: CHAT_ANSWER_SCHEMA,
      maxOutputTokens: 1024,
      temperature: 0.8,
    },
  };
}
