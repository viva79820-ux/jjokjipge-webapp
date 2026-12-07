import { won, type PhoneConsultOffer } from "@/lib/phone-consult-offer";

export function PercentPrice({
  offer,
  align = "end",
}: {
  offer: Extract<PhoneConsultOffer, { kind: "percent" }>;
  align?: "start" | "end";
}) {
  const alignClass =
    align === "start" ? "items-start text-left" : "items-end text-right";
  return (
    <span className={`flex shrink-0 flex-col ${alignClass}`}>
      {/* span의 기본 역할은 generic이라 aria-label을 이름으로 쓸 수 없다.
          https://www.w3.org/TR/html-aria/#docconformance */}
      <span className="sr-only">
        {`할인율 ${offer.percent}%, 할인가 ${won(offer.salePrice)}, 정가 ${won(offer.listPrice)}`}
      </span>
      <span aria-hidden="true" className="text-caption text-muted line-through">
        {won(offer.listPrice)}
      </span>
      <span aria-hidden="true" className="text-price font-extrabold text-pink">
        {won(offer.salePrice)}
      </span>
      <span aria-hidden="true" className="text-fine font-bold text-brand-deep">
        {offer.percent}%
      </span>
    </span>
  );
}

export function OpeningPriceLabel({ label }: { label: string }) {
  return (
    <span className="mt-0.5 block text-caption text-muted wrap-anywhere">
      {label}
    </span>
  );
}
