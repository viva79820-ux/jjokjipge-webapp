import { stemInfo } from "@/lib/saju";
import type { SajuChart } from "@/lib/saju";
import { previewElements } from "./preview-elements";

export type PreviewCharacterKey = "mago" | "seonnyeo" | "dosa";

export type PreviewText = {
  dayMaster: string;
  distribution: string;
  example: string;
  zeroExplanation: string | null;
  dailyAction: string;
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
    meaning: "수는 관찰과 탐색",
    action: "먼저 해본 사람의 경험을 참고",
  },
  {
    key: "wood",
    meaning: "목은 배움과 확장",
    action: "떠오른 방법 두세 가지를 메모",
  },
  {
    key: "fire",
    meaning: "화는 실행",
    action: "방법 하나를 짧게 시험",
  },
  {
    key: "earth",
    meaning: "토는 정리",
    action: "다음에 이어서 할 일을 달력에 기록",
  },
  {
    key: "metal",
    meaning: "금은 기준 세우기",
    action: "연습에 걸린 시간을 기준으로 다음 연습 방법을 결정",
  },
] as const;

export function buildPreviewText(
  chart: SajuChart,
  characterKey: PreviewCharacterKey,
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
  const meanings = examples.map(({ meaning }) => meaning).join(", ");
  const actions = examples.map(({ action }) => action).join("하고, ");
  const example = `예를 들어 새로 배워 보고 싶은 일이 생기면, ${actions}해`;
  const zeroScope = `표에 보이는 ${countWords[total]} 글자에서 ${absent.map(({ name }) => name).join(", ")}에 해당하는 글자가`;
  const name = `${info.hangul}${element.label}(${stem}${element.hanja})`;

  switch (characterKey) {
    case "mago":
      return {
        dayMaster: `니가 태어난 날의 첫 글자, 일간은 ${name}이다. 사주에서는 ${image}에 빗댄다.`,
        distribution: `${distribution}다.`,
        example: `${meanings}에 빗댄다. ${example} 보래이.`,
        zeroExplanation: absent.length
          ? `${zeroScope} 안 보인다는 뜻이다. 풀이할 때는 글자의 자리랑 태어난 계절도 같이 본대이.`
          : null,
        dailyAction:
          "새로 시작하고 싶은 일이 있으면 오늘 해 볼 첫 단계 하나만 적어 보래이.",
      };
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
    case "dosa":
      return {
        dayMaster: `태어난 날의 첫 글자인 일간은 ${name}입니다. 사주에서는 ${image}에 비유합니다.`,
        distribution: `${distribution}습니다.`,
        example: `${meanings}에 비유합니다. ${example} 보세요.`,
        zeroExplanation: absent.length
          ? `${zeroScope} 보이지 않는다는 뜻입니다. 풀이할 때는 글자의 자리와 태어난 계절도 함께 살핍니다.`
          : null,
        dailyAction:
          "할 일이 한꺼번에 몰렸다면, 지금 시작할 일 하나와 나중에 할 일 하나를 나눠 적어 보세요.",
      };
  }
}
