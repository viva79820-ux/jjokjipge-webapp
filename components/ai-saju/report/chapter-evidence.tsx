import type { ReactNode } from "react";
import { previewElements } from "@/lib/ai-saju/preview-elements";
import type { ReportVisualData } from "@/lib/ai-saju/report/visual-data";
import type { TenGod } from "@/lib/saju";

function Evidence({
  title,
  children,
  className,
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`min-w-0 space-y-2 rounded-input border border-border bg-background p-3${className ? ` ${className}` : ""}`}
    >
      <h4 className="text-subtitle font-bold text-brand-deep">{title}</h4>
      {children}
    </div>
  );
}

function TenGodCounts({
  data,
  gods,
}: {
  data: ReportVisualData;
  gods: TenGod[];
}) {
  return (
    <Evidence title="명식의 십신 개수">
      <ul className="flex flex-wrap gap-2">
        {data.counts
          .filter(({ god }) => gods.includes(god))
          .map(({ god, count }) => (
            <li
              key={god}
              className="rounded-full bg-brand-soft px-3 py-1 text-fine text-brand-deep"
            >
              {god} {count}개
            </li>
          ))}
      </ul>
    </Evidence>
  );
}

function YearCards({ years }: { years: ReportVisualData["years"] }) {
  if (years.length === 0) return null;
  return (
    <Evidence title="해마다 들어오는 기운 · 세운">
      <ul className="grid grid-cols-2 gap-2">
        {years.map(({ label, pillar, gods }) => (
          <li
            key={label}
            className="min-w-0 rounded-input border border-border bg-surface p-2.5"
          >
            <p className="text-caption text-muted">{label}</p>
            <p className="text-title font-bold text-brand-deep">{pillar}</p>
            <p className="text-caption">{gods.join(" · ")}</p>
          </li>
        ))}
      </ul>
    </Evidence>
  );
}

function MonthTimeline({
  months,
  className,
}: {
  months: ReportVisualData["months"];
  className?: string;
}) {
  if (months.length === 0) return null;
  const title = "12개월 기운 흐름표";
  return (
    <Evidence title={title} className={className}>
      <p className="text-caption text-muted desk:hidden">옆으로 밀어 보세요.</p>
      <div
        role="region"
        aria-label={title}
        tabIndex={0}
        className="overflow-x-auto rounded-input focus-visible:outline-2 focus-visible:outline-brand desk:overflow-visible"
      >
        <ol className="flex w-max gap-2 pb-2 desk:grid desk:w-auto desk:grid-cols-6 desk:gap-2 desk:pb-0">
          {months.map(({ label, gods }) => (
            <li
              key={label}
              className="w-24 rounded-input border border-border bg-surface p-2.5 desk:w-auto desk:min-w-0"
            >
              <p className="text-caption text-muted">{label}</p>
              <p className="mt-1 text-label font-bold text-brand-deep">
                {gods[0]}
              </p>
              <p className="text-label font-bold text-brand-deep">{gods[1]}</p>
            </li>
          ))}
        </ol>
      </div>
      <p className="text-caption text-muted">
        달은 입춘부터 절기를 기준으로 봅니다.
      </p>
    </Evidence>
  );
}

function DecadeTimeline({ decades }: { decades: ReportVisualData["decades"] }) {
  if (decades.length === 0) return null;
  return (
    <Evidence title="10년 단위 기운 흐름표 · 대운">
      <ol className="grid grid-cols-2 gap-2">
        {decades.map(({ startAge, startYear, pillar, current }) => (
          <li
            key={startYear}
            aria-current={current ? "true" : undefined}
            className={`rounded-input border px-2.5 py-2 ${current ? "border-brand bg-brand-soft" : "border-border bg-surface"}`}
          >
            <p className="text-caption text-muted">
              {startYear}~{startYear + 9}년
            </p>
            <p className="text-label font-bold text-brand-deep">
              {pillar} · {startAge}세부터
            </p>
            {current ? (
              <p className="text-caption font-bold text-brand-deep">
                지금 대운
              </p>
            ) : null}
          </li>
        ))}
      </ol>
    </Evidence>
  );
}

export function ChapterEvidence({
  data,
  productSlug,
  index,
  hideMonthTimeline = false,
}: {
  data: ReportVisualData | null;
  productSlug: string;
  index: number;
  hideMonthTimeline?: boolean;
}) {
  if (!data) return null;
  const newyear = productSlug === "newyear";
  if (index === 0 && newyear) {
    const monthClass = hideMonthTimeline ? "desk:hidden" : undefined;
    return (
      <>
        <YearCards years={data.years} />
        <MonthTimeline months={data.months} className={monthClass} />
      </>
    );
  }
  if (index === 0) {
    const most = Math.max(...Object.values(data.elements));
    const labels = previewElements
      .filter(({ key }) => data.elements[key] === most)
      .map(({ label }) => label);
    return (
      <p className="w-fit rounded-full bg-brand-soft px-3 py-1 text-fine text-brand-deep">
        {labels.join("·")} {most}글자 · 가장 많음
      </p>
    );
  }
  if (index === (newyear ? 1 : 2)) {
    return (
      <Evidence title="명식의 재성">
        <p className="text-title font-bold text-brand-deep">
          {data.wealthCount}개
        </p>
        <p className="text-caption text-muted">
          재성이 0개여도 재물운이 나쁘다는 뜻은 아니에요.
        </p>
      </Evidence>
    );
  }
  if (index === (newyear ? 2 : 1)) {
    return <TenGodCounts data={data} gods={["식신", "상관", "정관", "편관"]} />;
  }
  if (index === 3) {
    return (
      <TenGodCounts
        data={data}
        gods={newyear ? ["비견", "겁재"] : ["정인", "편인"]}
      />
    );
  }
  if (index === 4 && newyear) {
    const least = Math.min(...Object.values(data.elements));
    return (
      <Evidence title="명식에서 적게 보이는 오행">
        <ul className="flex flex-wrap gap-2">
          {previewElements
            .filter(({ key }) => data.elements[key] === least)
            .map(({ key, label }) => (
              <li
                key={key}
                className="rounded-full bg-brand-soft px-3 py-1 text-fine text-brand-deep"
              >
                {label} {least}글자
              </li>
            ))}
        </ul>
        <p className="text-caption text-muted">
          글자 수와 함께 글자의 자리와 계절도 살펴요.
        </p>
      </Evidence>
    );
  }
  if (index === 4 && !newyear) {
    return (
      <>
        <YearCards years={data.years} />
        <DecadeTimeline decades={data.decades} />
      </>
    );
  }
  return null;
}
