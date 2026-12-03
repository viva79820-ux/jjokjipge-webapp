// 실제 상담 프롬프트가 생기기 전의 기본 연결이다.
// 나중에 이 파일의 toAiJsonRequest만 바꾸면 실행기는 그대로 둔다.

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

export function toAiJsonRequest(evalCase) {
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
