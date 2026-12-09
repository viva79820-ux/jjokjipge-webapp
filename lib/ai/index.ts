// 이 모듈은 받은 메시지를 그대로 AI 제공자에게 보낸다.
// 이름, 연락처, 원본 생년월일을 넣지 않는 책임은 호출하는 쪽에 있다.
// 요청 본문과 응답 본문은 로그로 남기지 않는다.

import "server-only";

import { requestGemini } from "@/lib/ai/gemini";
import { mockJson, setMockResponder } from "@/lib/ai/mock";
import { requestOpenAi, type OpenAiHttpError } from "@/lib/ai/openai";
import { estimateCostUsd } from "@/lib/ai/pricing";
import type {
  AiJsonRequest,
  AiJsonResult as BaseAiJsonResult,
  AiProviderName,
  AiUsage,
} from "@/lib/ai/types";
import { validateJsonSchema } from "@/lib/ai/validate";

export { setMockResponder };
export type {
  AiJsonRequest,
  AiMessage,
  AiProviderName,
  AiUsage,
} from "@/lib/ai/types";

type AiJsonFailure = Extract<BaseAiJsonResult<never>, { ok: false }> & {
  openAiHttpError?: OpenAiHttpError;
};

export type AiJsonResult<T> =
  Extract<BaseAiJsonResult<T>, { ok: true }> | AiJsonFailure;

const defaultTimeoutMs = 60_000;

type RemoteProvider = {
  name: "openai" | "gemini";
  apiKey: string;
  model: string;
};

function elapsed(started: number): number {
  return Math.max(0, Date.now() - started);
}

function failure(
  error: AiJsonFailure["error"],
  message: string,
  provider: AiProviderName,
  model: string,
  started: number,
): AiJsonFailure {
  return {
    ok: false,
    error,
    message,
    provider,
    model,
    latencyMs: elapsed(started),
  };
}

function readTimeout(): number {
  const raw = process.env.AI_TIMEOUT_MS?.trim();
  if (!raw) return defaultTimeoutMs;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) return defaultTimeoutMs;
  return parsed;
}

function readRemote(): RemoteProvider | "mock" | "invalid" {
  const name = process.env.AI_PROVIDER?.trim() || "mock";
  if (name === "mock") return "mock";
  if (name !== "openai" && name !== "gemini") return "invalid";
  const apiKey =
    (name === "openai"
      ? process.env.OPENAI_API_KEY
      : process.env.GEMINI_API_KEY
    )?.trim() ?? "";
  const model =
    (name === "openai"
      ? process.env.OPENAI_MODEL
      : process.env.GEMINI_MODEL
    )?.trim() ?? "";
  return { name, apiKey, model };
}

function optionalNumber(value: number | undefined): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return value;
}

function optionalTokenLimit(value: number | undefined): number | undefined {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    return undefined;
  }
  return value;
}

function abortError(): Error {
  const error = new Error("The operation was aborted.");
  error.name = "AbortError";
  return error;
}

function isAbort(error: unknown, signal: AbortSignal): boolean {
  if (signal.aborted) return true;
  return error instanceof Error && error.name === "AbortError";
}

async function untilAbort<T>(
  signal: AbortSignal,
  work: Promise<T>,
): Promise<T> {
  if (signal.aborted) throw abortError();
  return await new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(abortError());
    };
    signal.addEventListener("abort", onAbort, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

function parseModelJson(
  text: string,
): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

export async function generateJson<T>(
  request: AiJsonRequest,
): Promise<AiJsonResult<T>> {
  const started = Date.now();
  const provider = readRemote();
  if (provider === "invalid") {
    return failure(
      "config_missing",
      "AI 제공자 설정이 올바르지 않습니다.",
      "mock",
      "",
      started,
    );
  }
  if (provider !== "mock" && !provider.apiKey) {
    return failure(
      "config_missing",
      "AI API 키가 없습니다.",
      provider.name,
      provider.model,
      started,
    );
  }
  if (provider !== "mock" && !provider.model) {
    return failure(
      "config_missing",
      "AI 모델 이름이 없습니다.",
      provider.name,
      "",
      started,
    );
  }

  const name: AiProviderName = provider === "mock" ? "mock" : provider.name;
  const model = provider === "mock" ? "mock" : provider.model;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), readTimeout());

  try {
    const usage = await callProvider(request, provider, controller.signal);
    if (!usage.ok) {
      const result = failure(usage.error, usage.message, name, model, started);
      if (usage.openAiHttpError) result.openAiHttpError = usage.openAiHttpError;
      return result;
    }
    const parsed = parseModelJson(usage.text);
    if (!parsed.ok) {
      return failure(
        "invalid_json",
        "AI 응답이 JSON이 아닙니다.",
        name,
        model,
        started,
      );
    }
    const mismatch = validateJsonSchema(request.schema, parsed.value);
    if (mismatch) {
      return failure("schema_mismatch", mismatch, name, model, started);
    }
    const tokens: AiUsage = {
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      costUsd: estimateCostUsd(model, usage.inputTokens, usage.outputTokens),
    };
    return {
      ok: true,
      data: parsed.value as T,
      usage: tokens,
      provider: name,
      model,
      latencyMs: elapsed(started),
    };
  } catch (error) {
    if (isAbort(error, controller.signal)) {
      return failure(
        "timeout",
        "AI 응답 시간이 초과되었습니다.",
        name,
        model,
        started,
      );
    }
    return failure(
      "provider_error",
      "AI 제공자 호출에 실패했습니다.",
      name,
      model,
      started,
    );
  } finally {
    clearTimeout(timer);
  }
}

async function callProvider(
  request: AiJsonRequest,
  provider: RemoteProvider | "mock",
  signal: AbortSignal,
): Promise<
  | {
      ok: true;
      text: string;
      inputTokens: number;
      outputTokens: number;
    }
  | {
      ok: false;
      error: "provider_error" | "invalid_json";
      message: string;
      openAiHttpError?: OpenAiHttpError;
    }
> {
  const limits = {
    maxOutputTokens: optionalTokenLimit(request.maxOutputTokens),
    signal,
  };
  if (provider === "mock") {
    const value = await untilAbort(signal, Promise.resolve(mockJson(request)));
    return {
      ok: true,
      text: JSON.stringify(value),
      inputTokens: 0,
      outputTokens: 0,
    };
  }
  if (provider.name === "openai") {
    const result = await requestOpenAi(request, {
      apiKey: provider.apiKey,
      model: provider.model,
      ...limits,
    });
    if (!result.ok) return result;
    return { ok: true, ...result.data };
  }
  const result = await requestGemini(request, {
    apiKey: provider.apiKey,
    model: provider.model,
    ...limits,
    temperature: optionalNumber(request.temperature),
  });
  if (!result.ok) return result;
  return { ok: true, ...result.data };
}
