import "server-only";

import { tenGodCopy } from "@/lib/ai-saju/newyear-preview-copy";
import { previewElements } from "@/lib/ai-saju/preview-elements";
import {
  branchInfo,
  calculateDaeun,
  calculateSaju,
  chartTenGods,
  currentDaeun,
  monthFlows,
  stemInfo,
  tenGodOfBranch,
  tenGodOfStem,
  yearFlow,
  type Pillar,
  type SajuChart,
  type SajuInput,
  type TenGod,
} from "@/lib/saju";
import { countElements } from "@/lib/saju/characters";
import { monthLabel } from "./month-label";

const tenGods = Object.keys(tenGodCopy) as TenGod[];
const seoulYear = new Intl.DateTimeFormat("en", {
  timeZone: "Asia/Seoul",
  year: "numeric",
});

export function resolveReportChart(stored: unknown, birth: SajuInput): unknown {
  if (stored != null) return stored;
  const result = calculateSaju(birth);
  return result.ok ? result.chart : null;
}

function pillarLabel(pillar: Pillar) {
  const stem = stemInfo(pillar.stem);
  const branch = branchInfo(pillar.branch);
  return stem && branch ? `${stem.hangul}${branch.hangul}` : "";
}

function flowTenGods(dayStem: string, pillar: Pillar) {
  return [
    tenGodOfStem(dayStem, pillar.stem),
    tenGodOfBranch(dayStem, pillar.branch),
  ].filter((god): god is TenGod => god !== null);
}

// 호출 전에 열람 함수가 저장 명식의 간지를 검증한다.
export function buildReportVisualData({
  chart,
  birth,
  gender,
  productSlug,
  targetYear,
  currentYear = Number(seoulYear.format(new Date())),
}: {
  chart: SajuChart;
  birth: SajuInput;
  gender: "female" | "male";
  productSlug: string;
  targetYear: number;
  currentYear?: number;
}) {
  const godsByPillar = chartTenGods(chart);
  if (!godsByPillar) return null;
  const pillars = [chart.year, chart.month, chart.day];
  if (chart.hour) pillars.push(chart.hour);
  const total: 6 | 8 = chart.hour ? 8 : 6;
  const savedCounts = previewElements.map(({ key }) => chart.elements?.[key]);
  const elements =
    savedCounts.every((count) => Number.isInteger(count) && count >= 0) &&
    savedCounts.reduce((sum, count) => sum + count, 0) === total
      ? chart.elements
      : countElements(pillars);

  const presentGods = Object.values(godsByPillar).flatMap((pillar) =>
    pillar ? [pillar.stem, pillar.branch] : [],
  );
  const counts = tenGods.map((god) => ({
    god,
    count: presentGods.filter((entry) => entry === god).length,
  }));
  const rankedGods = counts
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count)
    .map(({ god }) => ({ label: god, meaning: tenGodCopy[god].meaning }));
  const rankedElements = [...previewElements]
    .filter(({ key }) => elements[key] > 0)
    .sort((a, b) => elements[b.key] - elements[a.key]);
  const keywords = [
    rankedElements[0],
    ...rankedGods.slice(0, 2),
    ...rankedElements.slice(1),
  ]
    .slice(0, 3)
    .map(({ label, meaning }) => ({ label, meaning }));

  const years = [targetYear, targetYear + 1].flatMap((year) => {
    const flow = yearFlow(year);
    if (!flow) return [];
    return [
      {
        label: `${year}년`,
        pillar: pillarLabel(flow.pillar),
        gods: flowTenGods(chart.day.stem, flow.pillar),
      },
    ];
  });
  const months =
    productSlug === "newyear"
      ? (monthFlows(targetYear) ?? []).map(({ startSeoul, pillar, index }) => ({
          label: monthLabel(startSeoul, targetYear) ?? `${index}번째 달`,
          gods: flowTenGods(chart.day.stem, pillar),
        }))
      : [];
  const daeun =
    productSlug === "traditional-saju" ? calculateDaeun(birth, gender) : null;
  const active = daeun && currentDaeun(daeun, currentYear);
  const decades = daeun?.ok
    ? daeun.list.map(({ startAge, startYear, pillar }) => ({
        startAge,
        startYear,
        pillar: pillarLabel(pillar),
        current: active?.startYear === startYear,
      }))
    : [];
  const wealthCount = counts
    .filter(({ god }) => god === "정재" || god === "편재")
    .reduce((sum, { count }) => sum + count, 0);

  return {
    elements,
    total,
    counts,
    keywords,
    years,
    months,
    decades,
    wealthCount,
  };
}

export type ReportVisualData = NonNullable<
  ReturnType<typeof buildReportVisualData>
>;
