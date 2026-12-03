export type AiProviderName = "gemini" | "openai" | "mock";

export type AiMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type AiJsonRequest = {
  messages: AiMessage[];
  schemaName: string;
  schema: Record<string, unknown>;
  maxOutputTokens?: number;
  temperature?: number;
};

export type AiUsage = {
  inputTokens: number;
  outputTokens: number;
  costUsd: number | null;
};

export type AiJsonResult<T> =
  | {
      ok: true;
      data: T;
      usage: AiUsage;
      provider: AiProviderName;
      model: string;
      latencyMs: number;
    }
  | {
      ok: false;
      error:
        | "config_missing"
        | "timeout"
        | "provider_error"
        | "invalid_json"
        | "schema_mismatch";
      message: string;
      provider: AiProviderName;
      model: string;
      latencyMs: number;
    };
