import { stemInfo } from "@/lib/saju";
import type { SajuChart } from "@/lib/saju";
import { previewElements } from "./preview-elements";

export type PreviewCharacterKey = "mago" | "seonnyeo" | "dosa";

export type PreviewText = {
  dayMaster: string;
  distribution: string;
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
  const zeros = absent.map(({ name }) => name).join(", ");
  const missing = `이 글자들에서는 ${zeros}에 해당하는 글자가 `;
  const name = `${info.hangul}${element.label}(${stem}${element.hanja})`;

  switch (characterKey) {
    case "mago":
      return {
        dayMaster: `니가 태어난 날의 첫 글자, 일간은 ${name}이다. 사주에서는 ${image}에 빗댄다.`,
        distribution: `${distribution}다.${zeros ? ` ${missing}안 보인대이.` : ""}`,
        dailyAction:
          "새로 시작하고 싶은 일이 있으면 오늘 해 볼 첫 단계 하나만 적어 보래이.",
      };
    case "seonnyeo":
      return {
        dayMaster: `태어난 날의 첫 글자인 일간은 ${name}이라고 불러요. 사주에서는 ${image}에 비유해요.`,
        distribution: `${distribution}아요.${zeros ? ` ${missing}보이지 않아요.` : ""}`,
        dailyAction:
          "마음을 전하고 싶은 사람이 있다면, 건네고 싶은 말을 한 문장으로 적어 보세요.",
      };
    case "dosa":
      return {
        dayMaster: `태어난 날의 첫 글자인 일간은 ${name}입니다. 사주에서는 ${image}에 비유합니다.`,
        distribution: `${distribution}습니다.${zeros ? ` ${missing}보이지 않습니다.` : ""}`,
        dailyAction:
          "요즘 할 일이 한꺼번에 몰렸다면, 오늘 먼저 마칠 일 하나를 골라 보세요.",
      };
  }
}
