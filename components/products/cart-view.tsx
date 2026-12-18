"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ProductPhoto } from "@/components/products/photo";
import { loadCartProducts } from "@/lib/products/cart-actions";
import {
  browserCartStorage,
  cartKeptMessage,
  cartLookupState,
  cartMessages,
  cartServerSnapshot,
  cartSnapshot,
  cartStorageKey,
  notifyCart,
  presentCart,
  storeChangedQuantity,
  storeRemovedProduct,
  subscribeCart,
  type CartCatalog,
  type CartLine,
  type CartRow,
} from "@/lib/products/cart";
import {
  formatWon,
  mixedShippingMessage,
  noShippingProductLabel,
  publicImageUrl,
} from "@/lib/products/rules";
import { shopCartDispatchNotice } from "@/lib/shop-policy-config";

function catalogCovers(source: CartCatalog, items: CartLine[]) {
  return items.every((line) => Object.hasOwn(source, line.id));
}

function CartHeader() {
  return (
    <div>
      <nav
        aria-label="현재 위치"
        className="mb-5 hidden text-label text-muted desk:flex! desk:items-center desk:gap-2"
      >
        <Link
          href="/shop"
          className="cursor-pointer text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          천사샵
        </Link>
        <span aria-hidden="true">›</span>
        <span className="font-semibold text-foreground">장바구니</span>
      </nav>
      <div className="space-y-3">
        <h1 className="text-display font-extrabold desk:text-[32px] desk:leading-10">
          장바구니
        </h1>
        <Button href="/shop" variant="secondary" className="desk:hidden">
          상품 목록
        </Button>
      </div>
    </div>
  );
}

function QuantityControls({
  line,
  disabled,
  quantityLocked,
  error,
  onSubmit,
  onRemove,
}: {
  line: CartLine;
  disabled: boolean;
  quantityLocked: boolean;
  error: string;
  onSubmit: (line: CartLine, value: string) => void;
  onRemove: (line: CartLine) => void;
}) {
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (quantityLocked) return;
        const quantity = new FormData(event.currentTarget).get("quantity");
        onSubmit(line, typeof quantity === "string" ? quantity : "");
      }}
    >
      <label
        htmlFor={`cart-qty-${line.id}`}
        className="text-label font-semibold"
      >
        수량
      </label>
      <input
        id={`cart-qty-${line.id}`}
        name="quantity"
        inputMode="numeric"
        autoComplete="off"
        defaultValue={String(line.quantity)}
        disabled={disabled || quantityLocked}
        aria-invalid={error ? true : undefined}
        className="min-h-11 w-20 min-w-0 rounded-input border border-border bg-surface px-3 text-body disabled:opacity-60"
      />
      <Button
        type="submit"
        variant="secondary"
        disabled={disabled || quantityLocked}
      >
        수량 변경
      </Button>
      <Button
        type="button"
        variant="secondary"
        disabled={disabled}
        onClick={() => onRemove(line)}
      >
        삭제
      </Button>
    </form>
  );
}

function ProductFields({
  row,
}: {
  row: Exclude<CartRow, { kind: "unavailable" }>;
}) {
  return (
    <div className="space-y-3 desk:flex desk:flex-1 desk:items-center desk:gap-5 desk:space-y-0!">
      <ProductPhoto
        src={publicImageUrl(row.image_path)}
        alt={row.image_alt || `${row.name} 사진`}
        missing={!row.image_path}
        className="desk:size-24 desk:shrink-0 desk:rounded-input"
      />
      <div className="min-w-0 space-y-3 desk:flex desk:min-w-min desk:flex-1 desk:flex-col desk:gap-1 desk:space-y-0!">
        <h2 className="text-subtitle font-bold wrap-anywhere text-foreground desk:text-lg desk:leading-[26px]">
          {row.name}
        </h2>
        <p className="text-price font-extrabold text-pink desk:shrink-0 desk:text-[20px] desk:leading-6 desk:whitespace-nowrap">
          {formatWon(row.price)}
        </p>
        {!row.requires_shipping && (
          <p className="text-caption text-muted">{noShippingProductLabel}</p>
        )}
      </div>
    </div>
  );
}

export function CartView() {
  const stored = useSyncExternalStore(
    subscribeCart,
    cartSnapshot,
    cartServerSnapshot,
  );
  const lines = stored.state === "ready" ? stored.lines : [];
  const ids = lines.map((line) => line.id).join("\n");
  const [catalog, setCatalog] = useState<CartCatalog | null>(null);
  const [lookupFailed, setLookupFailed] = useState(false);
  const [retryToken, setRetryToken] = useState(0);
  const [notice, setNotice] = useState("");
  const [noticeAlert, setNoticeAlert] = useState(false);
  const [fieldError, setFieldError] = useState<{
    id: string;
    text: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const viewed = catalog ? presentCart(lines, catalog) : null;
  const ready = viewed?.state === "ready" ? viewed : null;
  const covered = catalog !== null && catalogCovers(catalog, lines);
  const phase =
    stored.state === "pending"
      ? "loading"
      : stored.state === "storage-error"
        ? "storage"
        : stored.state === "empty"
          ? "empty"
          : lookupFailed || (covered && !ready)
            ? "lookup"
            : !covered
              ? "loading"
              : "ready";
  const show = (text: string, alert = false) => {
    setNoticeAlert(alert);
    setNotice(text);
  };
  useEffect(() => {
    if (stored.state !== "ready") return;
    const storage = browserCartStorage();
    if (!storage) return;
    try {
      const raw = storage.getItem(cartStorageKey);
      if (typeof raw !== "string") return;
      const canonical = JSON.stringify(
        stored.lines.map((line) => ({ id: line.id, quantity: line.quantity })),
      );
      if (raw === canonical) return;
      storage.setItem(cartStorageKey, canonical);
      notifyCart();
    } catch {
      return;
    }
  }, [stored]);
  useEffect(() => {
    if (!ids) return;
    let cancelled = false;
    const idList = ids.split("\n");
    void (async () => {
      try {
        const result = await loadCartProducts(idList);
        if (cancelled) return;
        const next = cartLookupState(
          idList.map((id) => ({ id, quantity: 1 })),
          result,
        );
        if (next.state === "lookup-error") {
          setCatalog(null);
          setLookupFailed(true);
          return;
        }
        setCatalog(next.catalog);
        setLookupFailed(false);
      } catch {
        if (cancelled) return;
        setCatalog(null);
        setLookupFailed(true);
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ids, retryToken]);
  function change(line: CartLine, value: string) {
    const result = storeChangedQuantity(browserCartStorage(), line.id, value);
    if (result.state === "storage-error") {
      show(cartMessages.storage, true);
      return;
    }
    if (result.state === "rejected") {
      setNotice("");
      setFieldError({ id: line.id, text: cartMessages.quantity });
      return;
    }
    setFieldError(null);
    show(cartMessages.updated);
  }
  function remove(line: CartLine) {
    const result = storeRemovedProduct(browserCartStorage(), line.id);
    if (result.state === "storage-error") {
      show(cartMessages.storage, true);
      return;
    }
    if (result.state === "rejected") return;
    setFieldError(null);
    show(cartMessages.removed);
  }
  function retry() {
    setBusy(true);
    setFieldError(null);
    setRetryToken((value) => value + 1);
  }
  const controls = (line: CartLine, quantityLocked = false) => (
    <div className="space-y-2">
      <QuantityControls
        key={`${line.id}-${line.quantity}`}
        line={line}
        disabled={busy}
        quantityLocked={quantityLocked}
        error={fieldError?.id === line.id ? fieldError.text : ""}
        onSubmit={change}
        onRemove={remove}
      />
      {fieldError?.id === line.id ? (
        <p role="alert" className="text-caption text-error">
          {fieldError.text}
        </p>
      ) : null}
    </div>
  );
  return (
    <section className="space-y-7 wrap-anywhere desk:mx-auto desk:box-content desk:max-w-[1200px] desk:space-y-5! desk:px-10 desk:pt-6 desk:pb-16">
      <CartHeader />
      {notice ? <p role={noticeAlert ? "alert" : "status"}>{notice}</p> : null}
      {phase === "loading" && <p role="status">{cartMessages.loading}</p>}
      {phase === "storage" && <p role="alert">{cartMessages.storage}</p>}
      {phase === "empty" && (
        <div role="status" className="space-y-3">
          <p>{cartMessages.empty}</p>
          <Button href="/shop">상품 보러 가기</Button>
        </div>
      )}
      {phase === "lookup" && (
        <div className="space-y-3">
          <p role="alert">{cartMessages.lookup}</p>
          <p>{cartKeptMessage(lines.length)}</p>
          <Button type="button" onClick={retry} disabled={busy}>
            다시 조회
          </Button>
          <div className="space-y-3">
            {lines.map((line) => (
              <article
                key={line.id}
                className="space-y-3 rounded-card border border-border bg-surface p-3 @3xl/app:p-4"
              >
                <h2 className="text-subtitle font-bold">{cartMessages.held}</h2>
                {controls(line)}
              </article>
            ))}
          </div>
        </div>
      )}
      {phase === "ready" && ready && (
        <div className="space-y-7 desk:grid desk:grid-cols-12 desk:items-start desk:gap-6 desk:space-y-0!">
          <div className="space-y-3 desk:col-span-8 desk:flex desk:min-w-0 desk:flex-col desk:gap-4 desk:space-y-0!">
            {ready.rows.map((row) => (
              <article
                key={row.id}
                className="space-y-3 rounded-card border border-border bg-surface p-3 @3xl/app:p-4 desk:flex desk:flex-wrap desk:items-center desk:gap-5 desk:space-y-0! desk:p-5!"
              >
                {row.kind === "unavailable" ? (
                  <h2 className="text-subtitle font-bold">
                    {cartMessages.unavailable}
                  </h2>
                ) : (
                  <ProductFields row={row} />
                )}
                {row.kind === "sold-out" && (
                  <>
                    <Badge>품절</Badge>
                    <p className="text-caption text-muted">
                      {cartMessages.soldOutNote}
                    </p>
                  </>
                )}
                {row.kind === "available" && (
                  <p className="text-caption text-muted">
                    금액 {formatWon(row.lineTotal)}
                  </p>
                )}
                {controls(
                  { id: row.id, quantity: row.quantity },
                  row.kind === "sold-out",
                )}
              </article>
            ))}
          </div>
          {ready.rows.some((row) => row.kind !== "available") && (
            <p className="text-body text-muted desk:col-span-8">
              {cartMessages.excluded}
            </p>
          )}
          {ready.shippingMode === "mixed" ? (
            <p role="alert" className="text-body text-error desk:col-span-8">
              {mixedShippingMessage}
            </p>
          ) : (
            <aside
              data-pc-cart-summary
              className="contents desk:sticky desk:top-24 desk:row-start-1 desk:[grid-column:9_/_span_4] desk:flex! desk:flex-col desk:gap-3 desk:rounded-card desk:border desk:border-border desk:bg-surface desk:p-6"
            >
              <div className="space-y-2">
                <dl className="space-y-2 text-body">
                  <div className="flex justify-between gap-3">
                    <dt>상품 금액</dt>
                    <dd>{formatWon(ready.total)}</dd>
                  </div>
                  {ready.shippingMode === "shipping" && (
                    <div className="flex justify-between gap-3">
                      <dt>배송비</dt>
                      <dd>{formatWon(ready.shippingFee)}</dd>
                    </div>
                  )}
                  <div className="flex justify-between gap-3 font-bold desk:items-baseline desk:border-t desk:border-border desk:pt-3">
                    <dt>총 결제 금액</dt>
                    <dd className="text-price font-extrabold text-pink desk:text-[24px] desk:leading-8">
                      {formatWon(ready.payable)}
                    </dd>
                  </div>
                </dl>
                {ready.shippingMode === "shipping" && (
                  <p className="text-caption text-muted">
                    {shopCartDispatchNotice}
                  </p>
                )}
              </div>
              {ready.rows.length > 0 &&
              ready.rows.every((row) => row.kind === "available") ? (
                <Button
                  href="/shop/order"
                  className="mt-7 desk:mt-2! desk:h-13 desk:w-full desk:text-base"
                >
                  주문서 작성
                </Button>
              ) : (
                <p className="mt-7 text-body text-muted desk:mt-0">
                  구매할 수 없는 상품을 정리한 뒤 주문해 주세요.
                </p>
              )}
            </aside>
          )}
        </div>
      )}
    </section>
  );
}
