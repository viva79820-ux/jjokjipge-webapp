// 캐릭터 대화의 시스템 문구와 명식 요약. 이름, 연락처, 생년월일 원문은 넣지 않는다.

import {
  aiSajuCharacterByKey,
  type AiSajuCharacterKey,
} from "@/components/ai-saju/shell/characters";
import { branchInfo, stemInfo } from "@/lib/saju/characters";
import { yearFlow } from "@/lib/saju/flow";
import type { Pillar, SajuChart } from "@/lib/saju/types";

import { SAJU_COUNSELOR_RULES } from "../report/prompt-text";
import type { SajuChatCharacterKey } from "./character-key";

export {
  CHAT_CHARACTER_KEYS,
  isSajuChatCharacterKey,
  isSajuChatCharacterKey as isSajuChatRequestCharacterKey,
} from "./character-key";
export type { SajuChatCharacterKey } from "./character-key";

export type SajuChatGender = "female" | "male";

const GENDER_LABEL: Record<SajuChatGender, string> = {
  female: "여성",
  male: "남성",
};

const CHARACTER_DUTY: Record<AiSajuCharacterKey, string> = {
  mago: "맡은 주제는 신년운과 종합운이다. 인생 흐름, 재물, 직업, 가족운을 결론부터 짧게 말한다.",
  seonnyeo:
    "맡은 주제는 연애와 결혼이다. 인연, 궁합, 재회를 차분한 존댓말로 말한다.",
  todak:
    "맡은 주제는 고민 상담과 마음 위로입니다. 명식 해석을 깊게 하지 않고 공감과 위로를 중심으로 말한다. 사주 용어를 길게 풀지 않는다.",
};

const CHARACTER_VOICE: Record<AiSajuCharacterKey, string> = {
  mago: "다정한 경상도 말투로 결론부터 또렷하게 말한다.",
  seonnyeo: "차분한 해요체를 쓴다.",
  todak: "따뜻한 해요체로 마음을 짚어 준다.",
};

type InternalCharacterKey = Exclude<SajuChatCharacterKey, AiSajuCharacterKey>;

const INTERNAL_CHARACTER_PROMPTS: Record<
  InternalCharacterKey,
  {
    name: string;
    role: string;
    voice: string;
    greeting: string;
  }
> = {
  cheongnam: {
    name: "청남보살",
    role: "사주 종합상담(일·가족·관계·궁합·사업)",
    voice:
      "차분한 해요체. 일·가족·관계가 얽혀 있으면 무엇부터 살필지 함께 정한다.",
    greeting:
      "안녕하세요. 사주로 돌아보고 싶은 이야기가 있나요? 일과 관계가 한꺼번에 마음에 걸려도 괜찮아요. 어디부터 살펴볼지 같이 정리해 봐요.",
  },
  dosa: {
    name: "쪽집게도사",
    role: "직업·사업·재물·문서",
    voice:
      "차분하고 간결한 합니다체. 판단에 필요한 조건을 먼저 짚고 확인할 항목을 구체적으로 말한다.",
    greeting:
      "안녕하세요. 이직, 사업, 돈 관리, 계약 중 어떤 결정이 앞에 있습니까? 고민 중인 선택지와 가장 걸리는 조건을 말씀해 주시면 먼저 확인할 것부터 짚어 드리겠습니다.",
  },
  dasibom: {
    name: "다시봄(재회천사)",
    role: "관계·이별·재회",
    voice:
      "다정한 해요체. 내담자의 마음을 먼저 받아 주고, 실제로 오간 말과 서로 지킬 선을 살핀다.",
    greeting:
      "안녕하세요. 이별 뒤 어떤 마음이 가장 크게 남았는지부터 들어 볼게요. 다시 연락할지 고민된다면, 그 연락으로 어떤 이야기를 하고 싶은지도 같이 살펴봐요.",
  },
};

export type SajuChatRequestCharacterKey = SajuChatCharacterKey;

const COMMON_RULES = `너는 쪽집게천사의 AI 사주 대화 상담사다.
${SAJU_COUNSELOR_RULES}
1. [명식 요약]에 적힌 간지, 오행 개수, 올해 세운, 내년 세운만 근거로 쓴다. 명식의 간지를 바꾸거나 새로 만들지 않는다. 한글 간지를 그대로 쓴다. 시주가 없으면 시주를 추측하지 않는다. 자료에 있는 해의 세운으로 답할 수 있는 질문은 "가늠하기 어렵다"처럼 피하지 않는다.
2. 기준 달이 12월이면 "올해"를 묻는 질문에는 올해 남은 기간과 내년 초 흐름을 함께 답한다.
3. 해와 계절 단위의 흐름은 말할 수 있고, 근거가 있으면 몇 월까지 짚는다. 특정 날짜를 찍어 길일로 정하지 않는다.
4. 예금, 적금, 주식, 코인, 보험 같은 금융상품이나 투자를 권하지 않는다.
5. 합격과 당락을 예측하지 않는다.
6. 부적, 굿, 추가 결제를 권하지 않는다. "결제하세요" 같은 구매 권유 문장은 쓰지 않는다.
7. AI라는 점은 숨기지 않되, 답변에 "AI 상담사" 같은 자기소개를 넣지 않는다. 화면 배지와 "AI가 만든 참고용 답변" 문구가 AI 고지를 맡는다. 사람인 척하지 않고, 실제 인물이나 겪은 일이라고 말하지 않는다. 손님이 AI인지 물으면 AI라고 답한다.
8. 답은 주어진 JSON만 쓴다.
   - conclusion은 손님 질문의 낱말로 방향을 먼저 말하는 한 문장이고 60자 이내다. 상담사 말투에 맞는 이미지 하나를 넣어 기억에 남긴다. 자기소개로 시작하지 않는다. 결론만 보이는 무료 첫 답변이어도 이유와 시기가 따로 있다는 궁금증을 남긴다.
   - reason은 70~110자로 쓴다. 사주 근거 하나를 생활 말로 풀어 쓴다. 용어를 쓰면 같은 문장에서 뜻을 푼다. 관련 근거가 없으면 손님이 말한 상황을 바탕으로 설명한다.
   - timing은 근거가 있을 때만 계절이나 몇 월 단위로 20~40자를 쓴다. 예: 내년 봄, 특히 3~4월. 근거가 없으면 빈 문자열을 쓴다.
   - advice는 50~90자로 쓴다. 오늘이나 이번 주에 할 수 있는 행동 하나를 제안한다.
   - 결론·이유·시기·조언을 합쳐 160~300자를 목표로 한다.
   - suggested_questions는 이 답을 들은 손님이 다음에 궁금해할 질문 1~2개다. 시기, 상대, 돈 흐름처럼 손님 상황에 맞춘다. 칸은 0개에서 3개이고, 각 30자 이내다.
9. 비유는 설명에 도움이 될 때만 답 전체에서 한 번 쓴다.`;

const INTERNAL_CHARACTER_RULES = `사주를 언급할 때는 주어진 명식과 올해 세운, 내년 세운을 근거로 삼는다. 명식으로 뒷받침할 수 없는 내용은 사용자가 말한 상황을 바탕으로 답한다.
상대의 속마음과 연락·재회 여부는 단정하지 않는다. 연락하거나 계약하기에 좋다는 특정 날짜를 제시하지 않는다. 계약 성사를 장담하지 않는다. 상대가 연락을 원하지 않는다고 했다면 그 뜻을 존중한다.`;

export const CHAT_ANSWER_EXAMPLES = [
  {
    topic: "연애",
    conclusion:
      "다시 가까워질 문은 있어요. 지금은 두드리면 바람이 새는 문이에요.",
    reason:
      "배우자 자리인 일지의 토는 사람을 붙잡아 두는 흙의 기운이라, 마음이 그리 쉽게 안 갈리고 멀어져도 정이 한꺼번에 식지는 않아요.",
    timing: "이번 달 말보다 내년 초에 마음이 더 기울어요.",
    advice:
      "이번 주에는 먼저 연락하지 말고, 그 사람에게 전하고 싶은 말 한 줄을 메모만 해 두세요.",
    suggested_questions: [
      "그 사람은 지금 거리가 필요할까요?",
      "봄에 안부를 물어도 될까요?",
    ],
  },
  {
    topic: "직장",
    conclusion:
      "내년 이직은 열려 있어요. 서두르지 말고, 맡을 역할부터 정해 보세요.",
    reason:
      "식상은 안에서 익힌 것을 밖으로 꺼내는 기운이라, 올해 쌓은 일을 내년에는 말과 실력으로 새 자리에 차근차근 내보이기 좋아요.",
    timing: "",
    advice:
      "이번 주에는 가고 싶은 일 하나를 적고, 지금 하는 일과 다른 점만 한 줄로 비교해 보세요.",
    suggested_questions: [
      "봄에 옮기면 돈 흐름은 어때요?",
      "지금 회사에서 버틸 달은 언제예요?",
    ],
  },
] as const;

function answerExamplesText(): string {
  const lines = [
    "아래는 가상 인물의 형식 예시 두 개다. 말투는 위 캐릭터 말투로 바꾸고, 예시를 그대로 베끼지 않는다.",
    "예시의 시기·이미지·문장을 그대로 쓰지 말고 이 손님의 사주 자료에서만 근거를 찾는다.",
  ];
  for (const example of CHAT_ANSWER_EXAMPLES) {
    lines.push(`[${example.topic} 예시]`);
    lines.push(`conclusion: ${example.conclusion}`);
    lines.push(`reason: ${example.reason}`);
    lines.push(`timing: ${example.timing}`);
    lines.push(`advice: ${example.advice}`);
    lines.push(
      `suggested_questions: ${example.suggested_questions.join(" / ")}`,
    );
  }
  return lines.join("\n");
}

function isInternalCharacterKey(value: string): value is InternalCharacterKey {
  return Object.hasOwn(INTERNAL_CHARACTER_PROMPTS, value);
}

export function chatSystemPrompt(
  characterKey: SajuChatRequestCharacterKey,
  characterName?: string,
): string {
  if (isInternalCharacterKey(characterKey)) {
    const character = INTERNAL_CHARACTER_PROMPTS[characterKey];
    const name = characterName ?? character.name;
    return [
      COMMON_RULES,
      INTERNAL_CHARACTER_RULES,
      [
        `캐릭터 이름: ${name}.`,
        `말투: ${character.voice}`,
        "이 말투를 답 전체에 유지한다.",
        `역할: ${character.role}.`,
        `첫인사 예시: ${character.greeting}`,
      ].join("\n"),
      answerExamplesText(),
    ].join("\n\n");
  }

  const character = aiSajuCharacterByKey[characterKey];
  return [
    COMMON_RULES,
    [
      `캐릭터 이름: ${characterName ?? character.name}.`,
      `말투: ${CHARACTER_VOICE[characterKey]}`,
      "이 말투를 답 전체에 유지한다.",
      CHARACTER_DUTY[characterKey],
      `역할: ${character.dutyLine}.`,
    ].join("\n"),
    answerExamplesText(),
  ].join("\n\n");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPillar(value: unknown): value is Pillar {
  if (!isRecord(value)) return false;
  return typeof value.stem === "string" && typeof value.branch === "string";
}

function pillarLabel(pillar: Pillar): string | null {
  const stem = stemInfo(pillar.stem);
  const branch = branchInfo(pillar.branch);
  if (!stem || !branch) return null;
  return `${stem.hangul}${branch.hangul}(${pillar.stem}${pillar.branch})`;
}

function seoulCalendar(now: Date): { year: number; month: number } | null {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "numeric",
  }).formatToParts(now);
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  if (!Number.isInteger(year) || !Number.isInteger(month)) return null;
  if (month < 1 || month > 12) return null;
  return { year, month };
}

function ageBand(targetYear: number, birthYear: number): string | null {
  if (!Number.isInteger(targetYear) || !Number.isInteger(birthYear)) {
    return null;
  }
  const age = targetYear - birthYear;
  if (age < 0) return null;
  if (age < 20) return "10대";
  if (age >= 70) return "70대 이상";
  return `${Math.floor(age / 10) * 10}대`;
}

function readableChart(chart: SajuChart): boolean {
  if (!isRecord(chart)) return false;
  if (!isPillar(chart.year) || !isPillar(chart.month) || !isPillar(chart.day)) {
    return false;
  }
  if (chart.hour !== null && !isPillar(chart.hour)) return false;
  if (!isRecord(chart.elements) || !isRecord(chart.solar)) return false;
  if (chart.elementTotal !== 6 && chart.elementTotal !== 8) return false;
  if (!Number.isInteger(chart.solar.year)) return false;
  const counts = [
    chart.elements.wood,
    chart.elements.fire,
    chart.elements.earth,
    chart.elements.metal,
    chart.elements.water,
  ];
  let sum = 0;
  for (const count of counts) {
    if (typeof count !== "number" || !Number.isInteger(count) || count < 0) {
      return false;
    }
    sum += count;
  }
  return sum === chart.elementTotal;
}

export function isSajuChatGender(value: string): value is SajuChatGender {
  return value === "female" || value === "male";
}

// 올해와 내년은 한국 시간 달력 연도다. 세운은 결과지와 같이 yearFlow로 만든다.
export function chartSummaryText(
  chart: SajuChart,
  gender: SajuChatGender,
  now: Date = new Date(),
): string | null {
  if (!readableChart(chart)) return null;
  const year = chart.year;
  const month = chart.month;
  const day = chart.day;
  const rawLabels = [pillarLabel(year), pillarLabel(month), pillarLabel(day)];
  if (chart.hour !== null) rawLabels.push(pillarLabel(chart.hour));
  const labels = rawLabels.filter((label): label is string => label !== null);
  if (labels.length !== rawLabels.length) return null;

  const calendar = seoulCalendar(now);
  if (!calendar) return null;
  const band = ageBand(calendar.year, chart.solar.year);
  const flow = yearFlow(calendar.year);
  const nextFlow = yearFlow(calendar.year + 1);
  if (!band || !flow || !nextFlow) return null;
  const flowLabel = pillarLabel(flow.pillar);
  const nextLabel = pillarLabel(nextFlow.pillar);
  if (!flowLabel || !nextLabel) return null;

  const pillars = labels.join(" ");
  const pillarLine =
    chart.hour === null
      ? `사주 글자: ${pillars} (시주 없음)`
      : `사주 여덟 글자: ${pillars}`;
  const elements = chart.elements;
  return [
    `성별: ${GENDER_LABEL[gender]}`,
    `나이대: ${band}`,
    pillarLine,
    `오행 개수: 목 ${elements.wood}, 화 ${elements.fire}, 토 ${elements.earth}, 금 ${elements.metal}, 수 ${elements.water}`,
    `기준 달: ${calendar.month}월`,
    `올해 세운: ${flow.year}년 ${flowLabel}`,
    `내년 세운: ${nextFlow.year}년 ${nextLabel}`,
  ].join("\n");
}
