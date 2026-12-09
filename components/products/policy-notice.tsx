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
          ? "flex gap-2.5 rounded-card border border-border bg-surface p-3.5 text-caption text-muted"
          : "rounded-card border border-border bg-surface px-4 py-3 text-label font-semibold text-foreground"
      }
    >
      {icon ? (
        <Truck
          className="mt-0.5 shrink-0 text-brand"
          size={18}
          aria-hidden="true"
        />
      ) : null}
      <div className="min-w-0 space-y-2">
        {requiresShipping && (
          <>
            {shopShippingLines.map((line) => (
              <p key={line}>{line}</p>
            ))}
            <p>{shopPolicyNotice}</p>
          </>
        )}
        <Link
          href="/refund-policy"
          className="inline-flex min-h-11 cursor-pointer items-center font-bold text-brand underline underline-offset-2"
        >
          민원·환불 처리방침
        </Link>
      </div>
    </section>
  );
}
