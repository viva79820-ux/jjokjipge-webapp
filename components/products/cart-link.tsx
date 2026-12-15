"use client";

import { ShoppingCart } from "lucide-react";
import { useSyncExternalStore } from "react";
import Link from "next/link";
import {
  cartServerSnapshot,
  cartSnapshot,
  cartUnits,
  subscribeCart,
} from "@/lib/products/cart";

export function ShopCartLink({ wide = false }: { wide?: boolean }) {
  const stored = useSyncExternalStore(
    subscribeCart,
    cartSnapshot,
    cartServerSnapshot,
  );
  const count = stored.state === "ready" ? cartUnits(stored.lines) : 0;
  return (
    <Link
      href="/shop/cart"
      aria-label={count > 0 ? `장바구니, ${count}개` : "장바구니"}
      className={`relative inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${wide ? "desk:col-start-2 desk:row-span-2 desk:row-start-1 desk:h-11 desk:min-w-0 desk:gap-2 desk:self-end desk:border desk:border-border desk:bg-surface desk:px-4.5 desk:text-[15px] desk:font-bold" : ""}`}
    >
      <ShoppingCart
        aria-hidden="true"
        size={24}
        className={wide ? "desk:size-5" : undefined}
      />
      {wide ? <span className="hidden desk:inline">장바구니</span> : null}
      {count > 0 ? (
        <span
          className={`absolute top-0 right-0 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-pink px-1 text-fine font-bold text-on-brand ${wide ? "desk:static desk:top-auto desk:right-auto desk:h-[22px] desk:min-w-[22px]" : ""}`}
        >
          {count}
        </span>
      ) : null}
    </Link>
  );
}
