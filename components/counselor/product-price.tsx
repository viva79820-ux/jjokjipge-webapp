import { won, type PhoneConsultOffer } from "@/lib/phone-consult-offer";

export function PercentPrice({
  offer,
  align = "end",
  deskInline = false,
}: {
  offer: PhoneConsultOffer;
  align?: "start" | "end";
  deskInline?: boolean;
}) {
  const alignClass =
    align === "start" ? "items-start text-left" : "items-end text-right";
  const inline = deskInline
    ? " desk:ml-auto desk:w-max desk:max-w-full desk:flex-row desk:flex-wrap desk:items-center desk:justify-end desk:gap-x-1.5"
    : "";
  return (
    <span className={`flex shrink-0 flex-col ${alignClass}${inline}`}>
      {/* span의 기본 역할은 generic이라 aria-label을 이름으로 쓸 수 없다.
          https://www.w3.org/TR/html-aria/#docconformance */}
      <span className="sr-only">
        {`할인율 ${offer.percent}%, 할인가 ${won(offer.salePrice)}, 정가 ${won(offer.listPrice)}`}
      </span>
      <span
        aria-hidden="true"
        className={`text-caption text-muted line-through${deskInline ? " desk:order-3 desk:basis-full" : ""}`}
      >
        {won(offer.listPrice)}
      </span>
      <span
        aria-hidden="true"
        className={`text-price font-extrabold text-pink${deskInline ? " desk:order-2 desk:text-[18px] desk:leading-6" : ""}`}
      >
        {won(offer.salePrice)}
      </span>
      <span
        aria-hidden="true"
        className={`text-fine font-bold text-brand-deep${deskInline ? " desk:order-1 desk:text-caption desk:font-extrabold desk:text-pink" : ""}`}
      >
        {offer.percent}%
      </span>
    </span>
  );
}
