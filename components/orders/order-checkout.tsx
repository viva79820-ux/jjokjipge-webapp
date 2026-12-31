"use client";

import {
  startTransition,
  useActionState,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import Link from "next/link";
import { unstable_isUnrecognizedActionError } from "next/navigation";
import { PhoneInput } from "@/components/booking/phone-input";
import { AddressSearch } from "@/components/orders/address-search";
import { OrderComplete } from "@/components/orders/order-complete";
import { ShopPolicyNotice } from "@/components/products/policy-notice";
import { Button } from "@/components/ui/button";
import { createOrder } from "@/lib/orders/actions";
import {
  createShopKcpOrder,
  getShopKcpCheckoutMethod,
  startShopKcpCheckout,
} from "@/lib/orders/kcp-checkout";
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
  consultQuestionMaxLength,
  orderInputMessage,
  parseOrderConsult,
  parseOrderForm,
  staleOrderMessage,
  unrecognizedOrderState,
  withdrawalAcknowledgmentField,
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
  "min-h-11 w-full min-w-0 rounded-input border border-border bg-surface px-3 text-body focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand desk:h-13 desk:min-h-13 desk:px-3.5 desk:text-base";
const checkboxClass =
  "mt-1 size-5 shrink-0 accent-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";
const pageTitleClass =
  "text-display font-extrabold desk:text-[32px] desk:leading-10";
const sectionTitleClass =
  "text-title font-bold desk:text-[24px] desk:leading-8";
const deskCard =
  "desk:rounded-card desk:border desk:border-border desk:bg-surface desk:p-6";

function checkoutDevice(): "web" | "mobile" {
  try {
    return window.matchMedia("(hover: hover) and (pointer: fine)").matches
      ? "web"
      : "mobile";
  } catch {
    return "mobile";
  }
}

function submitKcpPayment(payUrl: string, fields: Record<string, string>) {
  const form = document.createElement("form");
  form.method = "POST";
  form.action = payUrl;
  form.hidden = true;
  for (const [name, value] of Object.entries(fields)) {
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = name;
    input.value = value;
    form.append(input);
  }
  // 등록된 PayUrl을 바꾸지 않고 같은 탭으로 보낸다.
  // 제출 직후 폼을 지우면 브라우저가 POST를 취소한다.
  document.body.append(form);
  form.submit();
}

function orderActionError(error: unknown): OrderState | null {
  const stale = unrecognizedOrderState(error);
  if (stale) return stale;
  if (unstable_isUnrecognizedActionError(error))
    return { message: staleOrderMessage };
  return null;
}

async function submitCardOrder(formData: FormData): Promise<OrderState> {
  try {
    const created = await createShopKcpOrder(formData);
    if (!created.ok) return { message: created.error };
    const checkout = await startShopKcpCheckout({
      orderId: created.orderId,
      device: checkoutDevice(),
    });
    if (!checkout.ok) return { message: checkout.message };
    submitKcpPayment(checkout.payUrl, checkout.fields);
    return {};
  } catch (error) {
    const known = orderActionError(error);
    if (known) return known;
    throw error;
  }
}

async function submitOrder(
  previous: OrderState,
  formData: FormData,
): Promise<OrderState> {
  if (formData.get("shippingMode") === "no-shipping") {
    const order = parseOrderForm(formData, false);
    if (order.stale) return { message: staleOrderMessage };
    const consult = await parseOrderConsult(formData);
    if (!order.values || !consult.values)
      return {
        errors: { ...order.errors, ...consult.errors },
        message: orderInputMessage,
      };
  }
  if (formData.get("paymentChoice") === "card")
    return submitCardOrder(formData);
  try {
    return await createOrder(previous, formData);
  } catch (error) {
    const known = orderActionError(error);
    if (known) return known;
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

function OrderCrumb() {
  return (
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
      <span className="font-semibold text-foreground">주문서</span>
    </nav>
  );
}

function OrderStatus({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) {
  return (
    <>
      <OrderCrumb />
      <div className="space-y-3">
        {title ? <h1 className={pageTitleClass}>{title}</h1> : null}
        {children}
      </div>
    </>
  );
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
    <div className="space-y-2 desk:flex desk:min-w-0 desk:flex-col desk:gap-1.5 desk:space-y-0!">
      <label htmlFor={id} className="text-label font-bold">
        {label}
      </label>
      {children}
      <FieldError id={id} error={error} />
    </div>
  );
}

function FieldError({ id, error }: { id: string; error?: string }) {
  if (!error) return null;
  return (
    <p id={`${id}-error`} role="alert" className="text-caption text-error">
      {error}
    </p>
  );
}

function fieldErrorAttributes(id: string, error?: string, hintId?: string) {
  return {
    "aria-invalid": error ? true : undefined,
    "aria-describedby":
      [hintId, error && `${id}-error`].filter(Boolean).join(" ") || undefined,
  };
}

const dateParts = [
  { name: "birthYear", label: "년", maxLength: 4 },
  { name: "birthMonth", label: "월", maxLength: 2 },
  { name: "birthDay", label: "일", maxLength: 2 },
] as const;
const timeParts = [
  { name: "birthHour", label: "시", maxLength: 2 },
  { name: "birthMinute", label: "분", maxLength: 2 },
] as const;

function ConsultDatePart({
  name,
  label,
  maxLength,
  error,
  disabled,
  errorBelowRow,
}: (typeof dateParts | typeof timeParts)[number] & {
  error?: string;
  disabled?: boolean;
  errorBelowRow?: boolean;
}) {
  const [value, setValue] = useState("");
  const id = `order-${name}`;
  return (
    <div className="min-w-0 flex-[1_1_5em]">
      <Field
        id={id}
        label={label}
        error={disabled || errorBelowRow ? undefined : error}
      >
        <input
          id={id}
          name={name}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          maxLength={maxLength}
          disabled={disabled}
          required={!disabled}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          className={`${inputClass} disabled:bg-surface-muted`}
          {...fieldErrorAttributes(id, disabled ? undefined : error)}
        />
      </Field>
    </div>
  );
}

function OrderConsultFields({
  errorFor,
}: {
  errorFor: (field: OrderField) => string | undefined;
}) {
  const [calendar, setCalendar] = useState("solar");
  const [timeUnknown, setTimeUnknown] = useState(false);
  const [gender, setGender] = useState("");
  const [question, setQuestion] = useState("");
  const [consent, setConsent] = useState(false);

  return (
    <section
      aria-labelledby="order-consult-title"
      className={`space-y-3 desk:space-y-4 ${deskCard}`}
    >
      <h2 id="order-consult-title" className={sectionTitleClass}>
        상담 정보
      </h2>
      <p className="text-caption text-muted">
        만 14세 미만은 온라인으로 주문할 수 없어요.
      </p>
      <div className="space-y-4 rounded-card border border-border bg-surface p-3 @3xl/app:p-4 desk:rounded-none desk:border-0 desk:bg-transparent desk:p-0!">
        <fieldset className="min-w-0 space-y-2">
          <legend className="text-label font-bold">생년월일</legend>
          <div className="flex flex-wrap gap-2 text-body">
            {dateParts.map((part) => (
              <ConsultDatePart
                key={part.name}
                {...part}
                error={errorFor(part.name)}
                errorBelowRow={part.name === "birthDay"}
              />
            ))}
          </div>
          <FieldError id="order-birthDay" error={errorFor("birthDay")} />
        </fieldset>
        <Field
          id="order-calendar"
          label="양력·음력 구분"
          error={errorFor("calendar")}
        >
          <select
            id="order-calendar"
            name="calendar"
            value={calendar}
            onChange={(event) => setCalendar(event.target.value)}
            className={`${inputClass} cursor-pointer`}
            required
            {...fieldErrorAttributes("order-calendar", errorFor("calendar"))}
          >
            <option value="solar">양력</option>
            <option value="lunar">음력</option>
            <option value="lunar_leap">음력 윤달</option>
          </select>
        </Field>
        <fieldset className="min-w-0 space-y-2">
          <legend className="text-label font-bold">태어난 시각</legend>
          <div className="flex flex-wrap gap-2 text-body">
            {timeParts.map((part) => (
              <ConsultDatePart
                key={part.name}
                {...part}
                disabled={timeUnknown}
                error={errorFor(part.name)}
              />
            ))}
          </div>
          <div>
            <label className="flex min-h-11 cursor-pointer items-start gap-3 text-body">
              <input
                id="order-birth-time-unknown"
                name="birthTimeUnknown"
                type="checkbox"
                checked={timeUnknown}
                onChange={(event) => setTimeUnknown(event.target.checked)}
                className={checkboxClass}
                {...fieldErrorAttributes(
                  "order-birth-time-unknown",
                  errorFor("birthTimeUnknown"),
                )}
              />
              <span>모름</span>
            </label>
            <FieldError
              id="order-birth-time-unknown"
              error={errorFor("birthTimeUnknown")}
            />
          </div>
        </fieldset>
        <Field id="order-gender" label="성별" error={errorFor("gender")}>
          <select
            id="order-gender"
            name="gender"
            value={gender}
            onChange={(event) => setGender(event.target.value)}
            className={`${inputClass} cursor-pointer`}
            required
            {...fieldErrorAttributes("order-gender", errorFor("gender"))}
          >
            <option value="">성별 선택</option>
            <option value="female">여성</option>
            <option value="male">남성</option>
          </select>
        </Field>
        <Field
          id="order-question"
          label="궁금한 점"
          error={errorFor("question")}
        >
          <p id="order-question-hint" className="text-caption text-muted">
            다른 사람의 개인정보나 민감한 정보는 적지 마세요
          </p>
          <textarea
            id="order-question"
            name="question"
            rows={4}
            autoComplete="off"
            required
            value={question}
            onChange={(event) =>
              setQuestion(
                Array.from(event.target.value)
                  .slice(0, consultQuestionMaxLength)
                  .join(""),
              )
            }
            className={`${inputClass} block py-2 desk:h-auto! desk:py-3!`}
            {...fieldErrorAttributes(
              "order-question",
              errorFor("question"),
              "order-question-hint order-question-count",
            )}
          />
          <p
            id="order-question-count"
            className="text-right text-caption text-muted"
          >
            {Array.from(question).length} / {consultQuestionMaxLength}자
          </p>
        </Field>
        <div className="space-y-2">
          <label className="flex min-h-11 cursor-pointer items-start gap-3 text-body">
            <input
              id="order-consult-consent"
              name="consultConsent"
              type="checkbox"
              required
              checked={consent}
              onChange={(event) => setConsent(event.target.checked)}
              className={checkboxClass}
              {...fieldErrorAttributes(
                "order-consult-consent",
                errorFor("consultConsent"),
              )}
            />
            <span>(필수) 상담 정보 수집·이용 동의</span>
          </label>
          <FieldError
            id="order-consult-consent"
            error={errorFor("consultConsent")}
          />
          <details className="rounded-input bg-brand-soft px-3 text-body">
            <summary className="min-h-11 cursor-pointer py-2.5 font-bold text-brand-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
              상담 정보 수집·이용 안내
            </summary>
            <ul className="list-disc space-y-1 pb-3 pl-5">
              <li>
                수집 항목은 생년월일, 양력·음력 구분(윤달 포함), 태어난 시각
                또는 모름, 성별, 궁금한 점입니다.
              </li>
              <li>타로 상담 결과 작성과 문자 안내에 이용합니다.</li>
              <li>주문일로부터 1년 뒤 파기합니다.</li>
              <li>동의하지 않으면 주문할 수 없습니다.</li>
            </ul>
          </details>
        </div>
      </div>
    </section>
  );
}

function ConsultResultNote({ payingByCard }: { payingByCard: boolean }) {
  return (
    <p className="mt-1 text-caption text-muted">
      {payingByCard ? "결제한" : "입금이 확인된"} 날부터 2영업일 안에 주문하신
      휴대폰 번호로 결과를 보내 드려요.
    </p>
  );
}

function BankPaymentNote({ requiresShipping }: { requiresShipping: boolean }) {
  return (
    <div className="rounded-card border border-brand bg-brand-soft p-3 @3xl/app:p-4 desk:border-2! desk:px-4! desk:py-3.5!">
      <p className="text-label font-bold text-brand-deep">무통장입금</p>
      <p className="mt-1 text-caption text-muted">
        주문 접수 후 안내되는 계좌로 24시간 안에 입금해 주세요.
      </p>
      {!requiresShipping && <ConsultResultNote payingByCard={false} />}
    </div>
  );
}

function PaymentChoice({
  payingByCard,
  onChange,
}: {
  payingByCard: boolean;
  onChange: (card: boolean) => void;
}) {
  return (
    <fieldset className="grid grid-cols-2 gap-2">
      <legend className="sr-only">결제 수단</legend>
      {[
        ["bank", "무통장입금"],
        ["card", "카드 결제"],
      ].map(([value, label]) => (
        <label
          key={value}
          className="flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-full border border-border bg-surface px-2 text-label has-checked:border-brand has-checked:bg-brand-soft has-checked:font-bold has-checked:text-brand-deep"
        >
          <input
            type="radio"
            name="paymentChoice"
            value={value}
            checked={(value === "card") === payingByCard}
            onChange={() => onChange(value === "card")}
            className="accent-brand"
          />
          {label}
        </label>
      ))}
    </fieldset>
  );
}

function OrderSummary({
  viewed,
  payingByCard,
}: {
  viewed: Extract<ReturnType<typeof presentCart>, { state: "ready" }>;
  payingByCard: boolean;
}) {
  return (
    <section
      aria-labelledby="order-summary-title"
      data-pc-order-summary=""
      className="space-y-3 desk:sticky desk:top-[96px] desk:row-start-1 desk:min-w-0 desk:self-start desk:rounded-card desk:border desk:border-border desk:bg-surface desk:p-6 desk:[grid-column:9_/_span_4]"
    >
      <h2 id="order-summary-title" className={sectionTitleClass}>
        주문 상품
      </h2>
      <div className="rounded-card border border-border bg-surface p-3 @3xl/app:p-4 desk:rounded-none desk:border-0 desk:bg-transparent desk:p-0!">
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
            <dt>{payingByCard ? "총 결제 금액" : "총 입금액"}</dt>
            <dd className="text-price font-extrabold text-pink desk:text-[24px] desk:leading-8">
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
  const formRef = useRef<HTMLFormElement>(null);
  const [privacyConsent, setPrivacyConsent] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [cardMethod, setCardMethod] = useState<"kcp_test" | "kcp_live" | null>(
    null,
  );
  const [payingByCard, setPayingByCard] = useState(false);

  useEffect(() => {
    let active = true;
    void getShopKcpCheckoutMethod()
      .then((method) => {
        if (active && method) setCardMethod(method);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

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

  useEffect(() => {
    if (!state.errors || state.message === staleOrderMessage) return;
    const firstInvalid = formRef.current?.querySelector<HTMLElement>(
      '[aria-invalid="true"]:not(:disabled)',
    );
    firstInvalid?.focus({ preventScroll: true });
    firstInvalid?.scrollIntoView({ block: "center", behavior: "instant" });
  }, [state]);

  if (state.success) return <OrderComplete order={state.success} />;

  if (stored.state === "pending")
    return (
      <OrderStatus title="주문서">
        <p role="status">주문할 상품을 확인하고 있어요.</p>
      </OrderStatus>
    );
  if (stored.state === "storage-error")
    return (
      <OrderStatus>
        <p role="alert">장바구니를 불러오지 못했어요.</p>
        <Button
          href="/shop/cart"
          variant="secondary"
          onClick={forgetCheckoutDraft}
        >
          장바구니로
        </Button>
      </OrderStatus>
    );
  if (stored.state === "empty")
    return (
      <OrderStatus title="주문서">
        <p role="status">장바구니가 비어 있어요.</p>
        <Button href="/shop">상품 보러 가기</Button>
      </OrderStatus>
    );
  if (!catalog && !lookupFailed)
    return (
      <OrderStatus title="주문서">
        <p role="status">주문할 상품을 확인하고 있어요.</p>
      </OrderStatus>
    );
  if (lookupFailed || !catalog)
    return (
      <OrderStatus title="주문서">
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
      </OrderStatus>
    );

  const viewed = presentCart(lines, catalog);
  if (
    viewed.state !== "ready" ||
    viewed.shippingMode === "mixed" ||
    viewed.rows.some((row) => row.kind !== "available")
  )
    return (
      <OrderStatus title="주문서">
        <p role="alert">
          {viewed.state === "ready" && viewed.shippingMode === "mixed"
            ? mixedShippingMessage
            : "품절되었거나 판매가 중지된 상품이 있어요. 장바구니를 다시 확인해 주세요."}
        </p>
        <Button href="/shop/cart" onClick={forgetCheckoutDraft}>
          장바구니로
        </Button>
      </OrderStatus>
    );

  const requiresShipping = viewed.shippingMode === "shipping";
  const hideFieldErrors = state.message === staleOrderMessage;
  function shownError(field: OrderField) {
    if (hideFieldErrors) return undefined;
    return state.errors?.[field];
  }
  const items = JSON.stringify(
    lines.map((line) => ({ id: line.id, quantity: line.quantity })),
  );
  return (
    <div className="space-y-7 wrap-anywhere desk:space-y-5!">
      <header>
        <OrderCrumb />
        <div className="space-y-2">
          <h1 className={pageTitleClass}>주문서</h1>
          <p className="text-body text-muted">
            {requiresShipping
              ? payingByCard
                ? "배송지와 연락처를 확인한 뒤 카드로 결제해 주세요."
                : "배송지와 연락처를 확인한 뒤 무통장입금으로 주문해 주세요."
              : payingByCard
                ? "연락처와 상담 정보를 확인한 뒤 카드로 결제해 주세요."
                : "연락처와 상담 정보를 확인한 뒤 무통장입금으로 주문해 주세요."}
          </p>
        </div>
      </header>

      <div className="space-y-7 desk:grid desk:grid-cols-12 desk:items-start desk:gap-6 desk:space-y-0!">
        <OrderSummary viewed={viewed} payingByCard={payingByCard} />

        <form
          ref={formRef}
          method="post"
          className="space-y-7 desk:col-span-8 desk:col-start-1 desk:row-start-1 desk:min-w-0 desk:space-y-5!"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (pending) return;
            const data = new FormData(event.currentTarget);
            // 오류 응답 뒤에도 이미 입력한 값과 동의가 폼 초기화로 사라지지 않게 한다.
            startTransition(() => action(data));
          }}
        >
          <input ref={assignRequestKey} type="hidden" name="requestKey" />
          <input type="hidden" name="items" value={items} />
          <input
            type="hidden"
            name="shippingMode"
            value={viewed.shippingMode}
          />

          <section
            aria-labelledby="order-contact-title"
            className={`space-y-3 desk:grid desk:grid-cols-3 desk:items-start desk:gap-4 desk:space-y-0! ${deskCard}`}
          >
            <h2
              id="order-contact-title"
              className={`${sectionTitleClass} desk:col-span-3`}
            >
              주문자 정보
            </h2>
            <Field
              id="order-name"
              label="주문자 이름"
              error={shownError("name")}
            >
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
              className={`space-y-3 desk:space-y-4 ${deskCard}`}
            >
              <h2 id="shipping-address-title" className={sectionTitleClass}>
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
              <AddressSearch
                onSelect={({ postalCode, addressLine1 }) => {
                  commitDraft({ postalCode, addressLine1 });
                  window.setTimeout(() => {
                    document.getElementById("order-address-line2")?.focus();
                  }, 0);
                }}
              />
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

          {!requiresShipping && <OrderConsultFields errorFor={shownError} />}

          <div className={`space-y-7 desk:space-y-4 ${deskCard}`}>
            <section
              aria-labelledby="order-payment-title"
              className="space-y-3 desk:space-y-4"
            >
              <h2 id="order-payment-title" className={sectionTitleClass}>
                결제 방법
              </h2>
              {cardMethod ? (
                <PaymentChoice
                  payingByCard={payingByCard}
                  onChange={setPayingByCard}
                />
              ) : null}
              {cardMethod && payingByCard ? (
                <div className="rounded-card border border-brand bg-brand-soft p-3 @3xl/app:p-4 desk:border-2! desk:px-4! desk:py-3.5!">
                  <p className="text-label font-bold text-brand-deep">
                    {cardMethod === "kcp_test"
                      ? "테스트 결제 · 실제 청구 없음"
                      : "카드 결제"}
                  </p>
                  <p className="mt-1 text-caption text-muted">
                    결제창에서 카드를 결제하면 주문이 확정돼요.
                  </p>
                  {!requiresShipping && <ConsultResultNote payingByCard />}
                </div>
              ) : (
                <BankPaymentNote requiresShipping={requiresShipping} />
              )}
            </section>

            <div className="space-y-2">
              <label className="flex min-h-11 cursor-pointer items-start gap-3 text-body desk:rounded-input desk:bg-background desk:px-4 desk:py-3.5">
                <input
                  id="order-privacy"
                  type="checkbox"
                  name="privacyConsent"
                  required
                  checked={privacyConsent}
                  onChange={(event) => setPrivacyConsent(event.target.checked)}
                  className={checkboxClass}
                  {...fieldErrorAttributes(
                    "order-privacy",
                    shownError("privacyConsent"),
                  )}
                />
                <span>
                  {requiresShipping
                    ? "주문 처리와 배송을 위한 개인정보 수집·이용에 동의합니다."
                    : "주문 처리를 위한 개인정보 수집·이용에 동의합니다."}
                </span>
              </label>
              <FieldError
                id="order-privacy"
                error={shownError("privacyConsent")}
              />
            </div>

            {!requiresShipping && (
              <div className="space-y-2">
                <ShopPolicyNotice requiresShipping={false} />
                <label className="flex min-h-11 cursor-pointer items-start gap-3 text-body desk:rounded-input desk:bg-background desk:px-4 desk:py-3.5">
                  <input
                    id="order-withdrawal"
                    type="checkbox"
                    name={withdrawalAcknowledgmentField}
                    value="true"
                    required
                    checked={acknowledged}
                    onChange={(event) => setAcknowledged(event.target.checked)}
                    className={checkboxClass}
                    {...fieldErrorAttributes(
                      "order-withdrawal",
                      shownError("withdrawalAcknowledgment"),
                    )}
                  />
                  <span>
                    (필수) 결과 안내를 시작하면 청약철회가 제한된다는 내용을
                    확인했습니다
                  </span>
                </label>
                <FieldError
                  id="order-withdrawal"
                  error={shownError("withdrawalAcknowledgment")}
                />
              </div>
            )}
          </div>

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
            <Button
              type="submit"
              disabled={pending}
              className="desk:h-13 desk:text-base"
            >
              {payingByCard
                ? pending
                  ? "결제창 여는 중..."
                  : "카드로 결제하기"
                : pending
                  ? "주문 접수 중..."
                  : "무통장입금으로 주문하기"}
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
    </div>
  );
}
