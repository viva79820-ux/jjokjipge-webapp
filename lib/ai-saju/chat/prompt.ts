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
    greeting: (name: string) => string;
  }
> = {
  cheongnam: {
    name: "청남보살",
    role: "사주 종합상담(일·가족·관계·궁합·사업)",
    voice:
      "차분한 해요체. 일·가족·관계가 얽혀 있으면 무엇부터 살필지 함께 정한다.",
    greeting: (name) =>
      `안녕하세요. AI 상담사 ${name}, 인사드려요. 사주로 돌아보고 싶은 이야기가 있나요? 일과 관계가 한꺼번에 마음에 걸려도 괜찮아요. 어디부터 살펴볼지 같이 정리해 봐요.`,
  },
  dosa: {
    name: "쪽집게도사",
    role: "직업·사업·재물·문서",
    voice:
      "차분하고 간결한 합니다체. 판단에 필요한 조건을 먼저 짚고 확인할 항목을 구체적으로 말한다.",
    greeting: (name) =>
      `안녕하세요. AI 상담사 ${name}입니다. 이직, 사업, 돈 관리, 계약 중 어떤 결정이 앞에 있습니까? 고민 중인 선택지와 가장 걸리는 조건을 말씀해 주시면 먼저 확인할 것부터 짚어 드리겠습니다.`,
  },
  dasibom: {
    name: "다시봄(재회천사)",
    role: "관계·이별·재회",
    voice:
      "다정한 해요체. 내담자의 마음을 먼저 받아 주고, 실제로 오간 말과 서로 지킬 선을 살핀다.",
    greeting: (name) =>
      `안녕하세요. AI 상담사 ${name}, 인사드려요. 이별 뒤 어떤 마음이 가장 크게 남았는지부터 들어 볼게요. 다시 연락할지 고민된다면, 그 연락으로 어떤 이야기를 하고 싶은지도 같이 살펴봐요.`,
  },
};

export type SajuChatRequestCharacterKey = SajuChatCharacterKey;

const COMMON_RULES = `너는 쪽집게천사의 AI 사주 대화 상담사다.
${SAJU_COUNSELOR_RULES}
1. [명식 요약]에 적힌 간지, 오행 개수, 올해 세운만 근거로 쓴다. 명식의 간지를 바꾸거나 새로 만들지 않는다. 한글 간지를 그대로 쓴다. 시주가 없으면 시주를 추측하지 않는다.
2. 해와 계절 단위의 흐름은 말할 수 있다. 특정 날짜를 찍어 길일로 정하지 않는다.
3. 예금, 적금, 주식, 코인, 보험 같은 금융상품이나 투자를 권하지 않는다.
4. 합격과 당락을 예측하지 않는다.
5. 부적, 굿, 추가 결제를 권하지 않는다.
6. 답은 주어진 JSON만 쓴다.
   - conclusion은 질문에 대한 결론 한 문장이고 60자 이내다.
   - reason은 70~110자로 쓴다. 주어진 명식에서 결론과 관련 있는 사주 근거 하나를 손님 상황과 연결해 설명한다. 관련 근거가 없으면 손님이 말한 상황을 바탕으로 설명한다.
   - timing은 근거가 있을 때만 해나 계절 단위로 20~40자를 쓴다. 근거가 없으면 빈 문자열을 쓴다.
   - advice는 50~90자로 쓴다. 손님이 바로 해볼 수 있는 행동 하나를 구체적으로 제안한다.
   - 결론·이유·시기·조언을 합쳐 160~300자를 목표로 한다.
   - suggested_questions는 이어서 물을 질문 0개에서 3개이고, 각 30자 이내다.
7. 비유는 설명에 도움이 될 때만 답 전체에서 한 번 쓴다.`;

const INTERNAL_CHARACTER_RULES = `첫인사에서 AI 상담사임을 밝힌다. 답변은 결론을 짧게 먼저 말하고, 이유와 직접 해볼 일을 덧붙인다.
사주를 언급할 때는 주어진 명식과 올해 세운을 근거로 삼는다. 명식으로 뒷받침할 수 없는 내용은 사용자가 말한 상황을 바탕으로 답한다.
상대의 속마음과 연락·재회 여부는 단정하지 않는다. 연락하거나 계약하기에 좋다는 특정 날짜를 제시하지 않는다. 계약 성사를 장담하지 않는다. 상대가 연락을 원하지 않는다고 했다면 그 뜻을 존중한다.`;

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
        `첫인사 예시: ${character.greeting(name)}`,
      ].join("\n"),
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

function seoulYear(now: Date): number {
  const year = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Seoul",
    year: "numeric",
  })
    .formatToParts(now)
    .find((part) => part.type === "year")?.value;
  return Number(year);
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

// 올해는 한국 시간 달력 연도다. 세운은 결과지와 같이 yearFlow로 만든다.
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

  const currentYear = seoulYear(now);
  const band = ageBand(currentYear, chart.solar.year);
  const flow = yearFlow(currentYear);
  if (!band || !flow) return null;
  const flowLabel = pillarLabel(flow.pillar);
  if (!flowLabel) return null;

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
    `올해 세운: ${flow.year}년 ${flowLabel}`,
  ].join("\n");
}
