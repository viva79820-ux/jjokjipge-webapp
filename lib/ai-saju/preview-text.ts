import {
  branchInfo,
  monthFlows,
  stemInfo,
  tenGodOfBranch,
  tenGodOfStem,
  yearFlow,
} from "@/lib/saju";
import type { ElementName, MonthFlow, SajuChart, TenGod } from "@/lib/saju";
import {
  elementScenes,
  elementTurns,
  newYearReportTeaser,
  tenGodCopy,
} from "./newyear-preview-copy";
import { previewElements } from "./preview-elements";
import {
  traditionalDayMasters,
  traditionalElements,
} from "./traditional-preview-copy";

export const NEW_YEAR_PREVIEW_YEAR = 2027;

export type PreviewCharacterKey = "mago" | "seonnyeo" | "dosa";

type NewYearPreview = {
  headline: string;
  overview: string;
  fields: { label: string; text: string }[];
  firstHalf: string;
  secondHalf: string;
  reportTeaser: string;
};

export type TraditionalPreview = {
  headline: string;
  birthSeason: string;
  strengths: [string, string];
  fatigue: [string, string];
  fields: { label: string; text: string }[];
};

export type PreviewText = {
  dayMaster: string;
  distribution: string;
  example: string;
  zeroExplanation: string | null;
  dailyAction: string;
  newYear?: NewYearPreview;
  traditional?: TraditionalPreview;
};

const dayMasterImages: Record<string, string> = {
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

const countWords = ["", "한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟"];

const elementExamples = [
  {
    key: "water",
    subject: "수는",
    action: "먼저 해본 사람의 경험을 참고",
  },
  {
    key: "wood",
    subject: "목은",
    action: "떠오른 방법 두세 가지를 메모",
  },
  {
    key: "fire",
    subject: "화는",
    action: "방법 하나를 짧게 시험",
  },
  {
    key: "earth",
    subject: "토는",
    action: "다음에 이어서 할 일을 달력에 기록",
  },
  {
    key: "metal",
    subject: "금은",
    action: "연습에 걸린 시간을 기준으로 다음 연습 방법을 결정",
  },
] as const;

const birthSeasons: Readonly<Record<string, string>> = {
  寅: "봄",
  卯: "봄",
  辰: "봄",
  巳: "여름",
  午: "여름",
  未: "여름",
  申: "가을",
  酉: "가을",
  戌: "가을",
  亥: "겨울",
  子: "겨울",
  丑: "겨울",
};

const traditionalSeasonScenes: Readonly<Record<string, string>> = {
  봄: "새 일을 시작할 때",
  여름: "여러 사람이 바삐 움직일 때",
  가을: "일의 가닥을 잡아야 할 때",
  겨울: "잠시 걸음을 늦추고 다음을 준비할 때",
};

function traditionalReading(
  chart: SajuChart,
  dayName: string,
  dayElement: ElementName,
  most: readonly { key: ElementName }[],
) {
  const day = traditionalDayMasters[chart.day.stem];
  const season = birthSeasons[chart.month.branch];
  const monthElement = branchInfo(chart.month.branch)?.element;
  if (!day || !season || !monthElement) return null;

  // 최다 오행이 여럿이면 월지, 일간, 오행 표 순으로 장면의 기준을 고른다.
  const { key } =
    most.find((item) => item.key === monthElement) ??
    most.find((item) => item.key === dayElement) ??
    most[0];
  const element = traditionalElements[key];
  const traditional: TraditionalPreview = {
    headline: `${traditionalSeasonScenes[season]}, ${day.headlines[key]} 사람입니다.`,
    birthSeason: `${season}에 태어난 ${dayName}의 결을 살폈습니다.`,
    strengths: [day.strength, element.strength],
    fatigue: [day.fatigue, element.fatigue],
    fields: [
      { label: "일·직업", text: day.work },
      { label: "재물", text: element.money },
      { label: "사람·관계", text: day.people },
      { label: "문서·계약", text: element.documents },
    ],
  };
  return { traditional, dailyAction: element.dailyAction };
}

// 결과지와 같은 입춘 기준으로 여섯 달씩 묶는다. 동률이면 먼저 나온 기운을 쓴다.
function halfYearTheme(dayStem: string, months: MonthFlow[]) {
  const counts = new Map<TenGod, number>();
  for (const { pillar } of months) {
    for (const god of [
      tenGodOfStem(dayStem, pillar.stem),
      tenGodOfBranch(dayStem, pillar.branch),
    ]) {
      if (god) counts.set(god, (counts.get(god) ?? 0) + 1);
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
}

function newYearReading(
  chart: SajuChart,
  dayName: string,
  most: { key: keyof SajuChart["elements"]; name: string; count: number },
  hasGap: boolean,
) {
  const year = yearFlow(NEW_YEAR_PREVIEW_YEAR);
  const months = monthFlows(NEW_YEAR_PREVIEW_YEAR);
  if (!year || !months) return null;

  const dayStem = chart.day.stem;
  const stemGod = tenGodOfStem(dayStem, year.pillar.stem);
  const branchGod = tenGodOfBranch(dayStem, year.pillar.branch);
  const firstHalf = halfYearTheme(dayStem, months.slice(0, 6));
  const secondHalf = halfYearTheme(dayStem, months.slice(6));
  if (!stemGod || !branchGod || !firstHalf || !secondHalf) return null;

  const stem = tenGodCopy[stemGod];
  const branch = tenGodCopy[branchGod];
  const season = birthSeasons[chart.month.branch];
  const scenes = elementScenes[most.key][hasGap ? "hasGap" : "allPresent"];
  const newYear: NewYearPreview = {
    headline: stem.headlines[most.key],
    overview: `니는 ${season}에 태어난 ${dayName}, 표에서 눈에 띄는 건 ${most.name} ${most.count}글자다. 정미(丁未)년엔 ${elementTurns[most.key]}${hasGap ? " 뜻밖에" : ""} ${branch.branch}`,
    fields: [
      { label: "일·공부", text: `${scenes.work} ${stem.work}` },
      { label: "돈", text: `${scenes.money} ${stem.money}` },
      { label: "사람·인연", text: `${scenes.people} ${stem.people}` },
      { label: "마음", text: `${scenes.mind} ${stem.mind}` },
    ],
    firstHalf: `봄부터 한여름까진 ${tenGodCopy[firstHalf].spring}`,
    secondHalf: `늦여름 지나 겨울로 갈수록 ${tenGodCopy[secondHalf].autumn}`,
    reportTeaser: newYearReportTeaser,
  };
  return { newYear, dailyAction: stem.action };
}

export function buildPreviewText(
  chart: SajuChart,
  characterKey: PreviewCharacterKey,
  showNewYear = false,
): PreviewText | null {
  const stem = chart.day.stem;
  const info = stemInfo(stem);
  const image = dayMasterImages[stem];
  const element = previewElements.find((item) => item.key === info?.element);
  if (!info || !image || !element) return null;

  const counts = previewElements.map(({ key, label, hanja }) => ({
    key,
    name: `${label}(${hanja})`,
    count: chart.elements?.[key],
  }));
  const total = chart.elementTotal;
  if (
    total !== (chart.hour ? 8 : 6) ||
    counts.some(({ count }) => !Number.isInteger(count) || count < 0) ||
    counts.reduce((sum, { count }) => sum + count, 0) !== total
  ) {
    return null;
  }

  const max = Math.max(...counts.map(({ count }) => count));
  const most = counts.filter(({ count }) => count === max);
  const absent = counts.filter(({ count }) => count === 0);
  const scope =
    total === 6
      ? "출생 시각을 몰라 날짜로 계산한 여섯 글자에서"
      : "여덟 글자에서";
  const names = most.map(({ name }) => name).join(", ");
  const last = most.at(-1)?.key;
  const subject = last === "wood" || last === "metal" ? "이" : "가";
  const quantity = `${most.length > 1 ? "각각 " : ""}${countWords[max]} 글자로`;
  const distribution = `${scope} ${names}${subject} ${quantity} 가장 많`;
  const nextCount = Math.max(
    0,
    ...counts.filter(({ count }) => count < max).map(({ count }) => count),
  );
  const examples = elementExamples.filter(({ key }) => {
    const count = chart.elements[key];
    return (
      count === max || (most.length === 1 && count > 0 && count === nextCount)
    );
  });
  const meanings = examples
    .map(
      ({ key, subject }) =>
        `${subject} ${previewElements.find((item) => item.key === key)?.meaning}`,
    )
    .join(", ");
  const actions = examples.map(({ action }) => action).join("하고, ");
  const example = `예를 들어 새로 배워 보고 싶은 일이 생기면, ${actions}해`;
  const zeroScope = `표에 보이는 ${countWords[total]} 글자에서 ${absent.map(({ name }) => name).join(", ")}에 해당하는 글자가`;
  const name = `${info.hangul}${element.label}(${stem}${element.hanja})`;

  switch (characterKey) {
    case "mago": {
      // 최다 오행이 여럿이면 오행 표에서 먼저 나오는 쪽의 장면을 쓴다.
      const yearly = showNewYear
        ? newYearReading(chart, name, most[0], absent.length > 0)
        : null;
      return {
        dayMaster: `니가 태어난 날의 첫 글자, 일간은 ${name}이다. 사주에서는 ${image}에 빗댄다.`,
        distribution: `${distribution}다.`,
        example: yearly
          ? `${meanings}에 빗댄대이.`
          : `${meanings}에 빗댄다. ${example} 보래이.`,
        zeroExplanation: absent.length
          ? yearly
            ? `${zeroScope} 안 보인다는 뜻이다. 글자의 자리랑 계절도 같이 본대이.`
            : `${zeroScope} 안 보인다는 뜻이다. 풀이할 때는 글자의 자리랑 태어난 계절도 같이 본대이.`
          : null,
        dailyAction:
          yearly?.dailyAction ??
          "새로 시작하고 싶은 일이 있으면 오늘 해 볼 첫 단계 하나만 적어 보래이.",
        ...(yearly && { newYear: yearly.newYear }),
      };
    }
    case "seonnyeo":
      return {
        dayMaster: `태어난 날의 첫 글자인 일간은 ${name}이라고 불러요. 사주에서는 ${image}에 비유해요.`,
        distribution: `${distribution}아요.`,
        example: `${meanings}에 비유해요. ${example} 보세요.`,
        zeroExplanation: absent.length
          ? `${zeroScope} 보이지 않는다는 뜻이에요. 풀이할 때는 글자의 자리와 태어난 계절도 함께 살펴요.`
          : null,
        dailyAction:
          "마음을 전하고 싶은 사람이 있다면, 건네고 싶은 말을 한 문장으로 적어 보세요.",
      };
    case "dosa": {
      const reading = traditionalReading(chart, name, info.element, most);
      if (!reading) return null;
      return {
        dayMaster: `태어난 날의 첫 글자인 일간은 ${name}입니다. 사주에서는 ${image}에 비유합니다.`,
        distribution: `${distribution}습니다.`,
        example: `${meanings}에 비유합니다. ${example} 보세요.`,
        zeroExplanation: absent.length
          ? `${zeroScope} 보이지 않는다는 뜻입니다. 풀이할 때는 글자의 자리와 태어난 계절도 함께 살핍니다.`
          : null,
        ...reading,
      };
    }
  }
}
