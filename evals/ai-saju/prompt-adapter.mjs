// 대화와 결과지 사례는 명식을 계산한 뒤 실제 요청을 만든다.

import path from "node:path";
import { fileURLToPath } from "node:url";

import { loadTypeScriptModule } from "../../scripts/ai-eval/load-ts.mjs";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

export const REPORT_TOC = {
  newyear: [
    "달마다의 흐름",
    "재물과 소비",
    "직업·학업·이직",
    "대인관계와 귀인",
    "개운과 분기별 할 일",
  ],
  "love-marriage": [
    "배우자 상과 끌리는 이성",
    "인연이 오는 시기",
    "반복되는 갈등과 해결",
    "결혼 준비",
    "궁합과 관계 흐름",
  ],
  get "traditional-saju"() {
    return modules().TRADITIONAL_SAJU_TOC;
  },
};

export const REPORT_CHARACTER = {
  newyear: "mago",
  "love-marriage": "seonnyeo",
  "traditional-saju": "dosa",
};

let loadedModules = null;

function loadReportModule(filename) {
  return loadTypeScriptModule(
    path.join(repoRoot, "lib", "ai-saju", "report", filename),
    repoRoot,
  );
}

function loadChatModule(filename) {
  return loadTypeScriptModule(
    path.join(repoRoot, "lib", "ai-saju", "chat", filename),
    repoRoot,
  );
}

function modules() {
  if (loadedModules) return loadedModules;
  const request = loadReportModule("build-request.ts");
  const schema = loadReportModule("schema.ts");
  const prompt = loadReportModule("prompt-text.ts");
  const chatRequest = loadChatModule("build-request.ts");
  const chatAnswer = loadChatModule("answer.ts");
  const chatPrompt = loadChatModule("prompt.ts");
  loadedModules = {
    saju: loadTypeScriptModule(
      path.join(repoRoot, "lib", "saju", "index.ts"),
      repoRoot,
    ),
    buildReportRequest: request.buildReportRequest,
    validateReportContent: schema.validateReportContent,
    REPORT_SCHEMA: schema.REPORT_SCHEMA,
    TRADITIONAL_SAJU_TOC: schema.TRADITIONAL_SAJU_TOC,
    REPORT_PROMPT_VERSION: prompt.REPORT_PROMPT_VERSION,
    buildChatRequest: chatRequest.buildChatRequest,
    isSajuChatRequestCharacterKey: chatPrompt.isSajuChatRequestCharacterKey,
    parseChatAnswer: chatAnswer.parseChatAnswer,
    CHAT_PROMPT_VERSION: chatAnswer.CHAT_PROMPT_VERSION,
  };
  return loadedModules;
}

export function isEvalChatCharacter(character) {
  return (
    typeof character === "string" &&
    modules().isSajuChatRequestCharacterKey(character)
  );
}

export function reportValidator() {
  const validate = modules().validateReportContent;
  if (typeof validate !== "function") {
    throw new Error("validateReportContent를 불러오지 못했습니다");
  }
  return validate;
}

export function chatParser() {
  const parse = modules().parseChatAnswer;
  if (typeof parse !== "function") {
    throw new Error("parseChatAnswer를 불러오지 못했습니다");
  }
  return parse;
}

function hanjaPillar(pillar) {
  return `${pillar.stem}${pillar.branch}`;
}

export function chartForChecks(chart) {
  return {
    year: hanjaPillar(chart.year),
    month: hanjaPillar(chart.month),
    day: hanjaPillar(chart.day),
    hour: chart.hour ? hanjaPillar(chart.hour) : null,
  };
}

function birthInput(birth) {
  return {
    calendar: birth.calendar,
    year: birth.year,
    month: birth.month,
    day: birth.day,
    hour: birth.hour,
    minute: birth.minute,
  };
}

function calculatedChart(evalCase) {
  const { calculateSaju } = modules().saju;
  const calculated = calculateSaju(birthInput(evalCase.birth));
  if (!calculated.ok) {
    throw new Error(
      `${evalCase.id}: 명식을 계산하지 못했습니다 (${calculated.error})`,
    );
  }
  return calculated.chart;
}

function adaptChat(evalCase) {
  const { buildChatRequest, CHAT_PROMPT_VERSION } = modules();
  const chart = calculatedChart(evalCase);
  const built = buildChatRequest({
    characterKey: evalCase.character,
    chart,
    gender: evalCase.gender,
    history: [],
    question: evalCase.question,
  });
  if (!built.ok) {
    throw new Error(
      `${evalCase.id}: 대화 요청을 만들지 못했습니다 (${built.error})`,
    );
  }
  return {
    request: built.request,
    chart: chartForChecks(chart),
    character: evalCase.character,
    toc: null,
    promptVersion: CHAT_PROMPT_VERSION,
  };
}

function adaptReport(evalCase) {
  const product = evalCase.product;
  if (!Object.hasOwn(REPORT_CHARACTER, product)) {
    throw new Error(`${evalCase.id}: 결과지 상품을 알지 못합니다`);
  }
  const toc = REPORT_TOC[product];
  const character = REPORT_CHARACTER[product];
  const { buildReportRequest, REPORT_PROMPT_VERSION } = modules();
  const chart = calculatedChart(evalCase);
  const built = buildReportRequest({
    productSlug: product,
    characterKey: character,
    toc: toc.slice(),
    chart,
    gender: evalCase.gender,
    targetYear: evalCase.targetYear,
    birthYear: evalCase.birth.year,
  });
  if (!built.ok) {
    throw new Error(
      `${evalCase.id}: 결과지 요청을 만들지 못했습니다 (${built.error})`,
    );
  }
  return {
    request: built.request,
    chart: chartForChecks(chart),
    character,
    toc: toc.slice(),
    promptVersion: REPORT_PROMPT_VERSION,
  };
}

export function adaptEvalCase(evalCase) {
  if (evalCase && evalCase.kind === "report") return adaptReport(evalCase);
  return adaptChat(evalCase);
}

export function toAiJsonRequest(evalCase) {
  return adaptEvalCase(evalCase).request;
}
