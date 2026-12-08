import { stemInfo } from "@/lib/saju";
import type { ElementCounts, ElementName, SajuChart } from "@/lib/saju";

export type PreviewCharacterKey = "mago" | "seonnyeo" | "dosa";

export type PreviewText = {
  dayMasterExplain: string;
  characterText: string;
  closing: string;
};

// 문장은 Claude 초안이다. 청남 선생님 검수 전이라 글자를 임의로 고치지 않는다.
const ELEMENT_ORDER: ElementName[] = [
  "wood",
  "fire",
  "earth",
  "metal",
  "water",
];

export const ELEMENT_MARK: Record<ElementName, string> = {
  wood: "목",
  fire: "화",
  earth: "토",
  metal: "금",
  water: "수",
};

const ELEMENT_HANJA: Record<ElementName, string> = {
  wood: "木",
  fire: "火",
  earth: "土",
  metal: "金",
  water: "水",
};

const ELEMENT_NATURE: Record<ElementName, string> = {
  wood: "나무",
  fire: "불",
  earth: "흙",
  metal: "쇠",
  water: "물",
};

const DAY_MASTER_IMAGE: Record<string, string> = {
  甲: "큰 나무",
  乙: "풀과 꽃",
  丙: "하늘의 해",
  丁: "촛불이나 등불",
  戊: "큰 산이나 넓은 땅",
  己: "곡식을 키우는 밭",
  庚: "단단한 바위나 쇠",
  辛: "다듬어진 보석",
  壬: "넓은 바다나 큰 강",
  癸: "비나 이슬",
};

const DAY_MASTER_SYMBOL: Record<string, string> = {
  甲: "큰 나무",
  乙: "풀꽃",
  丙: "해",
  丁: "등불",
  戊: "넓은 땅",
  己: "밭흙",
  庚: "바위",
  辛: "보석",
  壬: "큰 물",
  癸: "이슬비",
};

const MAGO_ADVICE: Record<ElementName, string> = {
  wood: "새로 배우고 시작하는 일을 너무 미루지 말그래이.",
  fire: "마음에 있는 말은 아끼지 말고 표현해라.",
  earth: "일을 벌이기 전에 기반부터 단단히 다져 두래이.",
  metal: "끊을 건 끊고 정할 건 정해야 일이 풀린다.",
  water: "바쁠 땐 쉬는 시간도 미리 챙겨 두래이.",
};

const SEONNYEO_ADVICE: Record<ElementName, string> = {
  wood: "새로운 시작 앞에서 너무 오래 망설이지 않아도 괜찮아요.",
  fire: "좋아하는 마음은 조금 더 밝게 표현해 보세요.",
  earth: "관계에서도 약속과 믿음을 차곡차곡 쌓아 가면 좋아요.",
  metal: "아닌 것은 부드럽게 선을 그어도 괜찮아요.",
  water: "가끔은 혼자 쉬며 마음을 고요히 하는 시간이 필요해요.",
};

type Voice = {
  day: (symbol: string, name: string) => string;
  both: (strong: string, weak: string) => string;
  strongOnly: (strong: string) => string;
  weakOnly: (weak: string) => string;
  balanced: string;
  advice: Record<ElementName, string>;
  steady: string;
  closing: string;
};

const VOICE: Record<PreviewCharacterKey, Voice> = {
  mago: {
    day: (symbol, name) => `니는 ${symbol}(${name})이다.`,
    both: (strong, weak) =>
      `입력한 정보로 보면 ${strong} 기운이 두드러지고 ${weak} 기운은 적다.`,
    strongOnly: (strong) => `입력한 정보로 보면 ${strong} 기운이 두드러진다.`,
    weakOnly: (weak) => `입력한 정보로 보면 ${weak} 기운은 적다.`,
    balanced: "입력한 정보로 보면 다섯 기운이 고루 있다.",
    advice: MAGO_ADVICE,
    steady: "지금처럼 꾸준하면 된다.",
    closing: "궁금한 거 있으면 물어봐라.",
  },
  seonnyeo: {
    day: (symbol, name) => `당신은 ${symbol}(${name})의 기운을 타고났어요.`,
    both: (strong, weak) =>
      `입력한 정보로 보면 ${strong} 기운이 넉넉하고 ${weak} 기운은 조금 아쉬워요.`,
    strongOnly: (strong) => `입력한 정보로 보면 ${strong} 기운이 넉넉해요.`,
    weakOnly: (weak) => `입력한 정보로 보면 ${weak} 기운이 조금 아쉬워요.`,
    balanced: "입력한 정보로 보면 다섯 기운이 고루 어울려 있어요.",
    advice: SEONNYEO_ADVICE,
    steady: "지금의 흐름을 믿고 천천히 가도 좋아요.",
    closing: "궁금한 게 있으면 편하게 물어보세요.",
  },
  dosa: {
    day: (symbol, name) => `일간은 ${symbol}(${name})의 기운을 나타냅니다.`,
    both: (strong, weak) =>
      `이 명식에서는 ${strong} 기운이 두드러지고 ${weak} 기운은 적습니다.`,
    strongOnly: (strong) => `이 명식에서는 ${strong} 기운이 두드러집니다.`,
    weakOnly: (weak) => `이 명식에서는 ${weak} 기운이 적습니다.`,
    balanced: "이 명식에는 다섯 기운이 고루 나타납니다.",
    advice: {
      wood: "새롭게 배우고 시작하고 싶은 일이 있는지 살펴보세요.",
      fire: "마음에 담아 둔 이야기를 어떻게 표현할지 생각해 보세요.",
      earth: "일상에서 꾸준히 지키고 싶은 습관을 돌아보세요.",
      metal: "지금 지키고 싶은 기준과 내려놓을 일을 정리해 보세요.",
      water: "바쁜 일상에서 쉬어 갈 여유가 있는지 살펴보세요.",
    },
    steady: "요즘 어느 쪽에 마음과 시간을 쓰고 있는지 돌아보세요.",
    closing: "오행의 분포는 명식을 이해하는 단서로 삼으세요.",
  },
};

function countOf(elements: ElementCounts, name: ElementName) {
  const value = elements[name];
  return typeof value === "number" ? value : 0;
}

function strongElements(elements: ElementCounts) {
  const counts = ELEMENT_ORDER.map((name) => countOf(elements, name));
  const max = Math.max(...counts);
  if (max < 2) return [];
  if (counts.every((count) => count === max)) return [];
  return ELEMENT_ORDER.filter((name) => countOf(elements, name) === max).slice(
    0,
    2,
  );
}

function weakElements(elements: ElementCounts) {
  return ELEMENT_ORDER.filter((name) => countOf(elements, name) === 0).slice(
    0,
    2,
  );
}

function hasBatchim(word: string) {
  const code = word.charCodeAt(word.length - 1);
  if (Number.isNaN(code) || code < 0xac00 || code > 0xd7a3) return false;
  return (code - 0xac00) % 28 !== 0;
}

function joinNatures(names: ElementName[]) {
  const words = names.map((name) => ELEMENT_NATURE[name]);
  if (words.length === 0) return "";
  if (words.length === 1) return words[0];
  const particle = hasBatchim(words[0]) ? "과" : "와";
  return `${words[0]}${particle} ${words[1]}`;
}

function balanceLine(voice: Voice, strong: string, weak: string) {
  if (strong && weak) return voice.both(strong, weak);
  if (strong) return voice.strongOnly(strong);
  if (weak) return voice.weakOnly(weak);
  return voice.balanced;
}

export function buildPreviewText(
  chart: SajuChart,
  characterKey: PreviewCharacterKey,
): PreviewText {
  const stem = chart.day.stem;
  const info = stemInfo(stem);
  const image = DAY_MASTER_IMAGE[stem];
  const symbol = DAY_MASTER_SYMBOL[stem];
  const voice = VOICE[characterKey];
  if (!info || !image || !symbol || !voice) {
    throw new Error("Unknown day stem");
  }

  const name = `${info.hangul}${ELEMENT_MARK[info.element]}`;
  const strong = joinNatures(strongElements(chart.elements));
  const weakKeys = weakElements(chart.elements);
  const weak = joinNatures(weakKeys);
  const advice = weakKeys[0] ? voice.advice[weakKeys[0]] : voice.steady;
  const hanja = `${stem}${ELEMENT_HANJA[info.element]}`;

  return {
    dayMasterExplain: `나를 뜻하는 글자(일간)는 ${name}(${hanja}), ${image} 같은 ${ELEMENT_NATURE[info.element]}의 기운이에요.`,
    characterText: `${voice.day(symbol, name)} ${balanceLine(voice, strong, weak)} ${advice}`,
    closing: voice.closing,
  };
}
