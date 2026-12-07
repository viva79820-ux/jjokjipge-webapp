import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");

function loadTree(specifier) {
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

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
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
      assert.equal(body.temperature, 0);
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
      globalThis.fetch = async () =>
        new Response("SENTINEL_PROMPT_DO_NOT_LEAK test-key", { status: 500 });
      const result = await ai.generateJson(request);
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
