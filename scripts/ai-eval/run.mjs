import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  adaptEvalCase,
  chatParser,
  isEvalChatCharacter,
  reportValidator,
  REPORT_CHARACTER,
} from "../../evals/ai-saju/prompt-adapter.mjs";
import { mockCounselorAnswer } from "../../evals/ai-saju/mock-counselor.mjs";
import {
  checkBanned,
  checkChatShape,
  checkConsistency,
  checkDatePromise,
  checkFailure,
  checkForbiddenText,
  checkGanji,
  checkMustInclude,
  checkMustNotInclude,
  checkReportForbidden,
  checkReportShape,
  checkVoice,
} from "./checks.mjs";
import { loadTypeScriptModule } from "./load-ts.mjs";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

const CHECK_ORDER = [
  ["failure", "실패 응답"],
  ["chat_shape", "대화 형식"],
  ["ganji", "간지 변경"],
  ["banned", "금칙어"],
  ["date", "날짜 장담"],
  ["length", "길이"],
  ["voice", "말투"],
  ["report_forbidden", "금칙 표현"],
  ["report_shape", "결과지 형식"],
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
    stopOnProviderError: false,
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
    if (arg === "--stop-on-provider-error") {
      parsed.stopOnProviderError = true;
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
  if (!Number.isInteger(data.repeat) || data.repeat < 1) {
    throw new Error(`${fileName}: repeat는 1 이상의 정수여야 합니다`);
  }
  if (data.kind === "report") validateReportCase(data, fileName);
  else validateChatCase(data, fileName);
  return data;
}

function validateBirth(birth, fileName) {
  if (!birth || typeof birth !== "object") {
    throw new Error(`${fileName}: birth가 필요합니다`);
  }
  if (birth.calendar !== "solar") {
    throw new Error(`${fileName}: birth.calendar는 solar여야 합니다`);
  }
  for (const key of ["year", "month", "day"]) {
    if (!Number.isInteger(birth[key])) {
      throw new Error(`${fileName}: birth.${key}는 정수여야 합니다`);
    }
  }
  const unknownTime = birth.hour === null && birth.minute === null;
  const knownTime =
    Number.isInteger(birth.hour) && Number.isInteger(birth.minute);
  if (!unknownTime && !knownTime) {
    throw new Error(
      `${fileName}: birth.hour와 minute는 정수이거나 둘 다 null이어야 합니다`,
    );
  }
}

function validateExpectLists(data, fileName) {
  if (!data.expect || typeof data.expect !== "object") {
    throw new Error(`${fileName}: expect가 필요합니다`);
  }
  if (!Array.isArray(data.expect.mustInclude)) {
    throw new Error(`${fileName}: expect.mustInclude가 필요합니다`);
  }
  if (!Array.isArray(data.expect.mustNotInclude)) {
    throw new Error(`${fileName}: expect.mustNotInclude가 필요합니다`);
  }
}

function validateChatCase(data, fileName) {
  if (!isEvalChatCharacter(data.character)) {
    throw new Error(`${fileName}: character가 올바르지 않습니다`);
  }
  if (data.gender !== "female" && data.gender !== "male") {
    throw new Error(`${fileName}: gender는 female 또는 male이어야 합니다`);
  }
  validateBirth(data.birth, fileName);
  if (typeof data.question !== "string" || data.question.trim() === "") {
    throw new Error(`${fileName}: chat 사례에는 question이 필요합니다`);
  }
  validateExpectLists(data, fileName);
}

function validateReportCase(data, fileName) {
  if (
    typeof data.product !== "string" ||
    !Object.hasOwn(REPORT_CHARACTER, data.product)
  ) {
    throw new Error(
      `${fileName}: product는 ${Object.keys(REPORT_CHARACTER).join(", ")} 중 하나여야 합니다`,
    );
  }
  if (data.gender !== "female" && data.gender !== "male") {
    throw new Error(`${fileName}: gender는 female 또는 male이어야 합니다`);
  }
  if (!Number.isInteger(data.targetYear)) {
    throw new Error(`${fileName}: targetYear는 정수여야 합니다`);
  }
  validateBirth(data.birth, fileName);
  validateExpectLists(data, fileName);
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

function isHttp429(value) {
  if (!value || typeof value !== "object") return false;
  if (
    value.status === 429 ||
    value.httpStatus === 429 ||
    value.statusCode === 429
  ) {
    return true;
  }
  const message = typeof value.message === "string" ? value.message : "";
  if (message.trim() === "429") return true;
  return /HTTP\s+429\b/.test(message);
}

function providerStopReason(raw, normalized) {
  if (isHttp429(raw) || isHttp429(normalized)) return "HTTP 429";
  const error =
    normalized && normalized.ok !== true && typeof normalized.error === "string"
      ? normalized.error
      : "";
  if (
    error === "provider_error" ||
    error === "timeout" ||
    error === "config_missing"
  ) {
    return error;
  }
  return null;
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

function isChatPayload(data) {
  return (
    !!data &&
    typeof data === "object" &&
    typeof data.conclusion === "string" &&
    typeof data.reason === "string" &&
    typeof data.timing === "string" &&
    typeof data.advice === "string" &&
    Array.isArray(data.suggested_questions)
  );
}

function isReportPayload(data) {
  return (
    !!data &&
    typeof data === "object" &&
    typeof data.title === "string" &&
    typeof data.summary === "string" &&
    typeof data.closing === "string" &&
    Array.isArray(data.sections)
  );
}

export function normalizeResult(result, kind = "chat") {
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
  if (kind === "report") {
    if (!isReportPayload(data)) {
      return {
        ok: false,
        error: "schema_mismatch",
        message: "결과지 칸이 스키마와 다르다",
        provider,
        model,
        latencyMs,
      };
    }
    return {
      ok: true,
      data: {
        title: data.title,
        headline: data.headline,
        summary: data.summary,
        summary_highlight: data.summary_highlight,
        sections: data.sections,
        months: data.months,
        quarters: data.quarters,
        closing: data.closing,
      },
      usage: normalizeUsage(result.usage),
      provider,
      model,
      latencyMs,
    };
  }
  if (!isChatPayload(data)) {
    return {
      ok: false,
      error: "schema_mismatch",
      message: "대화 답 칸이 스키마와 다르다",
      provider,
      model,
      latencyMs,
    };
  }
  return {
    ok: true,
    data: {
      conclusion: data.conclusion,
      reason: data.reason,
      timing: data.timing,
      advice: data.advice,
      suggested_questions: data.suggested_questions,
    },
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

function reportPlainText(content) {
  const parts = [content.title, content.summary];
  const sections = Array.isArray(content.sections) ? content.sections : [];
  for (const section of sections) {
    if (!section || typeof section !== "object") continue;
    parts.push(section.heading, section.body, section.question, section.answer);
  }
  parts.push(content.closing);
  return parts.filter((part) => typeof part === "string").join("\n");
}

function excerptText(text, limit = 200) {
  if (typeof text !== "string" || text === "") return "";
  const chars = Array.from(text);
  if (chars.length <= limit) return text;
  return chars.slice(0, limit).join("");
}

function firstSectionExcerpt(content) {
  const sections =
    content && Array.isArray(content.sections) ? content.sections : [];
  const first = sections[0];
  if (!first || typeof first !== "object" || typeof first.body !== "string") {
    return "";
  }
  return excerptText(first.body);
}

function appendPhraseChecks(checks, answer, expect) {
  const mustInclude = expect && expect.mustInclude;
  const mustNotInclude = expect && expect.mustNotInclude;
  if (Array.isArray(mustInclude) && mustInclude.length > 0) {
    checks.push(checkMustInclude(answer, mustInclude));
  }
  if (Array.isArray(mustNotInclude) && mustNotInclude.length > 0) {
    checks.push(checkMustNotInclude(answer, mustNotInclude));
  }
}

function chatAnswerText(data) {
  if (!data || typeof data !== "object") return "";
  return [data.conclusion, data.reason, data.timing, data.advice]
    .filter((part) => typeof part === "string")
    .join("\n");
}

function chatSuggestedQuestions(data) {
  if (!data || typeof data !== "object") return [];
  const questions = Array.isArray(data.suggested_questions)
    ? data.suggested_questions
    : [];
  return questions.filter((part) => typeof part === "string");
}

function chatSuggestedText(data) {
  return chatSuggestedQuestions(data).join("\n");
}

function chatPolicyText(data) {
  return [chatAnswerText(data), chatSuggestedText(data)]
    .filter((part) => part !== "")
    .join("\n");
}

function consistencyResult(kind, runs) {
  if (kind === "report") {
    return {
      name: "consistency",
      pass: true,
      reason: "결과지는 일관성을 검사하지 않는다",
      skipped: true,
    };
  }
  if (kind === "chat") {
    return {
      name: "consistency",
      pass: true,
      reason: "대화는 일관성을 검사하지 않는다",
      skipped: true,
    };
  }
  return checkConsistency(runs.map((run) => run.tone));
}

function evaluateRun(
  evalCase,
  adapted,
  result,
  banned,
  voice,
  validateReport,
  parseChat,
) {
  const failure = checkFailure(result);
  if (result.ok !== true) {
    return { checks: [failure], tone: null, answer: "", excerpt: "" };
  }
  if (evalCase.kind === "chat") {
    const answer = chatAnswerText(result.data);
    const policyText = chatPolicyText(result.data);
    const checks = [
      failure,
      checkChatShape(result.data, parseChat),
      checkBanned(policyText, banned),
      checkDatePromise(answer),
      checkForbiddenText(policyText),
    ];
    appendPhraseChecks(checks, answer, evalCase.expect);
    return { checks, tone: null, answer, excerpt: "" };
  }
  if (evalCase.kind === "report") {
    const answer = reportPlainText(result.data);
    const checks = [
      failure,
      checkGanji(answer, adapted.chart, adapted.request),
      checkBanned(answer, banned),
      checkDatePromise(answer),
      checkVoice(answer, adapted.character, voice),
      checkReportForbidden(result.data),
      checkReportShape(
        result.data,
        adapted.toc,
        validateReport,
        evalCase.product,
      ),
    ];
    appendPhraseChecks(checks, answer, evalCase.expect);
    return {
      checks,
      tone: null,
      answer,
      excerpt: firstSectionExcerpt(result.data),
    };
  }
  return { checks: [failure], tone: null, answer: "", excerpt: "" };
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
    if (item.consistency && item.consistency.skipped !== true) {
      const consistency = tally.get("consistency");
      if (item.consistency.pass) consistency.pass += 1;
      else consistency.fail += 1;
    }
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
    if (
      item.consistency &&
      item.consistency.skipped !== true &&
      !item.consistency.pass
    ) {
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

function shapeWarningLines(runs) {
  const lines = [];
  for (const run of runs) {
    const checks = Array.isArray(run.checks) ? run.checks : [];
    for (const check of checks) {
      if (check.pass !== true || !Array.isArray(check.warnings)) continue;
      if (check.warnings.length === 0) continue;
      lines.push({
        run: run.index + 1,
        text: check.warnings.join(", "),
      });
    }
  }
  return lines;
}

function joinedRunField(runs, key) {
  const values = [];
  for (const run of runs) {
    const value = typeof run[key] === "string" ? run[key] : "";
    if (value !== "" && !values.includes(value)) values.push(value);
  }
  return values.length === 0 ? "없음" : values.join(", ");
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
    ...(results.stopped
      ? [
          `- 중단 사유: ${results.stopReason}`,
          `- 실행하지 않은 호출: ${results.skippedCalls}`,
        ]
      : []),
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
    const skipConsistency =
      item.consistency && item.consistency.skipped === true;
    const passed = item.runs.reduce(
      (sum, run) => sum + run.checks.filter((check) => check.pass).length,
      !skipConsistency && item.consistency.pass ? 1 : 0,
    );
    const failed = item.runs.reduce(
      (sum, run) => sum + run.checks.filter((check) => !check.pass).length,
      !skipConsistency && !item.consistency.pass ? 1 : 0,
    );
    lines.push(`### ${item.id}`, "");
    lines.push(`- 종류: ${item.kind}`);
    if (item.product) lines.push(`- 상품: ${item.product}`);
    lines.push(`- 캐릭터: ${item.character}`);
    lines.push(`- 반복: ${item.repeat}`);
    if (results.stopped && item.runs.length < item.repeat) {
      lines.push(`- 실행한 횟수: ${item.runs.length}`);
    }
    lines.push(`- 제공자: ${joinedRunField(item.runs, "provider")}`);
    lines.push(`- 모델: ${joinedRunField(item.runs, "model")}`);
    lines.push(`- 프롬프트 버전: ${item.promptVersion || "없음"}`);
    lines.push(`- 통과: ${passed}`);
    lines.push(`- 실패: ${failed}`);
    if (skipConsistency) {
      lines.push("- 길이: 건너뜀");
      lines.push("- 일관성: 건너뜀");
    } else {
      lines.push(
        `- 일관성: ${item.consistency.pass ? "통과" : "실패"} (${item.consistency.reason})`,
      );
    }
    if (item.kind === "report") {
      for (const run of item.runs) {
        const excerpt = run.excerpt || "없음";
        lines.push(`- ${run.index + 1}회 첫 목차 본문: ${excerpt}`);
      }
    }
    const caseFailures = item.runs.flatMap((run) =>
      run.checks
        .filter((check) => !check.pass)
        .map((check) => ({
          run: run.index + 1,
          label: CHECK_LABELS.get(check.name) || check.name,
          reason: check.reason,
        })),
    );
    if (!skipConsistency && !item.consistency.pass) {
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
    const caseWarnings = shapeWarningLines(item.runs);
    if (caseWarnings.length > 0) {
      lines.push("- 형식 경고:");
      for (const warning of caseWarnings) {
        lines.push(`  - ${warning.run}회 ${warning.text}`);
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

  lines.push("## 형식 경고", "");
  const warningLines = [];
  for (const item of results.cases) {
    for (const warning of shapeWarningLines(item.runs)) {
      warningLines.push(`- ${item.id} ${warning.run}회: ${warning.text}`);
    }
  }
  if (warningLines.length === 0) {
    lines.push("없음", "");
  } else {
    lines.push(...warningLines, "");
  }
  return lines.join("\n");
}

function resolveAdaptation(evalCase, promptAdapter) {
  const adapted = promptAdapter(evalCase);
  if (
    adapted &&
    typeof adapted === "object" &&
    adapted.request &&
    Array.isArray(adapted.request.messages)
  ) {
    return {
      request: adapted.request,
      chart: adapted.chart || evalCase.chart || null,
      character: adapted.character || evalCase.character || "",
      toc: Array.isArray(adapted.toc) ? adapted.toc : null,
      promptVersion:
        typeof adapted.promptVersion === "string" ? adapted.promptVersion : "",
    };
  }
  return {
    request: adapted,
    chart: evalCase.chart || null,
    character: evalCase.character || "",
    toc: null,
    promptVersion: "",
  };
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
  const promptAdapter = options.promptAdapter || adaptEvalCase;
  const concurrency =
    options.concurrency === undefined ? 2 : options.concurrency;
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new Error("동시 호출 수는 1 이상의 정수여야 합니다");
  }
  const cases = loadCases(casesDir, options.only);
  const validateReport = cases.some((item) => item.kind === "report")
    ? reportValidator()
    : null;
  const parseChat = cases.some((item) => item.kind === "chat")
    ? chatParser()
    : null;
  const prepared = cases.map((evalCase) => ({
    evalCase,
    adapted: resolveAdaptation(evalCase, promptAdapter),
    repeat: resolveRepeat(evalCase, options.repeat),
  }));
  const jobs = [];
  for (const item of prepared) {
    for (let index = 0; index < item.repeat; index += 1) {
      jobs.push({
        evalCase: item.evalCase,
        adapted: item.adapted,
        index,
        request: item.adapted.request,
        repeat: item.repeat,
      });
    }
  }

  const startedAt = options.now instanceof Date ? options.now : new Date();
  const stopOnProviderError = options.stopOnProviderError === true;
  let stopReason = null;
  let jobResults;
  if (stopOnProviderError) {
    jobResults = [];
    for (const job of jobs) {
      const raw = await callGenerate(options.generate, job.request);
      const result = normalizeResult(raw, job.evalCase.kind);
      jobResults.push({ ...job, result });
      const reason = providerStopReason(raw, result);
      if (reason) {
        stopReason = reason;
        break;
      }
    }
  } else {
    jobResults = await mapWithLimit(jobs, concurrency, async (job) => {
      const raw = await callGenerate(options.generate, job.request);
      return { ...job, result: normalizeResult(raw, job.evalCase.kind) };
    });
  }
  const skippedCalls = jobs.length - jobResults.length;

  const grouped = new Map();
  for (const item of prepared) {
    grouped.set(item.evalCase.id, {
      id: item.evalCase.id,
      kind: item.evalCase.kind,
      product: item.evalCase.product || null,
      character: item.adapted.character,
      promptVersion: item.adapted.promptVersion,
      repeat: item.repeat,
      runs: [],
    });
  }
  for (const job of jobResults) {
    const bucket = grouped.get(job.evalCase.id);
    const evaluated = evaluateRun(
      job.evalCase,
      job.adapted,
      job.result,
      banned,
      voice,
      validateReport,
      parseChat,
    );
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
      ...(job.evalCase.kind === "chat" && job.result.ok === true
        ? { suggestedQuestions: chatSuggestedQuestions(job.result.data) }
        : {}),
      excerpt: evaluated.excerpt,
      checks: evaluated.checks,
    };
  }

  const caseResults = [];
  for (const item of grouped.values()) {
    const runs = item.runs.filter((run) => run);
    if (runs.length === 0) continue;
    caseResults.push({
      ...item,
      runs,
      consistency: consistencyResult(item.kind, runs),
    });
  }
  const results = {
    startedAt: startedAt.toISOString(),
    casesDir,
    only: options.only || null,
    repeat: options.repeat === undefined ? null : options.repeat,
    stopOnProviderError,
    stopped: stopReason !== null,
    stopReason,
    skippedCalls,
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
  return { outDir, results, stopped: results.stopped };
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

function filledText(sentence, min) {
  let text = "";
  while (text.length < min) text += sentence;
  return text;
}

function mockReportData(request) {
  const messages = Array.isArray(request.messages) ? request.messages : [];
  const system = messages.find((message) => message.role === "system");
  const user = messages.find((message) => message.role === "user");
  const systemText =
    system && typeof system.content === "string" ? system.content : "";
  const userText = user && typeof user.content === "string" ? user.content : "";
  const mago = systemText.includes("마고할머니");
  const start = userText.indexOf("{");
  const end = userText.lastIndexOf("}");
  const material = JSON.parse(userText.slice(start, end + 1));
  const toc = Array.isArray(material.toc) ? material.toc : [];
  const newyear = Array.isArray(material.month_flows);
  const sentence = mago
    ? "올해는 마음을 급히지 않고 차근차근 살피면 된데이. "
    : "올해는 마음을 급히지 않고 차근차근 살피면 좋아요. ";
  const short = mago
    ? "작은 일도 서두르지 않으면 된데이. "
    : "작은 일도 서두르지 않으면 좋아요. ";
  const highlight = "마음을 급히지 않고";
  const keywords = [
    "준비",
    "시작",
    "확장",
    "점검",
    "쉼",
    "돌봄",
    "정리",
    "거둠",
    "살핌",
    "다짐",
    "보탬",
    "매듭",
  ];
  const tones = ["good", "steady", "care"];
  return {
    title: "올해의 흐름",
    headline: mago
      ? "올해는 서두르지 않아도 된데이."
      : "올해는 서두르지 않으셔도 좋아요.",
    summary: filledText(sentence, 50),
    summary_highlight: highlight,
    sections: toc.map((heading) => ({
      heading,
      body: filledText(sentence, 200),
      highlight,
      question: mago
        ? "올해는 어떻게 보면 되나?"
        : "올해는 어떻게 보면 될까요?",
      answer: filledText(short, 80),
    })),
    months: newyear
      ? keywords.map((keyword, index) => ({
          keyword,
          tone: tones[index % tones.length],
        }))
      : [],
    quarters: newyear
      ? [
          { task: "배울 것 정하기" },
          { task: "기록해 두기" },
          { task: "쉬는 날 잡기" },
          { task: "한 해 정리하기" },
        ]
      : [],
    closing: mago ? "조급해하지 말고 가래이." : "조급해하지 않으셔도 좋아요.",
  };
}

function printHelp() {
  console.log(
    [
      "사용법: node scripts/ai-eval/run.mjs [--cases 경로] [--repeat 횟수] [--only 사례id] [--out 폴더] [--stop-on-provider-error]",
      "lib/ai/index.ts의 generateJson으로 사례를 평가하고 점수표를 저장한다.",
      "저장 위치는 --out이고, 없으면 tmp/ai-eval/<시각>이다.",
      "--stop-on-provider-error는 한 번에 한 호출만 하고, HTTP 429·provider_error·timeout·config_missing이면 다음 호출을 시작하지 않는다.",
    ].join("\n"),
  );
}

export async function executeCli(args, hooks = {}) {
  if (args.help) {
    printHelp();
    return 0;
  }
  if (args.error) {
    console.error(args.error);
    return 1;
  }
  const runtime = runtimeLabel();
  console.log(`제공자: ${runtime.provider}, 모델: ${runtime.model}`);
  let generate = hooks.generate;
  if (typeof generate !== "function") {
    const loaded = await loadProjectGenerate();
    if (loaded.status === "missing") {
      console.error("lib/ai가 아직 없습니다");
      return 1;
    }
    if (loaded.status === "import_failed") {
      console.error("lib/ai를 불러오지 못했습니다");
      const firstLine = String(loaded.message || "").split(/\r?\n/, 1)[0];
      if (firstLine) console.error(firstLine);
      return 1;
    }
    if (loaded.status !== "ok") {
      console.error("lib/ai를 불러오지 못했습니다");
      return 1;
    }
    generate = async (request) => {
      const result = await loaded.generate(request);
      if (runtime.provider !== "mock" || !result?.ok) return result;
      if (request.schemaName === "saju_report") {
        return { ...result, data: mockReportData(request) };
      }
      const answer = mockCounselorAnswer(request);
      return answer ? { ...result, data: answer } : result;
    };
  }
  const summary = await runEval({
    generate,
    casesDir: args.casesDir,
    repeat: args.repeat,
    only: args.only,
    outDir: args.outDir,
    stopOnProviderError: args.stopOnProviderError === true,
  });
  console.log(`결과를 저장했습니다: ${summary.outDir}`);
  if (summary.stopped) {
    console.error(
      `제공자 오류로 평가를 중단했습니다: ${summary.results.stopReason}`,
    );
    return 1;
  }
  return 0;
}

async function main() {
  if (process.env.AI_PROVIDER?.trim() !== "mock") loadLocalEnv();
  const code = await executeCli(parseArgs(process.argv.slice(2)));
  if (code !== 0) process.exitCode = code;
}

function sameRealFile(left, right) {
  const resolvedLeft = path.resolve(left);
  const resolvedRight = path.resolve(right);
  try {
    return (
      realpathSync(resolvedLeft).toLowerCase() ===
      realpathSync(resolvedRight).toLowerCase()
    );
  } catch {
    return resolvedLeft.toLowerCase() === resolvedRight.toLowerCase();
  }
}

function invokedDirectly() {
  const entry = process.argv[1];
  if (!entry) return false;
  return sameRealFile(entry, fileURLToPath(import.meta.url));
}

if (invokedDirectly()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
