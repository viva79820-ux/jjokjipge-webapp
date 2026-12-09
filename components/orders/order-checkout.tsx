"use client";

import {
  useActionState,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { unstable_isUnrecognizedActionError } from "next/navigation";
import { PhoneInput } from "@/components/booking/phone-input";
import { OrderComplete } from "@/components/orders/order-complete";
import { ShopPolicyNotice } from "@/components/products/policy-notice";
import { Button } from "@/components/ui/button";
import { createOrder } from "@/lib/orders/actions";
import {
  clearOrderDraft,
  orderDraftServerSnapshot,
  orderDraftSnapshot,
  publishOrderDraft,
  subscribeOrderDraft,
  browserOrderDraftStorage,
  type OrderDraft,
} from "@/lib/orders/checkout-draft";
import {
  staleOrderMessage,
  unrecognizedOrderState,
  withdrawalAcknowledgmentField,
  withdrawalAcknowledgmentMessage,
} from "@/lib/orders/rules";
import { loadCartProducts } from "@/lib/products/cart-actions";
import {
  browserCartStorage,
  cartLookupState,
  cartServerSnapshot,
  cartSnapshot,
  presentCart,
  subscribeCart,
  writeCart,
  type CartCatalog,
} from "@/lib/products/cart";
import { formatWon, mixedShippingMessage } from "@/lib/products/rules";
import type { OrderField, OrderState } from "@/lib/orders/types";

const initialState: OrderState = {};
const inputClass =
  "min-h-11 w-full min-w-0 rounded-input border border-border bg-surface px-3 text-body focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

async function submitOrder(
  previous: OrderState,
  formData: FormData,
): Promise<OrderState> {
  try {
    return await createOrder(previous, formData);
  } catch (error) {
    const stale = unrecognizedOrderState(error);
    if (stale) return stale;
    if (unstable_isUnrecognizedActionError(error))
      return { message: staleOrderMessage };
    throw error;
  }
}

function forgetCheckoutDraft() {
  clearOrderDraft(browserOrderDraftStorage());
}

function assignRequestKey(node: HTMLInputElement | null) {
  if (!node || node.value) return;
  try {
    node.value = crypto.randomUUID();
  } catch {
    node.value = "";
  }
}

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="text-label font-bold">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-caption text-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function errorFor(state: OrderState, field: OrderField) {
  return state.errors?.[field];
}

function OrderSummary({
  viewed,
}: {
  viewed: Extract<ReturnType<typeof presentCart>, { state: "ready" }>;
}) {
  return (
    <section aria-labelledby="order-summary-title" className="space-y-3">
      <h2 id="order-summary-title" className="text-title font-bold">
        주문 상품
      </h2>
      <div className="rounded-card border border-border bg-surface p-3 @3xl/app:p-4">
        <ul className="divide-y divide-border">
          {viewed.rows.map((row) =>
            row.kind === "available" ? (
              <li key={row.id} className="flex gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1">
                  <p className="text-subtitle font-bold wrap-anywhere">
                    {row.name}
                  </p>
                  <p className="mt-1 text-caption text-muted">
                    {formatWon(row.price)} × {row.quantity}개
                  </p>
                </div>
                <p className="shrink-0 text-label font-bold">
                  {formatWon(row.lineTotal)}
                </p>
              </li>
            ) : null,
          )}
        </ul>
        <dl className="mt-4 space-y-2 border-t border-border pt-4 text-body">
          <div className="flex justify-between gap-3">
            <dt>상품 금액</dt>
            <dd>{formatWon(viewed.total)}</dd>
          </div>
          {viewed.shippingMode === "shipping" && (
            <div className="flex justify-between gap-3">
              <dt>배송비</dt>
              <dd>{formatWon(viewed.shippingFee)}</dd>
            </div>
          )}
          <div className="flex justify-between gap-3 font-bold">
            <dt>총 입금액</dt>
            <dd className="text-price font-extrabold text-pink">
              {formatWon(viewed.payable)}
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );
}

export function OrderCheckout() {
  const stored = useSyncExternalStore(
    subscribeCart,
    cartSnapshot,
    cartServerSnapshot,
  );
  const lines = useMemo(
    () => (stored.state === "ready" ? stored.lines : []),
    [stored],
  );
  const ids = lines.map((line) => line.id).join("\n");
  const [catalog, setCatalog] = useState<CartCatalog | null>(null);
  const [lookupFailed, setLookupFailed] = useState(false);
  const [retryToken, setRetryToken] = useState(0);
  const draft = useSyncExternalStore(
    subscribeOrderDraft,
    orderDraftSnapshot,
    orderDraftServerSnapshot,
  );
  const [state, action, pending] = useActionState(submitOrder, initialState);
  const acknowledgment = useRef<HTMLInputElement>(null);
  const [acknowledgmentMissing, setAcknowledgmentMissing] = useState(false);

  function commitDraft(patch: Partial<OrderDraft>) {
    publishOrderDraft({ ...draft, ...patch });
  }

  useEffect(() => {
    if (!ids) return;
    let cancelled = false;
    const currentLines = lines;
    void (async () => {
      try {
        const result = await loadCartProducts(
          currentLines.map((line) => line.id),
        );
        if (cancelled) return;
        const next = cartLookupState(currentLines, result);
        if (next.state !== "ready") {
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
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ids, lines, retryToken]);

  useEffect(() => {
    if (!state.success) return;
    const storage = browserCartStorage();
    if (storage) writeCart(storage, []);
    forgetCheckoutDraft();
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [state.success]);

  if (state.success) return <OrderComplete order={state.success} />;

  if (stored.state === "pending")
    return (
      <div className="space-y-3">
        <h1 className="text-display font-extrabold">주문서</h1>
        <p role="status">주문할 상품을 확인하고 있어요.</p>
      </div>
    );
  if (stored.state === "storage-error")
    return (
      <div className="space-y-3">
        <p role="alert">장바구니를 불러오지 못했어요.</p>
        <Button
          href="/shop/cart"
          variant="secondary"
          onClick={forgetCheckoutDraft}
        >
          장바구니로
        </Button>
      </div>
    );
  if (stored.state === "empty")
    return (
      <div className="space-y-3">
        <h1 className="text-display font-extrabold">주문서</h1>
        <p role="status">장바구니가 비어 있어요.</p>
        <Button href="/shop">상품 보러 가기</Button>
      </div>
    );
  if (!catalog && !lookupFailed)
    return (
      <div className="space-y-3">
        <h1 className="text-display font-extrabold">주문서</h1>
        <p role="status">주문할 상품을 확인하고 있어요.</p>
      </div>
    );
  if (lookupFailed || !catalog)
    return (
      <div className="space-y-3">
        <h1 className="text-display font-extrabold">주문서</h1>
        <p role="alert">상품 정보를 다시 확인하지 못했어요.</p>
        <Button
          type="button"
          onClick={() => {
            setLookupFailed(false);
            setRetryToken((value) => value + 1);
          }}
        >
          다시 확인
        </Button>
        <Button
          href="/shop/cart"
          variant="secondary"
          onClick={forgetCheckoutDraft}
        >
          장바구니로
        </Button>
      </div>
    );

  const viewed = presentCart(lines, catalog);
  if (
    viewed.state !== "ready" ||
    viewed.shippingMode === "mixed" ||
    viewed.rows.some((row) => row.kind !== "available")
  )
    return (
      <div className="space-y-3">
        <h1 className="text-display font-extrabold">주문서</h1>
        <p role="alert">
          {viewed.state === "ready" && viewed.shippingMode === "mixed"
            ? mixedShippingMessage
            : "품절되었거나 판매가 중지된 상품이 있어요. 장바구니를 다시 확인해 주세요."}
        </p>
        <Button href="/shop/cart" onClick={forgetCheckoutDraft}>
          장바구니로
        </Button>
      </div>
    );

  const requiresShipping = viewed.shippingMode === "shipping";
  const hideFieldErrors = state.message === staleOrderMessage;
  function shownError(field: OrderField) {
    if (hideFieldErrors) return undefined;
    return errorFor(state, field);
  }
  const items = JSON.stringify(
    lines.map((line) => ({ id: line.id, quantity: line.quantity })),
  );
  return (
    <div className="space-y-7 wrap-anywhere">
      <header className="space-y-2">
        <h1 className="text-display font-extrabold">주문서</h1>
        <p className="text-body text-muted">
          {requiresShipping
            ? "배송지와 연락처를 확인한 뒤 무통장입금으로 주문해 주세요."
            : "연락처를 확인한 뒤 무통장입금으로 주문해 주세요."}
        </p>
      </header>

      <OrderSummary viewed={viewed} />

      <form
        action={action}
        className="space-y-7"
        noValidate
        onSubmit={(event) => {
          if (requiresShipping || acknowledgment.current?.checked) return;
          event.preventDefault();
          setAcknowledgmentMissing(true);
          acknowledgment.current?.focus();
        }}
      >
        <input ref={assignRequestKey} type="hidden" name="requestKey" />
        <input type="hidden" name="items" value={items} />
        <input type="hidden" name="shippingMode" value={viewed.shippingMode} />

        <section aria-labelledby="order-contact-title" className="space-y-3">
          <h2 id="order-contact-title" className="text-title font-bold">
            주문자 정보
          </h2>
          <Field id="order-name" label="주문자 이름" error={shownError("name")}>
            <input
              id="order-name"
              name="name"
              type="text"
              autoComplete="name"
              maxLength={30}
              required
              aria-invalid={shownError("name") ? true : undefined}
              aria-describedby={
                shownError("name") ? "order-name-error" : undefined
              }
              value={draft.name}
              onChange={(event) => commitDraft({ name: event.target.value })}
              className={inputClass}
            />
          </Field>
          <Field
            id="order-phone"
            label="휴대폰 번호"
            error={shownError("phone")}
          >
            <PhoneInput
              id="order-phone"
              name="phone"
              autoComplete="tel"
              required
              value={draft.phone}
              onValueChange={(phone) => commitDraft({ phone })}
              aria-invalid={shownError("phone") ? true : undefined}
              aria-describedby={
                shownError("phone") ? "order-phone-error" : undefined
              }
              className={inputClass}
            />
          </Field>
          <Field id="order-email" label="이메일" error={shownError("email")}>
            <input
              id="order-email"
              name="email"
              type="email"
              autoComplete="email"
              maxLength={254}
              required
              aria-invalid={shownError("email") ? true : undefined}
              aria-describedby={
                shownError("email") ? "order-email-error" : undefined
              }
              value={draft.email}
              onChange={(event) => commitDraft({ email: event.target.value })}
              className={inputClass}
            />
          </Field>
        </section>

        {requiresShipping && (
          <section
            aria-labelledby="shipping-address-title"
            className="space-y-3"
          >
            <h2 id="shipping-address-title" className="text-title font-bold">
              배송지
            </h2>
            <Field
              id="order-postal-code"
              label="우편번호"
              error={shownError("postalCode")}
            >
              <input
                id="order-postal-code"
                name="postalCode"
                type="text"
                inputMode="numeric"
                autoComplete="postal-code"
                maxLength={5}
                required
                aria-invalid={shownError("postalCode") ? true : undefined}
                aria-describedby={
                  shownError("postalCode")
                    ? "order-postal-code-error"
                    : undefined
                }
                value={draft.postalCode}
                onChange={(event) =>
                  commitDraft({ postalCode: event.target.value })
                }
                className={inputClass}
              />
            </Field>
            <Field
              id="order-address-line1"
              label="기본 주소"
              error={shownError("addressLine1")}
            >
              <input
                id="order-address-line1"
                name="addressLine1"
                type="text"
                autoComplete="address-line1"
                maxLength={200}
                required
                aria-invalid={shownError("addressLine1") ? true : undefined}
                aria-describedby={
                  shownError("addressLine1")
                    ? "order-address-line1-error"
                    : undefined
                }
                value={draft.addressLine1}
                onChange={(event) =>
                  commitDraft({ addressLine1: event.target.value })
                }
                className={inputClass}
              />
            </Field>
            <Field
              id="order-address-line2"
              label="상세 주소(선택)"
              error={shownError("addressLine2")}
            >
              <input
                id="order-address-line2"
                name="addressLine2"
                type="text"
                autoComplete="address-line2"
                maxLength={200}
                aria-invalid={shownError("addressLine2") ? true : undefined}
                aria-describedby={
                  shownError("addressLine2")
                    ? "order-address-line2-error"
                    : undefined
                }
                value={draft.addressLine2}
                onChange={(event) =>
                  commitDraft({ addressLine2: event.target.value })
                }
                className={inputClass}
              />
            </Field>
          </section>
        )}

        <section aria-labelledby="order-payment-title" className="space-y-3">
          <h2 id="order-payment-title" className="text-title font-bold">
            결제 방법
          </h2>
          <div className="rounded-card border border-brand bg-brand-soft p-3 @3xl/app:p-4">
            <p className="text-label font-bold text-brand-deep">무통장입금</p>
            <p className="mt-1 text-caption text-muted">
              주문 접수 후 안내되는 계좌로 입금해 주세요.
            </p>
          </div>
        </section>

        <div className="space-y-2">
          <label className="flex min-h-11 cursor-pointer items-start gap-3 text-body">
            <input
              type="checkbox"
              name="privacyConsent"
              className="mt-1 size-5 accent-brand"
              aria-describedby={
                shownError("privacyConsent") ? "order-privacy-error" : undefined
              }
            />
            <span>
              {requiresShipping
                ? "주문 처리와 배송을 위한 개인정보 수집·이용에 동의합니다."
                : "주문 처리를 위한 개인정보 수집·이용에 동의합니다."}
            </span>
          </label>
          {shownError("privacyConsent") ? (
            <p
              id="order-privacy-error"
              role="alert"
              className="text-caption text-error"
            >
              {shownError("privacyConsent")}
            </p>
          ) : null}
        </div>

        {!requiresShipping && (
          <div className="space-y-2">
            <ShopPolicyNotice requiresShipping={false} />
            <label className="flex min-h-11 cursor-pointer items-start gap-3 text-body">
              <input
                ref={acknowledgment}
                type="checkbox"
                name={withdrawalAcknowledgmentField}
                value="true"
                required
                className="mt-1 size-5 shrink-0 scroll-mb-28 accent-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                aria-invalid={acknowledgmentMissing || undefined}
                aria-describedby={
                  acknowledgmentMissing ? "order-withdrawal-error" : undefined
                }
                onChange={() => setAcknowledgmentMissing(false)}
              />
              <span>
                (필수) 결과 안내를 시작하면 청약철회가 제한된다는 내용을
                확인했습니다
              </span>
            </label>
            {acknowledgmentMissing && (
              <p
                id="order-withdrawal-error"
                role="alert"
                className="text-caption text-error"
              >
                {withdrawalAcknowledgmentMessage}
              </p>
            )}
          </div>
        )}

        {!hideFieldErrors && state.errors?.items ? (
          <p role="alert" className="text-caption text-error">
            {state.errors.items}
          </p>
        ) : null}
        {state.message ? (
          <p role="alert" className="text-body text-error">
            {state.message}
          </p>
        ) : null}

        <div className="flex flex-col gap-3">
          <Button type="submit" disabled={pending}>
            {pending ? "주문 접수 중..." : "무통장입금으로 주문하기"}
          </Button>
          <Button
            href="/shop/cart"
            variant="secondary"
            onClick={forgetCheckoutDraft}
          >
            장바구니로 돌아가기
          </Button>
        </div>
      </form>
    </div>
  );
}
