import { previewElements } from "@/lib/ai-saju/preview-elements";
import type { ElementCounts } from "@/lib/saju";

export const elementColors = {
  wood: {
    tile: "border-saju-wood/30 bg-saju-wood/15 text-saju-wood",
    fill: "bg-saju-wood",
  },
  fire: {
    tile: "border-saju-fire/30 bg-saju-fire/15 text-saju-fire",
    fill: "bg-saju-fire",
  },
  earth: {
    tile: "border-saju-earth/40 bg-saju-earth/15 text-saju-earth-ink",
    fill: "bg-saju-earth",
  },
  metal: {
    tile: "border-saju-metal bg-saju-metal/20 text-saju-metal-ink",
    fill: "bg-saju-metal",
  },
  water: {
    tile: "border-saju-water/30 bg-saju-water/15 text-saju-water",
    fill: "bg-saju-water",
  },
};

export function ElementBars({
  elements,
  total,
  highlightMost = false,
  heading: Heading = "h4",
}: {
  elements: ElementCounts;
  total: 6 | 8;
  highlightMost?: boolean;
  heading?: "h3" | "h4";
}) {
  const most = Math.max(...Object.values(elements));
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <Heading className="text-subtitle font-bold">내 오행 분포</Heading>
        <span className="text-caption text-muted">명식 {total}글자 기준</span>
      </div>
      <ul className="flex flex-col gap-2 text-label font-bold">
        {previewElements.map(({ key, label, hanja }) => {
          const count = elements[key];
          const colors = elementColors[key];
          const highlighted = highlightMost && count === most;
          return (
            <li
              key={key}
              className={`grid grid-cols-[48px_minmax(0,1fr)_auto] items-center gap-2 rounded-input ${highlightMost ? "px-2 py-1" : ""} ${highlighted ? "bg-brand-soft text-brand-deep" : ""}`}
            >
              <span className="flex items-center gap-1">
                <span
                  className={`grid size-6 place-items-center rounded-input border ${colors.tile}`}
                >
                  {hanja}
                </span>
                {label}
              </span>
              <span
                aria-hidden="true"
                className={`grid gap-0.5 ${total === 8 ? "grid-cols-8" : "grid-cols-6"}`}
              >
                {Array.from({ length: total }, (_, index) => (
                  <span
                    key={index}
                    className={`h-2.5 rounded-sm ${index < count ? colors.fill : "bg-surface-muted"}`}
                  />
                ))}
              </span>
              <span
                className={`text-right ${highlightMost ? "w-[6.5rem]" : "w-11"}`}
              >
                {count}글자{highlighted ? " · 가장 많음" : ""}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-caption text-muted">
        막대의 한 칸은 명식의 글자 한 개예요.
      </p>
    </div>
  );
}
