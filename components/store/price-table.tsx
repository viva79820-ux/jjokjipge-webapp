import {
  storePriceConfig,
  type StorePriceBoard,
  type StorePriceItem,
} from "@/lib/store-price-config";
import { formatStorePriceAmounts, splitStorePriceColumns } from "./present";

const groups = [
  { id: "saju", title: "사주·작명" },
  { id: "tarot", title: "타로" },
] as const;

const customerPriceNotice =
  "확인 중인 참고 가격입니다. 방문 전 매장에 최종 요금을 문의해 주세요.";
const scopeNotice =
  "매장 방문 상담 참고 가격입니다. 선택한 매장의 확정 요금이 아닙니다.";

export function StorePriceTable({
  config = storePriceConfig,
  variant = "page",
}: {
  config?: StorePriceBoard;
  variant?: "page" | "desk-preview";
}) {
  const titleId =
    variant === "desk-preview"
      ? "store-prices-desk-title"
      : "store-prices-title";
  const populated = groups.flatMap((group) => {
    const items = config.items.filter((item) => item.group === group.id);
    return items.length ? [{ title: group.title, items }] : [];
  });
  const columns = splitStorePriceColumns(populated);
  const sectionClass =
    "scroll-mt-site-header rounded-card border border-border bg-surface p-4 desk:rounded-none desk:border-x-0 desk:border-b-0 desk:bg-transparent desk:p-0 desk:pt-4";
  const body = (
    <>
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={titleId} className="text-title font-bold">
          가격표
        </h2>
        <p className="shrink-0 text-fine text-muted">{config.basisLabel}</p>
      </div>
      <p className="mt-1 text-caption font-medium text-muted">매장 가격 기준</p>
      <p className="mt-2 text-caption text-muted">{scopeNotice}</p>
      <p className="mt-2 text-caption text-muted">{customerPriceNotice}</p>
      <p className="mt-1 text-caption text-muted">{config.source}</p>
      <div className="desk:hidden">
        {groups.map((group) => {
          const items = config.items.filter((item) => item.group === group.id);
          if (!items.length) return null;
          return (
            <div key={group.id} className="mt-4 desk:mt-0">
              <h3 className="text-label font-extrabold text-brand desk:text-brand-deep">
                {group.title}
              </h3>
              <div>
                {items.map((item) => (
                  <PriceRow key={item.key} item={item} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <div
        data-price-columns=""
        className="hidden desk:grid desk:grid-cols-2 desk:gap-6"
      >
        {columns.map((lines, column) => (
          <div key={column} data-price-column="">
            {lines.map((line, index) =>
              line.type === "heading" ? (
                <h3
                  key={`${column}-${index}`}
                  className={`text-label font-extrabold text-brand-deep ${index === 0 ? "" : "mt-4"}`}
                >
                  {line.title}
                </h3>
              ) : (
                <PriceRow key={line.item.key} item={line.item} />
              ),
            )}
          </div>
        ))}
      </div>
    </>
  );
  if (variant === "desk-preview") {
    return (
      <section
        data-store-price-anchor=""
        aria-labelledby={titleId}
        className={sectionClass}
      >
        {body}
      </section>
    );
  }
  return (
    <section
      id="store-prices"
      aria-labelledby={titleId}
      className={sectionClass}
    >
      {body}
    </section>
  );
}

function PriceRow({ item }: { item: StorePriceItem }) {
  return (
    <div
      data-price-key={item.key}
      className="flex items-start justify-between gap-3 border-b border-border py-3 text-body"
    >
      <span className="min-w-0 font-semibold wrap-anywhere">{item.name}</span>
      <span className="min-w-0 flex-1 text-right font-extrabold wrap-anywhere text-pink">
        {formatStorePriceAmounts(item.amounts)}
      </span>
    </div>
  );
}
