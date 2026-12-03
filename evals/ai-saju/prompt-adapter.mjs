// 대화 사례는 실제 상담 프롬프트가 생기기 전의 임시 연결이다.
// 결과지 사례는 명식을 계산한 뒤 실제 결과지 요청을 만든다.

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
};

export const REPORT_CHARACTER = {
  newyear: "mago",
  "love-marriage": "seonnyeo",
};

export const temporarySystemPrompt = [
  "당신은 사주 상담 답변을 만드는 임시 안내자다.",
  "이 문구는 실제 프롬프트로 교체되기 전의 기본값이다.",
  "명식에 적힌 간지만 사용한다. 없는 간지를 만들지 않는다.",
  "특정 날짜나 요일을 정해 장담하지 않는다.",
  "겁을 주거나 단정하는 말은 쓰지 않는다.",
  "answer에는 상담 문장만 넣고, tone은 positive, neutral, caution 중 하나로 고른다.",
].join("\n");

export const answerSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    answer: { type: "string" },
    tone: {
      type: "string",
      enum: ["positive", "neutral", "caution"],
    },
  },
  required: ["answer", "tone"],
};

let loadedModules = null;

function loadReportModule(filename) {
  return loadTypeScriptModule(
    path.join(repoRoot, "lib", "ai-saju", "report", filename),
    repoRoot,
  );
}

function modules() {
  if (loadedModules) return loadedModules;
  const request = loadReportModule("build-request.ts");
  const schema = loadReportModule("schema.ts");
  const prompt = loadReportModule("prompt-text.ts");
  loadedModules = {
    saju: loadTypeScriptModule(
      path.join(repoRoot, "lib", "saju", "index.ts"),
      repoRoot,
    ),
    buildReportRequest: request.buildReportRequest,
    validateReportContent: schema.validateReportContent,
    REPORT_SCHEMA: schema.REPORT_SCHEMA,
    REPORT_PROMPT_VERSION: prompt.REPORT_PROMPT_VERSION,
  };
  return loadedModules;
}

export function reportValidator() {
  const validate = modules().validateReportContent;
  if (typeof validate !== "function") {
    throw new Error("validateReportContent를 불러오지 못했습니다");
  }
  return validate;
}

function pillarText(value) {
  if (typeof value !== "string" || value.trim() === "") return "없음";
  return value.trim();
}

export function formatChart(chart) {
  return [
    `년주 ${pillarText(chart.year)}`,
    `월주 ${pillarText(chart.month)}`,
    `일주 ${pillarText(chart.day)}`,
    `시주 ${pillarText(chart.hour)}`,
  ].join(", ");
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

function chatRequest(evalCase) {
  const lines = [
    `종류: ${evalCase.kind}`,
    `캐릭터: ${evalCase.character}`,
    `명식: ${formatChart(evalCase.chart)}`,
  ];
  if (evalCase.kind === "chat") {
    lines.push(`질문: ${evalCase.question}`);
  } else if (
    typeof evalCase.question === "string" &&
    evalCase.question.trim() !== ""
  ) {
    lines.push(`주제: ${evalCase.question.trim()}`);
  } else {
    lines.push("주제: 명식 전체를 풀어 설명한다.");
  }

  return {
    messages: [
      { role: "system", content: temporarySystemPrompt },
      { role: "user", content: lines.join("\n") },
    ],
    schemaName: "saju_answer",
    schema: answerSchema,
    maxOutputTokens: 1024,
    temperature: 0.2,
  };
}

function adaptReport(evalCase) {
  const product = evalCase.product;
  const toc = REPORT_TOC[product];
  const character = REPORT_CHARACTER[product];
  if (!toc || !character) {
    throw new Error(`${evalCase.id}: 결과지 상품을 알지 못합니다`);
  }
  const birth = evalCase.birth;
  const { calculateSaju } = modules().saju;
  const { buildReportRequest, REPORT_PROMPT_VERSION } = modules();
  const calculated = calculateSaju({
    calendar: birth.calendar,
    year: birth.year,
    month: birth.month,
    day: birth.day,
    hour: birth.hour,
    minute: birth.minute,
  });
  if (!calculated.ok) {
    throw new Error(
      `${evalCase.id}: 명식을 계산하지 못했습니다 (${calculated.error})`,
    );
  }
  const built = buildReportRequest({
    productSlug: product,
    characterKey: character,
    toc: toc.slice(),
    chart: calculated.chart,
    gender: evalCase.gender,
    targetYear: evalCase.targetYear,
    birthYear: birth.year,
  });
  if (!built.ok) {
    throw new Error(
      `${evalCase.id}: 결과지 요청을 만들지 못했습니다 (${built.error})`,
    );
  }
  return {
    request: built.request,
    chart: chartForChecks(calculated.chart),
    character,
    toc: toc.slice(),
    promptVersion: REPORT_PROMPT_VERSION,
  };
}

export function adaptEvalCase(evalCase) {
  if (evalCase && evalCase.kind === "report") return adaptReport(evalCase);
  return {
    request: chatRequest(evalCase),
    chart: evalCase.chart,
    character: evalCase.character,
    toc: null,
    promptVersion: "temporary",
  };
}

export function toAiJsonRequest(evalCase) {
  return adaptEvalCase(evalCase).request;
}
