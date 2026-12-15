import Link from "next/link";
import { Truck } from "lucide-react";
import { shopPolicyNotice, shopShippingLines } from "@/lib/shop-policy-config";

export function ShopPolicyNotice({
  icon = false,
  requiresShipping = true,
}: {
  icon?: boolean;
  requiresShipping?: boolean;
}) {
  return (
    <section
      aria-label={requiresShipping ? "배송·교환·환불" : "환불 안내"}
      className={
        icon
          ? "flex gap-2.5 rounded-card border border-border bg-surface p-3.5 text-caption text-muted desk:grid desk:grid-cols-2 desk:gap-x-8 desk:gap-y-2 desk:px-6 desk:py-5 desk:text-sm desk:leading-[21px]"
          : "rounded-card border border-border bg-surface px-4 py-3 text-label font-semibold text-foreground"
      }
    >
      {icon ? (
        <Truck
          className="mt-0.5 shrink-0 text-brand desk:hidden"
          size={18}
          aria-hidden="true"
        />
      ) : null}
      <div className={`min-w-0 space-y-2 ${icon ? "desk:contents" : ""}`}>
        {requiresShipping ? (
          <>
            {shopShippingLines.map((line) => (
              <p key={line}>{line}</p>
            ))}
            {icon ? (
              <div className="space-y-2">
                <p>{shopPolicyNotice}</p>
                <Link
                  href="/refund-policy"
                  className="inline-flex min-h-11 cursor-pointer items-center font-bold text-brand underline underline-offset-2"
                >
                  민원·환불 처리방침
                </Link>
              </div>
            ) : (
              <p>{shopPolicyNotice}</p>
            )}
          </>
        ) : (
          <>
            <p>
              배송 없는 상품이에요. 입금이 확인되면 영업일 2일 안에 상담사가
              주문하신 휴대폰 번호로 문자를 보내 결과를 안내해요. 결과 안내 전에
              취소하면 전액 환불돼요. 결과 안내를 시작하면 상담 제공이 시작돼
              청약철회가 제한돼요.
            </p>
            <p>
              영업일 2일 안에 결과를 안내하지 못하면 원하실 때 전액 환불돼요.
            </p>
          </>
        )}
        {icon && requiresShipping ? null : (
          <Link
            href="/refund-policy"
            className="inline-flex min-h-11 cursor-pointer items-center font-bold text-brand underline underline-offset-2"
          >
            민원·환불 처리방침
          </Link>
        )}
      </div>
    </section>
  );
}
