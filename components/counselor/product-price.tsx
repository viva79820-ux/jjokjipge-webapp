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
    <span
      className={`flex shrink-0 flex-col ${alignClass}`}
      aria-label={`${offer.percent}% 할인 ${won(offer.salePrice)}, 정상가 ${won(offer.listPrice)}`}
    >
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
