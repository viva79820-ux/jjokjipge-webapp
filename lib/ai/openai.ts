// 이 파일은 받은 메시지를 그대로 OpenAI로 보낸다.
// 이름, 연락처, 원본 생년월일을 넣지 않는 책임은 호출하는 쪽에 있다.
// 요청 본문과 응답 본문은 로그로 남기지 않는다.

import { postJson, tokenCount } from "@/lib/ai/http";
import type { AiJsonRequest } from "@/lib/ai/types";
import { isJsonRecord } from "@/lib/ai/validate";

const responsesUrl = "https://api.openai.com/v1/responses";

export type ProviderSuccess = {
  text: string;
  inputTokens: number;
  outputTokens: number;
};

export type OpenAiHttpError = {
  status: number;
  type: string | null;
  code: string | null;
  param: string | null;
};

export type ProviderResult =
  | { ok: true; data: ProviderSuccess }
  | {
      ok: false;
      error: "provider_error" | "invalid_json";
      message: string;
      openAiHttpError?: OpenAiHttpError;
    };

type CallOptions = {
  apiKey: string;
  model: string;
  maxOutputTokens?: number;
  signal: AbortSignal;
};

function safeField(value: unknown, pattern: RegExp, apiKey: string) {
  return typeof value === "string" &&
    value === value.trim() &&
    pattern.test(value) &&
    (!apiKey || !value.includes(apiKey))
    ? value
    : null;
}

async function readOpenAiHttpError(
  response: Response,
  apiKey: string,
): Promise<OpenAiHttpError> {
  const payload: unknown = await response.json().catch(() => null);
  const error =
    isJsonRecord(payload) && isJsonRecord(payload.error) ? payload.error : null;
  const identifier = /^[a-z][a-z0-9_]{0,63}$/i;
  const details = {
    status: response.status,
    type: safeField(error?.type, identifier, apiKey),
    code: safeField(error?.code, identifier, apiKey),
    param: safeField(error?.param, /^[a-z][a-z0-9_.[\]]{0,79}$/i, apiKey),
  };
  const requestId = safeField(
    response.headers.get("x-request-id"),
    /^(?!sk-)[a-z0-9][a-z0-9_.-]{0,99}$/i,
    apiKey,
  );
  console.error("openai_http_error", { ...details, requestId });
  return details;
}

function outputText(
  payload: Record<string, unknown>,
): { kind: "text"; text: string } | { kind: "refusal" } | { kind: "missing" } {
  if (!Array.isArray(payload.output)) return { kind: "missing" };
  let refused = false;
  for (const item of payload.output) {
    if (!isJsonRecord(item) || item.type !== "message") continue;
    if (!Array.isArray(item.content)) continue;
    for (const part of item.content) {
      if (!isJsonRecord(part)) continue;
      if (part.type === "output_text" && typeof part.text === "string") {
        return { kind: "text", text: part.text };
      }
      if (part.type === "refusal") refused = true;
    }
  }
  if (refused) return { kind: "refusal" };
  return { kind: "missing" };
}

export async function requestOpenAi(
  request: AiJsonRequest,
  options: CallOptions,
): Promise<ProviderResult> {
  const body: Record<string, unknown> = {
    model: options.model,
    store: false,
    input: request.messages.map((message) => ({
      role: message.role,
      content: message.content,
    })),
    text: {
      format: {
        type: "json_schema",
        name: request.schemaName,
        schema: request.schema,
        strict: true,
      },
    },
  };
  if (options.maxOutputTokens !== undefined) {
    body.max_output_tokens = options.maxOutputTokens;
  }
  const response = await postJson(
    responsesUrl,
    {
      Authorization: `Bearer ${options.apiKey}`,
      "Content-Type": "application/json",
    },
    body,
    options.signal,
    (response) => readOpenAiHttpError(response, options.apiKey),
  );
  if (!response.ok) {
    return {
      ok: false,
      error: "provider_error",
      message: response.message,
      openAiHttpError: response.httpError,
    };
  }
  if (!isJsonRecord(response.payload)) {
    return {
      ok: false,
      error: "provider_error",
      message: "AI 제공자 응답을 읽지 못했습니다.",
    };
  }

  const text = outputText(response.payload);
  if (text.kind === "refusal") {
    return {
      ok: false,
      error: "provider_error",
      message: "AI 제공자가 응답을 거절했습니다.",
    };
  }
  if (text.kind === "missing") {
    return {
      ok: false,
      error: "invalid_json",
      message: "AI 응답이 JSON이 아닙니다.",
    };
  }

  const usage = isJsonRecord(response.payload.usage)
    ? response.payload.usage
    : {};
  return {
    ok: true,
    data: {
      text: text.text,
      inputTokens: tokenCount(usage.input_tokens),
      outputTokens: tokenCount(usage.output_tokens),
    },
  };
}
