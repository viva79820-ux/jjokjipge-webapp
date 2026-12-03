// 이 파일은 받은 메시지를 그대로 Gemini로 보낸다.
// 이름, 연락처, 원본 생년월일을 넣지 않는 책임은 호출하는 쪽에 있다.
// 요청 본문과 응답 본문은 로그로 남기지 않는다.

import { postJson, tokenCount } from "@/lib/ai/http";
import type { AiJsonRequest } from "@/lib/ai/types";
import { isJsonRecord } from "@/lib/ai/validate";

const blockedFinish = new Set([
  "SAFETY",
  "BLOCKLIST",
  "PROHIBITED_CONTENT",
  "SPII",
  "RECITATION",
]);

export type ProviderSuccess = {
  text: string;
  inputTokens: number;
  outputTokens: number;
};

export type ProviderResult =
  | { ok: true; data: ProviderSuccess }
  | { ok: false; error: "provider_error" | "invalid_json"; message: string };

type CallOptions = {
  apiKey: string;
  model: string;
  maxOutputTokens?: number;
  temperature?: number;
  signal: AbortSignal;
};

const thinkingLevels = new Set(["minimal", "low", "medium", "high"]);

function modelId(model: string): string {
  return model.startsWith("models/") ? model.slice("models/".length) : model;
}

function readThinkingLevel(): string {
  const raw = process.env.GEMINI_THINKING_LEVEL?.trim().toLowerCase() ?? "";
  if (thinkingLevels.has(raw)) return raw;
  return "low";
}

function sendsThinkingLevel(model: string): boolean {
  return !modelId(model).startsWith("gemini-2.5");
}

function candidateText(
  payload: Record<string, unknown>,
): { kind: "text"; text: string } | { kind: "blocked" } | { kind: "missing" } {
  const feedback = isJsonRecord(payload.promptFeedback)
    ? payload.promptFeedback
    : null;
  if (
    feedback &&
    typeof feedback.blockReason === "string" &&
    feedback.blockReason
  ) {
    return { kind: "blocked" };
  }
  const candidate = Array.isArray(payload.candidates)
    ? payload.candidates[0]
    : null;
  if (!isJsonRecord(candidate)) return { kind: "missing" };
  if (
    typeof candidate.finishReason === "string" &&
    blockedFinish.has(candidate.finishReason)
  ) {
    return { kind: "blocked" };
  }
  const content = isJsonRecord(candidate.content) ? candidate.content : null;
  const parts = content && Array.isArray(content.parts) ? content.parts : [];
  const texts: string[] = [];
  for (const part of parts) {
    if (!isJsonRecord(part) || part.thought === true) continue;
    if (typeof part.text === "string" && part.text) texts.push(part.text);
  }
  if (texts.length === 0) return { kind: "missing" };
  return { kind: "text", text: texts.join("") };
}

export async function requestGemini(
  request: AiJsonRequest,
  options: CallOptions,
): Promise<ProviderResult> {
  const systemText = request.messages
    .filter((message) => message.role === "system")
    .map((message) => message.content)
    .join("\n\n");
  const contents = request.messages
    .filter((message) => message.role !== "system")
    .map((message) => ({
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ text: message.content }],
    }));
  if (contents.length === 0) {
    return {
      ok: false,
      error: "provider_error",
      message: "보낼 메시지가 없습니다.",
    };
  }

  const generationConfig: Record<string, unknown> = {
    responseMimeType: "application/json",
    responseJsonSchema: request.schema,
  };
  if (options.maxOutputTokens !== undefined) {
    generationConfig.maxOutputTokens = options.maxOutputTokens;
  }
  if (options.temperature !== undefined) {
    generationConfig.temperature = options.temperature;
  }
  if (sendsThinkingLevel(options.model)) {
    generationConfig.thinkingConfig = { thinkingLevel: readThinkingLevel() };
  }

  const body: Record<string, unknown> = { contents, generationConfig };
  if (systemText) {
    body.systemInstruction = { parts: [{ text: systemText }] };
  }

  const url =
    "https://generativelanguage.googleapis.com/v1beta/models/" +
    `${encodeURIComponent(modelId(options.model))}:generateContent`;
  const response = await postJson(
    url,
    {
      "x-goog-api-key": options.apiKey,
      "Content-Type": "application/json",
    },
    body,
    options.signal,
  );
  if (!response.ok) {
    return { ok: false, error: "provider_error", message: response.message };
  }
  if (!isJsonRecord(response.payload)) {
    return {
      ok: false,
      error: "provider_error",
      message: "AI 제공자 응답을 읽지 못했습니다.",
    };
  }

  const text = candidateText(response.payload);
  if (text.kind === "blocked") {
    return {
      ok: false,
      error: "provider_error",
      message: "AI 제공자가 요청을 차단했습니다.",
    };
  }
  if (text.kind === "missing") {
    return {
      ok: false,
      error: "invalid_json",
      message: "AI 응답이 JSON이 아닙니다.",
    };
  }

  const usage = isJsonRecord(response.payload.usageMetadata)
    ? response.payload.usageMetadata
    : {};
  return {
    ok: true,
    data: {
      text: text.text,
      inputTokens: tokenCount(usage.promptTokenCount),
      outputTokens:
        tokenCount(usage.candidatesTokenCount) +
        tokenCount(usage.thoughtsTokenCount),
    },
  };
}
