import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { adaptEvalCase } from "../evals/ai-saju/prompt-adapter.mjs";

const require = createRequire(import.meta.url);
const ts = require("typescript");

function loadTree(specifier, adapters = {}) {
  const cache = new Map();
  function resolveFile(name, parent) {
    const raw = name.startsWith("@/")
      ? new URL(`../${name.slice(2)}`, import.meta.url)
      : new URL(name, parent);
    const path = fileURLToPath(raw);
    const found = [path, `${path}.ts`, `${path}.tsx`].find((item) =>
      existsSync(item),
    );
    if (!found) throw new Error(`Missing module: ${name}`);
    return found;
  }
  function instantiate(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const compiled = ts.transpileModule(readFileSync(filename, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    const commonjs = { exports: {} };
    cache.set(filename, commonjs);
    const parent = new URL(`file:///${filename.replaceAll("\\", "/")}`);
    new Function("require", "exports", "module", compiled)(
      (name) => {
        if (name in adapters) return adapters[name];
        if (name === "server-only") return {};
        if (name.startsWith("node:")) return require(name);
        if (name.startsWith(".") || name.startsWith("@/")) {
          return instantiate(resolveFile(name, parent));
        }
        throw new Error(`Unexpected dependency: ${name}`);
      },
      commonjs.exports,
      commonjs,
    );
    return commonjs.exports;
  }
  return instantiate(resolveFile(specifier, import.meta.url));
}

const ai = loadTree("../lib/ai/index.ts");
const { validateJsonSchema } = loadTree("../lib/ai/validate.ts");
const { estimateCostUsd } = loadTree("../lib/ai/pricing.ts");

const schema = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "score", "ready", "points", "tone"],
  properties: {
    summary: { type: "string" },
    score: { type: "number" },
    ready: { type: "boolean" },
    points: { type: "array", items: { type: "string" } },
    tone: { type: "string", enum: ["plain", "warm"] },
  },
};

const request = {
  schemaName: "reading",
  schema,
  maxOutputTokens: 128,
  temperature: 0,
  messages: [
    { role: "system", content: "SENTINEL_PROMPT_DO_NOT_LEAK" },
    { role: "user", content: "운세 골자만 정해 줘" },
    { role: "assistant", content: "알겠습니다" },
  ],
};

const reading = {
  summary: "맑음",
  score: 3,
  ready: true,
  points: ["가"],
  tone: "warm",
};

const envKeys = [
  "AI_PROVIDER",
  "AI_TIMEOUT_MS",
  "GEMINI_API_KEY",
  "GEMINI_MODEL",
  "GEMINI_THINKING_LEVEL",
  "OPENAI_API_KEY",
  "OPENAI_MODEL",
];

async function withEnv(values, fn) {
  const previous = new Map(envKeys.map((key) => [key, process.env[key]]));
  const previousFetch = globalThis.fetch;
  for (const key of envKeys) {
    if (Object.hasOwn(values, key)) {
      if (values[key] === undefined) delete process.env[key];
      else process.env[key] = values[key];
    }
  }
  try {
    return await fn();
  } finally {
    ai.setMockResponder(null);
    globalThis.fetch = previousFetch;
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

test("mock 제공자는 스키마에 맞는 고정 JSON을 네트워크 없이 돌려준다", async () => {
  await withEnv(
    {
      AI_PROVIDER: undefined,
      OPENAI_API_KEY: undefined,
      GEMINI_API_KEY: undefined,
    },
    async () => {
      let called = false;
      globalThis.fetch = () => {
        called = true;
        throw new Error("fetch should not run");
      };
      const result = await ai.generateJson(request);
      assert.equal(called, false);
      assert.equal(result.ok, true);
      assert.deepEqual(result.data, {
        summary: "",
        score: 0,
        ready: false,
        points: [],
        tone: "plain",
      });
      assert.equal(result.provider, "mock");
      assert.equal(result.model, "mock");
      assert.deepEqual(result.usage, {
        inputTokens: 0,
        outputTokens: 0,
        costUsd: null,
      });
      assert.equal(typeof result.latencyMs, "number");
    },
  );
});

test("setMockResponder로 mock 응답을 바꿀 수 있다", async () => {
  await withEnv({ AI_PROVIDER: "mock" }, async () => {
    ai.setMockResponder(() => reading);
    const custom = await ai.generateJson(request);
    assert.equal(custom.ok, true);
    assert.deepEqual(custom.data, reading);
    ai.setMockResponder(null);
    const restored = await ai.generateJson(request);
    assert.equal(restored.ok, true);
    assert.equal(restored.data.summary, "");
  });
});

test("키가 없으면 네트워크를 부르지 않고 config_missing을 돌려준다", async () => {
  await withEnv(
    {
      AI_PROVIDER: "openai",
      OPENAI_API_KEY: undefined,
      OPENAI_MODEL: "gpt-4o-mini",
    },
    async () => {
      let called = false;
      globalThis.fetch = () => {
        called = true;
        throw new Error("fetch should not run");
      };
      const result = await ai.generateJson(request);
      assert.equal(called, false);
      assert.equal(result.ok, false);
      assert.equal(result.error, "config_missing");
      assert.equal(result.provider, "openai");
      assert.equal(result.message.includes("test-key"), false);
    },
  );

  await withEnv(
    {
      AI_PROVIDER: "gemini",
      GEMINI_API_KEY: " ",
      GEMINI_MODEL: "gemini-2.5-flash",
    },
    async () => {
      let called = false;
      globalThis.fetch = () => {
        called = true;
        throw new Error("fetch should not run");
      };
      const result = await ai.generateJson(request);
      assert.equal(called, false);
      assert.equal(result.ok, false);
      assert.equal(result.error, "config_missing");
      assert.equal(result.provider, "gemini");
    },
  );
});

test("가짜 fetch로 OpenAI 응답과 사용량을 읽는다", async () => {
  await withEnv(
    {
      AI_PROVIDER: "openai",
      OPENAI_API_KEY: "test-key",
      OPENAI_MODEL: "gpt-4o-mini",
    },
    async () => {
      let seen;
      globalThis.fetch = async (url, init) => {
        seen = { url: String(url), init };
        return jsonResponse({
          output: [
            {
              type: "message",
              role: "assistant",
              content: [{ type: "output_text", text: JSON.stringify(reading) }],
            },
          ],
          usage: { input_tokens: 1000, output_tokens: 2000 },
        });
      };
      const result = await ai.generateJson(request);
      assert.equal(result.ok, true);
      assert.deepEqual(result.data, reading);
      assert.equal(result.provider, "openai");
      assert.equal(result.model, "gpt-4o-mini");
      assert.deepEqual(result.usage, {
        inputTokens: 1000,
        outputTokens: 2000,
        costUsd: null,
      });
      assert.equal(seen.url, "https://api.openai.com/v1/responses");
      assert.equal(seen.url.includes("test-key"), false);
      assert.equal(seen.init.headers.Authorization, "Bearer test-key");
      const body = JSON.parse(seen.init.body);
      assert.equal(body.model, "gpt-4o-mini");
      assert.equal(body.store, false);
      assert.equal(body.max_output_tokens, 128);
      assert.equal(Object.hasOwn(body, "temperature"), false);
      assert.deepEqual(
        body.input.map((item) => item.role),
        ["system", "user", "assistant"],
      );
      assert.deepEqual(body.text.format, {
        type: "json_schema",
        name: "reading",
        schema,
        strict: true,
      });
      assert.equal(result.message, undefined);
    },
  );
});

test("대화와 결과지 요청에서 OpenAI만 temperature를 빼고 Gemini는 유지한다", async () => {
  const fixtures = ["chat-adapt-001", "report-traditional-001"];
  for (const fixture of fixtures) {
    const source = new URL(
      `../evals/ai-saju/cases/${fixture}.json`,
      import.meta.url,
    );
    const { request } = adaptEvalCase(JSON.parse(readFileSync(source, "utf8")));
    const remote = {
      OPENAI_API_KEY: "mock-openai-key",
      OPENAI_MODEL: "gpt-6.2-sol",
      GEMINI_API_KEY: "mock-gemini-key",
      GEMINI_MODEL: "gemini-2.5-flash",
    };

    await withEnv({ ...remote, AI_PROVIDER: "openai" }, async () => {
      let body;
      globalThis.fetch = async (_url, init) => {
        body = JSON.parse(init.body);
        return jsonResponse({ output: [] });
      };
      await ai.generateJson(request);
      assert.equal(Object.hasOwn(body, "temperature"), false, fixture);
      assert.equal(body.store, false, fixture);
      assert.deepEqual(body.text.format, {
        type: "json_schema",
        name: request.schemaName,
        strict: true,
        schema: request.schema,
      });
    });

    await withEnv({ ...remote, AI_PROVIDER: "gemini" }, async () => {
      let body;
      globalThis.fetch = async (_url, init) => {
        body = JSON.parse(init.body);
        return jsonResponse({ candidates: [] });
      };
      await ai.generateJson(request);
      assert.deepEqual(body.generationConfig, {
        responseMimeType: "application/json",
        responseJsonSchema: request.schema,
        maxOutputTokens: request.maxOutputTokens,
        temperature: 0.8,
      });
    });
  }
});

const openAiHttpFailures = [
  {
    status: 400,
    type: "invalid_request_error",
    code: "unsupported_parameter",
    param: "temperature",
    stored: "oa:400:unsupported_parameter:temperature",
  },
  {
    status: 401,
    type: "invalid_request_error",
    code: "invalid_api_key",
    param: null,
    stored: "oa:401:invalid_api_key",
  },
  {
    status: 404,
    type: "invalid_request_error",
    code: "model_not_found",
    param: null,
    stored: "oa:404:model_not_found",
  },
  {
    status: 429,
    type: "rate_limit_error",
    code: "rate_limit_exceeded",
    param: "input[0].content",
    stored: "oa:429:rate_limit_exceeded",
  },
];

for (const { status, type, code, param, stored } of openAiHttpFailures) {
  test(`OpenAI HTTP ${status} 오류는 허용된 정보만 기록한다`, async (t) => {
    const rows = [];
    const { recordAiUsage } = loadTree("../lib/ai-saju/usage-log.ts", {
      "@/lib/supabase/admin": {
        createAdminClient: () => ({
          from(table) {
            assert.equal(table, "ai_usage_log");
            return {
              async insert(row) {
                rows.push(row);
                return { error: null };
              },
            };
          },
        }),
      },
    });
    const logs = [];
    t.mock.method(console, "error", (...args) => logs.push(args));
    const key = "mockCredential_01234";
    const requestId = `req_mock_${status}`;
    const providerMessage = "PROVIDER_MESSAGE_DO_NOT_LOG";
    await withEnv(
      {
        AI_PROVIDER: "openai",
        OPENAI_API_KEY: key,
        OPENAI_MODEL: "gpt-6.2-sol",
      },
      async () => {
        globalThis.fetch = async () =>
          jsonResponse(
            {
              error: {
                type,
                code,
                param,
                message: `${providerMessage} ${key} ${request.messages[0].content}`,
              },
              ignored: key,
            },
            status,
            { "x-request-id": requestId },
          );
        const result = await ai.generateJson(request);
        assert.equal(result.error, "provider_error");
        assert.match(result.message, new RegExp(`HTTP ${status}`));
        await recordAiUsage({ kind: "chat", result });
        assert.equal(rows.length, 1);
        assert.equal(rows[0].error_code, stored);
        assert.ok(rows[0].error_code.length <= 40);
        assert.deepEqual(logs, [
          ["openai_http_error", { status, type, code, param, requestId }],
        ]);
        assert.equal(JSON.stringify([rows, result]).includes(requestId), false);

        const recorded = JSON.stringify([rows, logs, result]);
        for (const value of [
          providerMessage,
          key,
          request.messages[0].content,
        ]) {
          assert.equal(recorded.includes(value), false);
        }
      },
    );
  });
}

test("OpenAI 오류 본문이 손상되거나 진단 칸이 잘못돼도 HTTP 상태를 보존한다", async (t) => {
  const logs = [];
  t.mock.method(console, "error", (...args) => logs.push(args));
  const key = "mockCredential_01234";
  await withEnv(
    { AI_PROVIDER: "openai", OPENAI_API_KEY: key, OPENAI_MODEL: "gpt-6.2-sol" },
    async () => {
      globalThis.fetch = async () =>
        new Response("body is not JSON", {
          status: 502,
          headers: { "x-request-id": "trace-from-upstream" },
        });
      const nonJson = await ai.generateJson(request);
      assert.deepEqual(nonJson.openAiHttpError, {
        status: 502,
        type: null,
        code: null,
        param: null,
      });
      globalThis.fetch = async () =>
        jsonResponse(
          {
            error: { type: "invalid error type", code: key, param: "text=abc" },
          },
          400,
          { "x-request-id": key },
        );
      const invalid = await ai.generateJson(request);
      assert.deepEqual(invalid.openAiHttpError, {
        status: 400,
        type: null,
        code: null,
        param: null,
      });
      assert.deepEqual(logs, [
        [
          "openai_http_error",
          { ...nonJson.openAiHttpError, requestId: "trace-from-upstream" },
        ],
        ["openai_http_error", { ...invalid.openAiHttpError, requestId: null }],
      ]);
    },
  );
});

test("가짜 fetch로 Gemini 응답과 생각 토큰을 포함한 사용량을 읽는다", async () => {
  await withEnv(
    {
      AI_PROVIDER: "gemini",
      GEMINI_API_KEY: "test-key",
      GEMINI_MODEL: "gemini-2.5-flash",
    },
    async () => {
      let seen;
      globalThis.fetch = async (url, init) => {
        seen = { url: String(url), init };
        return jsonResponse({
          candidates: [
            {
              finishReason: "STOP",
              content: {
                role: "model",
                parts: [
                  { text: "생각은 본문이 아니다", thought: true },
                  { text: JSON.stringify(reading) },
                ],
              },
            },
          ],
          usageMetadata: {
            promptTokenCount: 100,
            candidatesTokenCount: 40,
            thoughtsTokenCount: 10,
          },
        });
      };
      const result = await ai.generateJson(request);
      assert.equal(result.ok, true);
      assert.deepEqual(result.data, reading);
      assert.equal(result.provider, "gemini");
      assert.equal(result.model, "gemini-2.5-flash");
      assert.deepEqual(result.usage, {
        inputTokens: 100,
        outputTokens: 50,
        costUsd: null,
      });
      assert.equal(
        seen.url,
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
      );
      assert.equal(seen.url.includes("test-key"), false);
      assert.equal(seen.init.headers["x-goog-api-key"], "test-key");
      const body = JSON.parse(seen.init.body);
      assert.equal(body.generationConfig.responseMimeType, "application/json");
      assert.deepEqual(body.generationConfig.responseJsonSchema, schema);
      assert.equal(body.generationConfig.maxOutputTokens, 128);
      assert.equal(body.generationConfig.temperature, 0);
      assert.equal(body.generationConfig.thinkingConfig, undefined);
      assert.equal(
        body.systemInstruction.parts[0].text,
        "SENTINEL_PROMPT_DO_NOT_LEAK",
      );
      assert.deepEqual(
        body.contents.map((item) => item.role),
        ["user", "model"],
      );
    },
  );
});

function installGeminiFetch() {
  let body = "";
  globalThis.fetch = async (_url, init) => {
    body = init.body;
    return jsonResponse({
      candidates: [
        {
          finishReason: "STOP",
          content: {
            role: "model",
            parts: [{ text: JSON.stringify(reading) }],
          },
        },
      ],
      usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1 },
    });
  };
  return () => JSON.parse(body);
}

test("Gemini 생각 수준은 기본 low이고 2.5 모델에는 보내지 않는다", async () => {
  const base = {
    AI_PROVIDER: "gemini",
    GEMINI_API_KEY: "test-key",
    GEMINI_MODEL: "gemini-3.8-flash",
  };

  await withEnv({ ...base, GEMINI_THINKING_LEVEL: undefined }, async () => {
    const readBody = installGeminiFetch();
    const result = await ai.generateJson(request);
    assert.equal(result.ok, true);
    assert.equal(
      readBody().generationConfig.thinkingConfig.thinkingLevel,
      "low",
    );
  });

  await withEnv({ ...base, GEMINI_THINKING_LEVEL: "high" }, async () => {
    const readBody = installGeminiFetch();
    const result = await ai.generateJson(request);
    assert.equal(result.ok, true);
    assert.equal(
      readBody().generationConfig.thinkingConfig.thinkingLevel,
      "high",
    );
  });

  await withEnv({ ...base, GEMINI_THINKING_LEVEL: " HIGH " }, async () => {
    const readBody = installGeminiFetch();
    const result = await ai.generateJson(request);
    assert.equal(result.ok, true);
    assert.equal(
      readBody().generationConfig.thinkingConfig.thinkingLevel,
      "high",
    );
  });

  await withEnv({ ...base, GEMINI_THINKING_LEVEL: "xhigh" }, async () => {
    const readBody = installGeminiFetch();
    const result = await ai.generateJson(request);
    assert.equal(result.ok, true);
    assert.equal(
      readBody().generationConfig.thinkingConfig.thinkingLevel,
      "low",
    );
  });

  await withEnv(
    {
      ...base,
      GEMINI_MODEL: "gemini-2.5-flash",
      GEMINI_THINKING_LEVEL: "high",
    },
    async () => {
      const readBody = installGeminiFetch();
      const result = await ai.generateJson(request);
      assert.equal(result.ok, true);
      assert.equal(readBody().generationConfig.thinkingConfig, undefined);
    },
  );

  await withEnv(
    {
      ...base,
      GEMINI_MODEL: "models/gemini-2.5-flash",
      GEMINI_THINKING_LEVEL: "high",
    },
    async () => {
      const readBody = installGeminiFetch();
      const result = await ai.generateJson(request);
      assert.equal(result.ok, true);
      assert.equal(result.model, "models/gemini-2.5-flash");
      assert.equal(readBody().generationConfig.thinkingConfig, undefined);
    },
  );
});

test("모델 본문이 JSON이 아니면 invalid_json이다", async () => {
  await withEnv(
    {
      AI_PROVIDER: "openai",
      OPENAI_API_KEY: "test-key",
      OPENAI_MODEL: "gpt-4o-mini",
    },
    async () => {
      globalThis.fetch = async () =>
        jsonResponse({
          output: [
            {
              type: "message",
              content: [
                {
                  type: "output_text",
                  text: "SENTINEL_PROMPT_DO_NOT_LEAK not-json",
                },
              ],
            },
          ],
          usage: { input_tokens: 3, output_tokens: 4 },
        });
      const result = await ai.generateJson(request);
      assert.equal(result.ok, false);
      assert.equal(result.error, "invalid_json");
      assert.equal(result.openAiHttpError, undefined);
      assert.equal(
        result.message.includes("SENTINEL_PROMPT_DO_NOT_LEAK"),
        false,
      );
      assert.equal(result.message.includes("test-key"), false);
    },
  );
});

test("필수 칸이 없거나 타입이 틀리면 schema_mismatch다", async () => {
  const missing = { ...reading };
  delete missing.summary;
  await withEnv(
    {
      AI_PROVIDER: "openai",
      OPENAI_API_KEY: "test-key",
      OPENAI_MODEL: "gpt-4o-mini",
    },
    async () => {
      globalThis.fetch = async () =>
        jsonResponse({
          output: [
            {
              type: "message",
              content: [{ type: "output_text", text: JSON.stringify(missing) }],
            },
          ],
          usage: { input_tokens: 1, output_tokens: 1 },
        });
      const result = await ai.generateJson(request);
      assert.equal(result.ok, false);
      assert.equal(result.error, "schema_mismatch");
      assert.equal(result.openAiHttpError, undefined);
      assert.match(result.message, /summary/);
      assert.equal(result.message.includes("맑음"), false);
    },
  );

  await withEnv({ AI_PROVIDER: "mock" }, async () => {
    ai.setMockResponder(() => ({ ...reading, score: "3", tone: "hot" }));
    const result = await ai.generateJson(request);
    assert.equal(result.ok, false);
    assert.equal(result.error, "schema_mismatch");
  });

  const nested = validateJsonSchema(
    {
      type: "object",
      required: ["child"],
      properties: {
        child: {
          type: "object",
          required: ["name"],
          properties: { name: { type: "string" } },
        },
      },
    },
    { child: {} },
  );
  assert.match(nested, /name/);
  assert.equal(
    validateJsonSchema({ type: "integer" }, 1.5),
    "타입이 맞지 않습니다.",
  );
  assert.equal(
    validateJsonSchema(
      { type: "object", additionalProperties: false, properties: {} },
      { extra: true },
    ),
    "허용되지 않은 항목입니다: extra.",
  );
});

test("시간 초과는 timeout이다", async () => {
  await withEnv(
    {
      AI_PROVIDER: "openai",
      OPENAI_API_KEY: "test-key",
      OPENAI_MODEL: "gpt-4o-mini",
      AI_TIMEOUT_MS: "30",
    },
    async () => {
      globalThis.fetch = (_url, init) =>
        new Promise((_resolve, reject) => {
          const abort = () => {
            const error = new Error("aborted");
            error.name = "AbortError";
            reject(error);
          };
          if (init.signal.aborted) {
            abort();
            return;
          }
          init.signal.addEventListener("abort", abort, { once: true });
        });
      const result = await ai.generateJson(request);
      assert.equal(result.ok, false);
      assert.equal(result.error, "timeout");
      assert.equal(result.openAiHttpError, undefined);
      assert.equal(result.message.includes("test-key"), false);
      assert.equal(
        result.message.includes("SENTINEL_PROMPT_DO_NOT_LEAK"),
        false,
      );
    },
  );
});

test("가격표에 없는 모델은 costUsd가 null이다", async () => {
  await withEnv(
    {
      AI_PROVIDER: "openai",
      OPENAI_API_KEY: "test-key",
      OPENAI_MODEL: "gpt-custom-unknown",
    },
    async () => {
      globalThis.fetch = async () =>
        jsonResponse({
          output: [
            {
              type: "message",
              content: [{ type: "output_text", text: JSON.stringify(reading) }],
            },
          ],
          usage: { input_tokens: 8, output_tokens: 9 },
        });
      const result = await ai.generateJson(request);
      assert.equal(result.ok, true);
      assert.equal(result.model, "gpt-custom-unknown");
      assert.deepEqual(result.usage, {
        inputTokens: 8,
        outputTokens: 9,
        costUsd: null,
      });
    },
  );
  assert.equal(estimateCostUsd("gpt-custom-unknown", 8, 9), null);
  assert.equal(estimateCostUsd("gpt-4o-mini", 1_000_000, 1_000_000), null);
});

test("gpt-6.2-sol 입력 3500·출력 400토큰은 0.011달러다", () => {
  assert.equal(estimateCostUsd("gpt-6.2-sol", 3_500, 400), 0.011);
});

test("오류 본문과 키는 메시지에 넣지 않는다", async () => {
  await withEnv(
    {
      AI_PROVIDER: "gemini",
      GEMINI_API_KEY: "test-key",
      GEMINI_MODEL: "gemini-2.5-flash",
    },
    async () => {
      let bodyRead = false;
      globalThis.fetch = async () => {
        const response = new Response("SENTINEL_PROMPT_DO_NOT_LEAK test-key", {
          status: 500,
        });
        response.json = async () => {
          bodyRead = true;
          return {};
        };
        return response;
      };
      const result = await ai.generateJson(request);
      assert.equal(bodyRead, false);
      assert.equal(result.ok, false);
      assert.equal(result.error, "provider_error");
      assert.match(result.message, /HTTP 500/);
      assert.equal(
        result.message.includes("SENTINEL_PROMPT_DO_NOT_LEAK"),
        false,
      );
      assert.equal(result.message.includes("test-key"), false);
    },
  );
});
