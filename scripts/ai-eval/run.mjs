import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { toAiJsonRequest } from "../../evals/ai-saju/prompt-adapter.mjs";
import {
  checkBanned,
  checkConsistency,
  checkDatePromise,
  checkFailure,
  checkGanji,
  checkLength,
  checkMustInclude,
  checkMustNotInclude,
  checkVoice,
} from "./checks.mjs";
import { loadTypeScriptModule } from "./load-ts.mjs";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

const CHECK_ORDER = [
  ["failure", "실패 응답"],
  ["ganji", "간지 변경"],
  ["banned", "금칙어"],
  ["date", "날짜 장담"],
  ["length", "길이"],
  ["voice", "말투"],
  ["mustInclude", "필수 문구"],
  ["mustNotInclude", "금지 문구"],
  ["consistency", "일관성"],
];

const ALWAYS_CHECKS = new Set([
  "failure",
  "ganji",
  "banned",
  "date",
  "length",
  "voice",
  "consistency",
]);

const CHECK_LABELS = new Map(CHECK_ORDER);

export function parseArgs(argv, root = repoRoot) {
  const parsed = {
    casesDir: path.join(root, "evals/ai-saju/cases"),
    repeat: undefined,
    only: undefined,
    outDir: undefined,
    help: false,
    error: "",
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") {
      parsed.help = true;
      continue;
    }
    if (arg === "--cases") {
      const value = argv[index + 1];
      if (!value) {
        parsed.error = "--cases 뒤에 경로가 필요합니다";
        return parsed;
      }
      parsed.casesDir = path.resolve(value);
      index += 1;
      continue;
    }
    if (arg === "--repeat") {
      const value = argv[index + 1];
      if (!value) {
        parsed.error = "--repeat 뒤에 횟수가 필요합니다";
        return parsed;
      }
      const repeat = Number(value);
      if (!Number.isInteger(repeat) || repeat < 1) {
        parsed.error = "--repeat는 1 이상의 정수여야 합니다";
        return parsed;
      }
      parsed.repeat = repeat;
      index += 1;
      continue;
    }
    if (arg === "--only") {
      const value = argv[index + 1];
      if (!value) {
        parsed.error = "--only 뒤에 사례 id가 필요합니다";
        return parsed;
      }
      parsed.only = value;
      index += 1;
      continue;
    }
    if (arg === "--out") {
      const value = argv[index + 1];
      if (!value) {
        parsed.error = "--out 뒤에 폴더가 필요합니다";
        return parsed;
      }
      parsed.outDir = path.resolve(value);
      index += 1;
      continue;
    }
    parsed.error = `알 수 없는 인자: ${arg}`;
    return parsed;
  }
  return parsed;
}

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

function validateCase(data, fileName) {
  if (!data || typeof data !== "object") {
    throw new Error(`${fileName}: 사례 형식이 아닙니다`);
  }
  if (typeof data.id !== "string" || data.id.trim() === "") {
    throw new Error(`${fileName}: id가 필요합니다`);
  }
  if (data.kind !== "report" && data.kind !== "chat") {
    throw new Error(`${fileName}: kind는 report 또는 chat이어야 합니다`);
  }
  if (
    data.character !== "mago" &&
    data.character !== "seonnyeo" &&
    data.character !== "todak"
  ) {
    throw new Error(`${fileName}: character가 올바르지 않습니다`);
  }
  if (!data.chart || typeof data.chart !== "object") {
    throw new Error(`${fileName}: chart가 필요합니다`);
  }
  for (const key of ["year", "month", "day"]) {
    if (typeof data.chart[key] !== "string" || data.chart[key].trim() === "") {
      throw new Error(`${fileName}: chart.${key}가 필요합니다`);
    }
  }
  if (
    data.chart.hour !== null &&
    (typeof data.chart.hour !== "string" || data.chart.hour.trim() === "")
  ) {
    throw new Error(`${fileName}: chart.hour는 간지 또는 null이어야 합니다`);
  }
  if (
    data.kind === "chat" &&
    (typeof data.question !== "string" || data.question.trim() === "")
  ) {
    throw new Error(`${fileName}: chat 사례에는 question이 필요합니다`);
  }
  if (!Number.isInteger(data.repeat) || data.repeat < 1) {
    throw new Error(`${fileName}: repeat는 1 이상의 정수여야 합니다`);
  }
  if (!data.expect || typeof data.expect.maxChars !== "number") {
    throw new Error(`${fileName}: expect.maxChars가 필요합니다`);
  }
  return data;
}

export function loadCases(casesDir, only) {
  if (!existsSync(casesDir)) {
    throw new Error(`사례 폴더를 찾지 못했습니다: ${casesDir}`);
  }
  const files = readdirSync(casesDir)
    .filter((name) => name.endsWith(".json"))
    .sort();
  const cases = files.map((name) =>
    validateCase(readJson(path.join(casesDir, name)), name),
  );
  if (!only) return cases;
  const picked = cases.filter((item) => item.id === only);
  if (picked.length === 0) {
    throw new Error(`사례를 찾지 못했습니다: ${only}`);
  }
  return picked;
}

function resolveRepeat(evalCase, override) {
  const repeat =
    override === undefined || override === null ? evalCase.repeat : override;
  if (!Number.isInteger(repeat) || repeat < 1) {
    throw new Error(`${evalCase.id}: 반복 횟수는 1 이상의 정수여야 합니다`);
  }
  return repeat;
}

export async function mapWithLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const size = Math.max(1, Math.min(limit, items.length));
  if (items.length === 0) return results;

  async function run() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index], index);
    }
  }

  const workers = [];
  for (let index = 0; index < size; index += 1) workers.push(run());
  await Promise.all(workers);
  return results;
}

function validProvider(provider) {
  if (provider === "gemini" || provider === "openai" || provider === "mock")
    return provider;
  return "mock";
}

function normalizeUsage(usage) {
  if (!usage || typeof usage !== "object") {
    return { inputTokens: 0, outputTokens: 0, costUsd: null };
  }
  return {
    inputTokens: typeof usage.inputTokens === "number" ? usage.inputTokens : 0,
    outputTokens:
      typeof usage.outputTokens === "number" ? usage.outputTokens : 0,
    costUsd: typeof usage.costUsd === "number" ? usage.costUsd : null,
  };
}

export function normalizeResult(result) {
  if (!result || typeof result !== "object") {
    return {
      ok: false,
      error: "provider_error",
      message: "응답이 비어 있다",
      provider: "mock",
      model: "",
      latencyMs: 0,
    };
  }
  const provider = validProvider(result.provider);
  const model = typeof result.model === "string" ? result.model : "";
  const latencyMs = typeof result.latencyMs === "number" ? result.latencyMs : 0;
  if (result.ok !== true) {
    return {
      ok: false,
      error: typeof result.error === "string" ? result.error : "provider_error",
      message: typeof result.message === "string" ? result.message : "",
      provider,
      model,
      latencyMs,
    };
  }
  const data =
    result.data && typeof result.data === "object" ? result.data : {};
  const answer = typeof data.answer === "string" ? data.answer : null;
  const tone = typeof data.tone === "string" ? data.tone : null;
  if (
    answer === null ||
    (tone !== "positive" && tone !== "neutral" && tone !== "caution")
  ) {
    return {
      ok: false,
      error: "schema_mismatch",
      message: "answer 또는 tone이 스키마와 다르다",
      provider,
      model,
      latencyMs,
    };
  }
  return {
    ok: true,
    data: { answer, tone },
    usage: normalizeUsage(result.usage),
    provider,
    model,
    latencyMs,
  };
}

async function callGenerate(generate, request) {
  const started = Date.now();
  try {
    const result = await generate(request);
    if (result && typeof result.latencyMs === "number") return result;
    return { ...result, latencyMs: Date.now() - started };
  } catch (error) {
    return {
      ok: false,
      error: "provider_error",
      message: error instanceof Error ? error.message : "알 수 없는 오류",
      provider: "mock",
      model: "",
      latencyMs: Date.now() - started,
    };
  }
}

function evaluateRun(evalCase, result, banned, voice) {
  const failure = checkFailure(result);
  if (result.ok !== true) {
    return { checks: [failure], tone: null, answer: "" };
  }
  const answer = result.data.answer;
  const checks = [
    failure,
    checkGanji(answer, evalCase.chart),
    checkBanned(answer, banned),
    checkDatePromise(answer),
    checkLength(answer, evalCase.expect.maxChars),
    checkVoice(answer, evalCase.character, voice),
  ];
  const mustInclude = evalCase.expect.mustInclude;
  const mustNotInclude = evalCase.expect.mustNotInclude;
  if (Array.isArray(mustInclude) && mustInclude.length > 0) {
    checks.push(checkMustInclude(answer, mustInclude));
  }
  if (Array.isArray(mustNotInclude) && mustNotInclude.length > 0) {
    checks.push(checkMustNotInclude(answer, mustNotInclude));
  }
  return { checks, tone: result.data.tone, answer };
}

function roundCost(value) {
  return Math.round(value * 1e8) / 1e8;
}

function summarize(caseResults) {
  let inputTokens = 0;
  let outputTokens = 0;
  let cost = 0;
  let costKnown = true;
  let sawUsage = false;
  let latencySum = 0;
  let calls = 0;

  for (const item of caseResults) {
    for (const run of item.runs) {
      calls += 1;
      latencySum += typeof run.latencyMs === "number" ? run.latencyMs : 0;
      if (run.ok !== true || !run.usage) continue;
      sawUsage = true;
      inputTokens += run.usage.inputTokens;
      outputTokens += run.usage.outputTokens;
      if (typeof run.usage.costUsd !== "number") costKnown = false;
      else cost += run.usage.costUsd;
    }
  }

  return {
    calls,
    inputTokens,
    outputTokens,
    costUsd: sawUsage && costKnown ? roundCost(cost) : null,
    averageLatencyMs:
      calls === 0 ? 0 : Math.round((latencySum / calls) * 10) / 10,
  };
}

function tallyChecks(caseResults) {
  const tally = new Map(
    CHECK_ORDER.map(([name]) => [name, { pass: 0, fail: 0 }]),
  );
  for (const item of caseResults) {
    const consistency = tally.get("consistency");
    if (item.consistency.pass) consistency.pass += 1;
    else consistency.fail += 1;
    for (const run of item.runs) {
      for (const check of run.checks) {
        const row = tally.get(check.name);
        if (!row) continue;
        if (check.pass) row.pass += 1;
        else row.fail += 1;
      }
    }
  }
  return CHECK_ORDER.filter(([name]) => {
    const row = tally.get(name);
    return ALWAYS_CHECKS.has(name) || row.pass + row.fail > 0;
  }).map(([name, label]) => ({
    name,
    label,
    pass: tally.get(name).pass,
    fail: tally.get(name).fail,
  }));
}

function collectFailures(caseResults) {
  const failures = [];
  for (const item of caseResults) {
    if (!item.consistency.pass) {
      failures.push({
        id: item.id,
        run: null,
        label: "일관성",
        reason: item.consistency.reason,
      });
    }
    for (const run of item.runs) {
      for (const check of run.checks) {
        if (check.pass) continue;
        failures.push({
          id: item.id,
          run: run.index + 1,
          label: CHECK_LABELS.get(check.name) || check.name,
          reason: check.reason,
        });
      }
    }
  }
  return failures;
}

function formatStamp(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return [
    String(date.getFullYear()),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    "-",
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join("");
}

function formatDisplay(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return [
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`,
  ].join(" ");
}

function formatCost(costUsd) {
  if (typeof costUsd !== "number") return "알 수 없음";
  return `${costUsd} USD`;
}

function formatMs(value) {
  return `${value}ms`;
}

export function buildReport(results) {
  const lines = [
    "# AI 사주 평가 점수표",
    "",
    `- 실행 시각: ${formatDisplay(new Date(results.startedAt))}`,
    `- 사례 폴더: ${results.casesDir}`,
    `- 호출 수: ${results.totals.calls}`,
    `- 총 입력 토큰: ${results.totals.inputTokens}`,
    `- 총 출력 토큰: ${results.totals.outputTokens}`,
    `- 총 비용: ${formatCost(results.totals.costUsd)}`,
    `- 평균 응답 시간: ${formatMs(results.totals.averageLatencyMs)}`,
    "",
    "## 검사별 통과 수",
    "",
    "| 검사 | 통과 | 실패 |",
    "| --- | ---: | ---: |",
  ];
  for (const row of results.checks) {
    lines.push(`| ${row.label} | ${row.pass} | ${row.fail} |`);
  }
  lines.push("", "## 사례별 결과", "");
  for (const item of results.cases) {
    const passed = item.runs.reduce(
      (sum, run) => sum + run.checks.filter((check) => check.pass).length,
      item.consistency.pass ? 1 : 0,
    );
    const failed = item.runs.reduce(
      (sum, run) => sum + run.checks.filter((check) => !check.pass).length,
      item.consistency.pass ? 0 : 1,
    );
    lines.push(`### ${item.id}`, "");
    lines.push(`- 종류: ${item.kind}`);
    lines.push(`- 캐릭터: ${item.character}`);
    lines.push(`- 반복: ${item.repeat}`);
    lines.push(`- 통과: ${passed}`);
    lines.push(`- 실패: ${failed}`);
    lines.push(
      `- 일관성: ${item.consistency.pass ? "통과" : "실패"} (${item.consistency.reason})`,
    );
    const caseFailures = item.runs.flatMap((run) =>
      run.checks
        .filter((check) => !check.pass)
        .map((check) => ({
          run: run.index + 1,
          label: CHECK_LABELS.get(check.name) || check.name,
          reason: check.reason,
        })),
    );
    if (!item.consistency.pass) {
      caseFailures.push({
        run: null,
        label: "일관성",
        reason: item.consistency.reason,
      });
    }
    if (caseFailures.length === 0) {
      lines.push("- 실패 이유: 없음");
    } else {
      lines.push("- 실패 이유:");
      for (const failure of caseFailures) {
        const where = failure.run === null ? "전체" : `${failure.run}회`;
        lines.push(`  - ${where} ${failure.label}: ${failure.reason}`);
      }
    }
    lines.push("");
  }

  lines.push("## 실패 이유", "");
  if (results.failures.length === 0) {
    lines.push("없음", "");
  } else {
    for (const failure of results.failures) {
      const where = failure.run === null ? "전체" : `${failure.run}회`;
      lines.push(
        `- ${failure.id} ${where} / ${failure.label}: ${failure.reason}`,
      );
    }
    lines.push("");
  }
  return lines.join("\n");
}

export async function runEval(options) {
  if (!options || typeof options.generate !== "function") {
    throw new Error("generate 함수가 필요합니다");
  }
  const root = options.root || repoRoot;
  const casesDir = options.casesDir || path.join(root, "evals/ai-saju/cases");
  const banned =
    options.banned || readJson(path.join(root, "evals/ai-saju/banned.json"));
  const voice =
    options.voice || readJson(path.join(root, "evals/ai-saju/voice.json"));
  const promptAdapter = options.promptAdapter || toAiJsonRequest;
  const concurrency =
    options.concurrency === undefined ? 2 : options.concurrency;
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new Error("동시 호출 수는 1 이상의 정수여야 합니다");
  }
  const cases = loadCases(casesDir, options.only);
  const jobs = [];
  for (const evalCase of cases) {
    const repeat = resolveRepeat(evalCase, options.repeat);
    const request = promptAdapter(evalCase);
    for (let index = 0; index < repeat; index += 1) {
      jobs.push({ evalCase, index, request, repeat });
    }
  }

  const startedAt = options.now instanceof Date ? options.now : new Date();
  const jobResults = await mapWithLimit(jobs, concurrency, async (job) => {
    const raw = await callGenerate(options.generate, job.request);
    return { ...job, result: normalizeResult(raw) };
  });

  const grouped = new Map();
  for (const evalCase of cases) {
    grouped.set(evalCase.id, {
      id: evalCase.id,
      kind: evalCase.kind,
      character: evalCase.character,
      repeat: resolveRepeat(evalCase, options.repeat),
      runs: [],
    });
  }
  for (const job of jobResults) {
    const bucket = grouped.get(job.evalCase.id);
    const evaluated = evaluateRun(job.evalCase, job.result, banned, voice);
    bucket.runs[job.index] = {
      index: job.index,
      ok: job.result.ok === true,
      error: job.result.ok === true ? null : job.result.error,
      message: job.result.ok === true ? "" : job.result.message,
      provider: job.result.provider,
      model: job.result.model,
      latencyMs: job.result.latencyMs,
      usage: job.result.ok === true ? job.result.usage : null,
      tone: evaluated.tone,
      answer: evaluated.answer,
      checks: evaluated.checks,
    };
  }

  const caseResults = [...grouped.values()].map((item) => ({
    ...item,
    consistency: checkConsistency(item.runs.map((run) => run.tone)),
  }));
  const results = {
    startedAt: startedAt.toISOString(),
    casesDir,
    only: options.only || null,
    repeat: options.repeat === undefined ? null : options.repeat,
    totals: summarize(caseResults),
    checks: tallyChecks(caseResults),
    failures: collectFailures(caseResults),
    cases: caseResults,
  };

  const outDir =
    options.outDir || path.join(root, "tmp", "ai-eval", formatStamp(startedAt));
  await mkdir(outDir, { recursive: true });
  await writeFile(
    path.join(outDir, "results.json"),
    `${JSON.stringify(results, null, 2)}\n`,
    "utf8",
  );
  await writeFile(path.join(outDir, "report.md"), buildReport(results), "utf8");
  return { outDir, results };
}

export async function loadProjectGenerate(root = repoRoot) {
  const aiFile = path.join(root, "lib", "ai", "index.ts");
  if (!existsSync(aiFile)) return { status: "missing" };
  try {
    const loaded = loadTypeScriptModule(aiFile, root);
    if (typeof loaded.generateJson !== "function") return { status: "invalid" };
    return { status: "ok", generate: loaded.generateJson };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { status: "import_failed", message };
  }
}

function loadLocalEnv() {
  const file = path.join(repoRoot, ".env.local");
  if (!existsSync(file)) return;
  // 이미 설정된 환경변수는 loadEnvFile이 덮어쓰지 않는다. 값은 출력하지 않는다.
  process.loadEnvFile(file);
}

function runtimeLabel() {
  const name = process.env.AI_PROVIDER?.trim() || "mock";
  if (name === "gemini") {
    return {
      provider: "gemini",
      model: process.env.GEMINI_MODEL?.trim() || "",
    };
  }
  if (name === "openai") {
    return {
      provider: "openai",
      model: process.env.OPENAI_MODEL?.trim() || "",
    };
  }
  if (name === "mock") return { provider: "mock", model: "mock" };
  return { provider: name, model: "" };
}

function printHelp() {
  console.log(
    [
      "사용법: node scripts/ai-eval/run.mjs [--cases 경로] [--repeat 횟수] [--only 사례id] [--out 폴더]",
      "lib/ai/index.ts의 generateJson으로 사례를 평가하고 점수표를 저장한다.",
      "저장 위치는 --out이고, 없으면 tmp/ai-eval/<시각>이다.",
    ].join("\n"),
  );
}

async function main() {
  loadLocalEnv();
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }
  if (args.error) {
    console.error(args.error);
    process.exitCode = 1;
    return;
  }
  const runtime = runtimeLabel();
  console.log(`제공자: ${runtime.provider}, 모델: ${runtime.model}`);
  const loaded = await loadProjectGenerate();
  if (loaded.status === "missing") {
    console.error("lib/ai가 아직 없습니다");
    process.exitCode = 1;
    return;
  }
  if (loaded.status === "import_failed") {
    console.error("lib/ai를 불러오지 못했습니다");
    const firstLine = String(loaded.message || "").split(/\r?\n/, 1)[0];
    if (firstLine) console.error(firstLine);
    process.exitCode = 1;
    return;
  }
  if (loaded.status !== "ok") {
    console.error("lib/ai를 불러오지 못했습니다");
    process.exitCode = 1;
    return;
  }
  const summary = await runEval({
    generate: loaded.generate,
    casesDir: args.casesDir,
    repeat: args.repeat,
    only: args.only,
    outDir: args.outDir,
  });
  console.log(`결과를 저장했습니다: ${summary.outDir}`);
}

function invokedDirectly() {
  const entry = process.argv[1];
  if (!entry) return false;
  const invoked = path.resolve(entry).toLowerCase();
  const self = path.resolve(fileURLToPath(import.meta.url)).toLowerCase();
  return invoked === self;
}

if (invokedDirectly()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
