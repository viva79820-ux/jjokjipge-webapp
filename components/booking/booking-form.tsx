"use client";

import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { DragRow } from "@/components/ui/drag-row";
import { SectionTitle } from "@/components/ui/section-title";
import { createReservation } from "@/lib/reservations/actions";
import {
  configuredKcpReservationMethod,
  createKcpReservation,
  startBookingKcpCheckout,
} from "@/lib/reservations/kcp-checkout";
import {
  createPointReservation,
  getBookingPointOption,
} from "@/lib/reservations/point-reservation";
import { elapsedMsField, honeypotField } from "@/lib/reservations/abuse-guard";
import type { BookingState } from "@/lib/reservations/types";
import type { Counselor } from "@/lib/data/counselors";
import { bookingConfig } from "@/lib/booking-config";
import { dateLabel, timeLabel, type Slot } from "@/lib/booking-time";
import { PercentPrice } from "@/components/counselor/product-price";
import {
  phoneConsultPriceView,
  phoneConsultTimeNote,
  won,
} from "@/lib/phone-consult-offer";
import { BookingComplete } from "./booking-complete";
import { PhoneInput } from "./phone-input";
import {
  duplicateMessage,
  validateContact,
  type ContactField,
  type ContactValues,
} from "@/lib/reservations/rules";

type Props = {
  counselorSlug: string;
  products: Counselor["products"];
  calendars: Record<string, { date: string; slots: Slot[] }[]>;
  initialProductId: string;
  initialDate: string;
  initialContact?: Pick<ContactValues, "name" | "phone" | "email">;
  counselorName: string;
};
const inputClass =
  "mt-1 min-h-11 w-full rounded-input border bg-surface px-3 text-body";
const contactInputClass = `${inputClass} desk:h-13 desk:min-h-13`;
const deskCard =
  "desk:rounded-card desk:border desk:border-border desk:bg-surface desk:p-6";
const payWindowNote = "결제창에서 20분 안에 결제를 끝내 주세요.";

function collectPaymentForm(form: HTMLFormElement) {
  const body = new FormData(form);
  // 직접 보낸 폼도 숨은 칸의 값은 이번 제출에만 사용한다.
  const honeypot = form.elements.namedItem(honeypotField);
  if (honeypot instanceof HTMLInputElement) honeypot.value = "";
  return body;
}

function postKcpPay(payUrl: string, fields: Record<string, string>) {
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
  // 제출 직후 폼을 지우면 브라우저가 POST를 취소한다.
  document.body.append(form);
  form.submit();
}

export function BookingForm({
  counselorSlug,
  products,
  calendars,
  initialProductId,
  initialDate,
  initialContact,
  counselorName,
}: Props) {
  const router = useRouter();
  const [productId, setProductId] = useState(initialProductId);
  const [date, setDate] = useState(initialDate);
  const [reviewedPrices, setReviewedPrices] = useState<Record<string, number>>(
    {},
  );
  const pricedProducts = products.map((item) => {
    const reviewed = reviewedPrices[item.id];
    return reviewed === undefined ? item : { ...item, price: reviewed };
  });
  const product =
    pricedProducts.find((item) => item.id === productId) ?? pricedProducts[0];
  const summary = phoneConsultPriceView(counselorSlug, product);
  const calendar = calendars[product.id] ?? [];
  const slots = calendar.find((day) => day.date === date)?.slots ?? [];
  const [errors, setErrors] = useState<NonNullable<BookingState["errors"]>>({});
  const invalidFields = useRef(new Set<ContactField>());
  const pointRequestId = useRef<string | null>(null);
  const pointLock = useRef(false);
  const [startsAt, setStartsAt] = useState("");
  const [state, action, pending] = useActionState<BookingState, FormData>(
    async (previous, form) => {
      let result: BookingState;
      if (form.get("paymentChoice") === "points") {
        try {
          result = await createPointReservation(form);
        } catch {
          result = {
            message:
              "결제 결과를 확인하지 못했어요. 입력을 바꾸지 않고 다시 시도해 주세요.",
          };
        } finally {
          pointLock.current = false;
        }
      } else {
        result = await createReservation(previous, form);
      }
      const review = result.priceReview;
      if (review) {
        pointRequestId.current = null;
        setReviewedPrices((current) =>
          current[review.productId] === review.price
            ? current
            : { ...current, [review.productId]: review.price },
        );
      }
      setErrors(result.errors ?? {});
      for (const field of ["name", "phone", "email", "depositor"] as const) {
        if (result.errors?.[field]) invalidFields.current.add(field);
      }
      if (result.errors?.startsAt === duplicateMessage) {
        pointRequestId.current = null;
        setStartsAt("");
        router.refresh();
      }
      return result;
    },
    {},
  );
  const [contact, setContact] = useState<ContactValues>({
    name: initialContact?.name ?? "",
    phone: initialContact?.phone ?? "",
    email: initialContact?.email ?? "",
    depositor: "",
  });
  const [sameDepositor, setSameDepositor] = useState(true);
  const [cardReady, setCardReady] = useState(false);
  const [pointBalance, setPointBalance] = useState<number | null>(null);
  const [payChoice, setPayChoice] = useState<"bank" | "card" | "points">(
    "bank",
  );
  const [cardBusy, setCardBusy] = useState(false);
  const [cardMessage, setCardMessage] = useState("");
  const cardLock = useRef(false);
  const payWithCard = cardReady && payChoice === "card";
  const payWithPoints = payChoice === "points";
  const pointsLeft =
    pointBalance === null ? null : pointBalance - summary.payable;
  const pointCanPay =
    pointsLeft !== null && pointsLeft >= 0 && summary.payable > 0;
  const payableLabel = payWithPoints
    ? `${summary.payable.toLocaleString("ko-KR")}포인트`
    : summary.payableLabel;
  const [consent, setConsent] = useState({
    refundConsent: false,
    privacyConsent: false,
  });
  const formStartedAt = useRef<number | null>(null);
  const elapsedMsInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    formStartedAt.current = performance.now();
  }, []);
  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("product", product.id);
    url.searchParams.set("date", date);
    window.history.replaceState(null, "", url);
  }, [product.id, date]);
  useEffect(() => {
    let active = true;
    void configuredKcpReservationMethod()
      .then((method) => {
        if (active) setCardReady(method !== null);
      })
      .catch(() => {
        if (active) setCardReady(false);
      });
    void getBookingPointOption()
      .then((balance) => {
        if (active) setPointBalance(balance);
      })
      .catch(() => {
        if (active) setPointBalance(null);
      });
    return () => {
      active = false;
    };
  }, []);
  function selectProduct(nextProductId: string) {
    const nextCalendar = calendars[nextProductId] ?? [];
    const nextDate =
      nextCalendar.find(
        (day) => day.date === date && day.slots.some((slot) => slot.available),
      )?.date ??
      nextCalendar.find((day) => day.slots.some((slot) => slot.available))
        ?.date ??
      nextCalendar[0]?.date ??
      date;
    setProductId(nextProductId);
    selectDate(nextDate);
  }
  function selectDate(nextDate: string) {
    pointRequestId.current = null;
    setDate(nextDate);
    setStartsAt("");
    setErrors((previous) => ({ ...previous, startsAt: undefined }));
  }
  function toggleConsent(
    event: ChangeEvent<HTMLInputElement>,
    field: "refundConsent" | "privacyConsent",
  ) {
    // 액션이 끝나면 폼이 처음 값으로 돌아간다. 누른 동의를 기본 체크에 남겨 둔다.
    event.currentTarget.defaultChecked = event.currentTarget.checked;
    setConsent({
      ...consent,
      [field]: event.currentTarget.checked,
    });
    if (event.currentTarget.checked)
      setErrors((previous) => ({
        ...previous,
        [field]: undefined,
      }));
  }
  function checkField(field: ContactField, values = contact) {
    const error = validateContact({
      ...values,
      depositor: sameDepositor ? "" : values.depositor,
    })[field];
    if (error) invalidFields.current.add(field);
    setErrors((previous) => ({ ...previous, [field]: error }));
  }
  function changeContact(field: ContactField, value: string) {
    if (field !== "depositor" && value !== contact[field])
      pointRequestId.current = null;
    const next = {
      ...contact,
      [field]: value,
    };
    setContact(next);
    if (invalidFields.current.has(field)) checkField(field, next);
    if (field === "name" && invalidFields.current.has("depositor"))
      checkField("depositor", next);
  }
  function validateBeforeSubmit(event: FormEvent<HTMLFormElement>) {
    const nextErrors: NonNullable<BookingState["errors"]> = validateContact({
      ...contact,
      depositor: sameDepositor ? "" : contact.depositor,
    });
    // The hidden depositor uses the server's fallback to the reservation name.
    if (sameDepositor || payWithCard || payWithPoints)
      delete nextErrors.depositor;
    if (!startsAt) nextErrors.startsAt = "상담 시간을 선택해 주세요.";
    if (!consent.refundConsent)
      nextErrors.refundConsent = "환불 규정을 확인하고 동의해 주세요.";
    if (!consent.privacyConsent)
      nextErrors.privacyConsent = "개인정보 수집·이용에 동의해 주세요.";
    setErrors(nextErrors);
    for (const field of ["name", "phone", "email", "depositor"] as const) {
      if (nextErrors[field]) invalidFields.current.add(field);
    }
    const firstError = Object.keys(nextErrors)[0];
    if (firstError) {
      event.preventDefault();
      event.currentTarget
        .querySelector<HTMLElement>(
          firstError === "startsAt"
            ? "fieldset button:not(:disabled)"
            : `[name="${firstError}"]`,
        )
        ?.focus();
      return;
    }
    if (elapsedMsInput.current && formStartedAt.current !== null) {
      elapsedMsInput.current.value = String(
        Math.floor(performance.now() - formStartedAt.current),
      );
    }
    if (payWithPoints) {
      event.preventDefault();
      if (!pointCanPay || pointLock.current) return;
      const body = collectPaymentForm(event.currentTarget);
      // 같은 화면에서 응답을 못 받아 다시 눌러도 이 예약 ID로 결제를 확인한다.
      pointRequestId.current ??= crypto.randomUUID();
      body.set("reservationId", pointRequestId.current);
      pointLock.current = true;
      startTransition(() => action(body));
      return;
    }
    if (!payWithCard) return;
    event.preventDefault();
    if (cardLock.current) return;
    cardLock.current = true;
    setCardBusy(true);
    setCardMessage("");
    const body = collectPaymentForm(event.currentTarget);
    void createKcpReservation(body)
      .then(async (created) => {
        if (!created.ok) {
          cardLock.current = false;
          setCardBusy(false);
          setCardMessage(created.error);
          return;
        }
        const checkout = await startBookingKcpCheckout({
          reservationId: created.reservationId,
          device: window.matchMedia("(hover: hover) and (pointer: fine)")
            .matches
            ? "web"
            : "mobile",
        });
        if (!checkout.ok) {
          cardLock.current = false;
          setCardBusy(false);
          setCardMessage(checkout.message);
          return;
        }
        postKcpPay(checkout.payUrl, checkout.fields);
      })
      .catch(() => {
        cardLock.current = false;
        setCardBusy(false);
        setCardMessage("결제창을 열지 못했어요. 잠시 뒤 다시 시도해 주세요.");
      });
  }
  function errorFor(field: keyof NonNullable<BookingState["errors"]>) {
    return errors[field] ? (
      <p
        id={`${field}-error`}
        className="mt-1 text-caption font-semibold text-error"
        role="alert"
      >
        {errors[field]}
      </p>
    ) : null;
  }
  const busy = pending || cardBusy;
  if (state.success) return <BookingComplete reservation={state.success} />;
  const submitLabel = busy ? "예약 중..." : "예약하기";
  const submitDisabled = !startsAt || busy || (payWithPoints && !pointCanPay);
  const depositNotice = payWithPoints ? null : payWithCard ? (
    <p className="mt-3 text-caption text-muted">{payWindowNote}</p>
  ) : (
    // prettier-ignore
    <p className="mt-3 text-caption text-muted">
      예약 후 {bookingConfig.depositHours}시간 안에 입금해 주세요. 입금
      확인 후 확정돼요.
    </p>
  );
  const whenLabel = `${dateLabel(date)} · ${startsAt ? timeLabel(startsAt) : "시간을 선택해 주세요."}`;
  function dateButton(day: { date: string; slots: Slot[] }, className: string) {
    return (
      <button
        key={day.date}
        type="button"
        disabled={busy || !day.slots.some((slot) => slot.available)}
        aria-pressed={day.date === date}
        onClick={() => selectDate(day.date)}
        className={className}
      >
        {dateLabel(day.date)}
      </button>
    );
  }
  const summaryNotes = (
    <>
      {depositNotice}
      <p className="mt-3 text-body text-foreground">
        상담이 시작된 뒤에는 환불되지 않아요. 상담 시작 전 취소는 전액 환불해
        드려요.
      </p>
      <Link
        href="/refund-policy"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-11 cursor-pointer items-center font-bold text-brand underline underline-offset-2"
      >
        민원·환불 처리방침
      </Link>
    </>
  );
  return (
    <div className="desk:grid desk:grid-cols-12 desk:items-start desk:gap-6">
      <div className="space-y-7 @3xl/app:space-y-9 desk:col-span-8 desk:min-w-0 desk:space-y-5!">
        <section className={deskCard}>
          <SectionTitle title="상품 선택" />
          <div className="grid gap-2 @3xl/app:grid-cols-2 desk:grid-cols-3! desk:gap-3!">
            {pricedProducts.map((item) => {
              const priceView = phoneConsultPriceView(counselorSlug, item);
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={busy}
                  onClick={() => selectProduct(item.id)}
                  aria-pressed={item.id === product.id}
                  className={`block min-h-11 min-w-0 rounded-card border bg-surface p-3 text-left @3xl/app:p-4 ${item.id === product.id ? "border-brand desk:border-2!" : "border-border"}`}
                >
                  <span className="block wrap-anywhere font-bold">
                    {item.name}
                  </span>
                  {priceView.offer ? (
                    <span className="mt-2 block">
                      <PercentPrice offer={priceView.offer} align="start" />
                    </span>
                  ) : (
                    <span className="mt-2 block">{priceView.payableLabel}</span>
                  )}
                </button>
              );
            })}
          </div>
          <p className="mt-3 text-caption text-muted">{phoneConsultTimeNote}</p>
        </section>
        <section className={deskCard}>
          <SectionTitle title="날짜 선택" />
          <DragRow
            className="desk:hidden"
            containerClassName="gap-2 pb-2"
            selectedIndex={calendar.findIndex((day) => day.date === date)}
          >
            {calendar.map((day) =>
              dateButton(
                day,
                `inline-flex min-h-11 shrink-0 items-center rounded-full px-3 text-sm disabled:opacity-40 ${day.date === date ? "bg-brand text-on-brand" : "bg-surface-muted text-muted"}`,
              ),
            )}
          </DragRow>
          <div className="hidden desk:grid desk:grid-cols-6 desk:gap-2 desk:min-[1280px]:grid-cols-8!">
            {calendar.map((day) =>
              dateButton(
                day,
                `inline-flex min-h-11 w-full items-center justify-center rounded-full px-2 text-sm font-semibold disabled:opacity-40 ${day.date === date ? "border border-brand bg-brand text-on-brand" : "border border-border bg-surface text-foreground"}`,
              ),
            )}
          </div>
        </section>
        <form
          id="booking-form"
          action={action}
          noValidate
          onSubmit={validateBeforeSubmit}
          className="space-y-7 @3xl/app:space-y-9 desk:space-y-5!"
        >
          <input type="hidden" name="counselorSlug" value={counselorSlug} />
          <input type="hidden" name="productId" value={product.id} />
          <input type="hidden" name="displayedPrice" value={summary.payable} />
          <input type="hidden" name="startsAt" value={startsAt} />
          <input type="hidden" name="paymentMethod" value="bank_transfer" />
          <input
            ref={elapsedMsInput}
            type="hidden"
            name={elapsedMsField}
            defaultValue=""
          />
          <div hidden>
            <input
              id={honeypotField}
              name={honeypotField}
              type="text"
              tabIndex={-1}
              autoComplete="off"
              data-1p-ignore
              data-bwignore
              data-lpignore="true"
              data-form-type="other"
              defaultValue=""
            />
          </div>
          <fieldset disabled={busy} className={deskCard}>
            <legend className="mb-3 text-lg font-bold">시간 선택</legend>
            <div className="grid grid-cols-4 gap-2 @3xl/app:grid-cols-6 desk:grid-cols-6 desk:min-[1280px]:grid-cols-8!">
              {slots.map((slot) => (
                <button
                  key={slot.startsAt}
                  type="button"
                  disabled={!slot.available}
                  aria-pressed={startsAt === slot.startsAt}
                  onClick={() => {
                    if (startsAt !== slot.startsAt)
                      pointRequestId.current = null;
                    setStartsAt(slot.startsAt);
                    setErrors((previous) => ({
                      ...previous,
                      startsAt: undefined,
                    }));
                  }}
                  className={`min-h-11 rounded-full border text-sm disabled:opacity-40 desk:rounded-input! desk:font-semibold ${startsAt === slot.startsAt ? "border-brand bg-brand text-on-brand" : "border-border bg-surface text-foreground"}`}
                >
                  {timeLabel(slot.startsAt)}
                </button>
              ))}
            </div>
            {!slots.some((slot) => slot.available) && (
              <p className="mt-3 text-muted">
                이 날은 예약 가능한 시간이 없어요.
              </p>
            )}
            {errorFor("startsAt")}
            {errorFor("productId")}
            {errorFor("counselorSlug")}
          </fieldset>
          <fieldset
            disabled={busy}
            className={`space-y-3 ${deskCard} desk:grid desk:grid-cols-3 desk:items-start desk:gap-4 desk:space-y-0!`}
          >
            <legend className="mb-3 text-lg font-bold desk:col-span-full">
              연락처
            </legend>
            {(
              [
                {
                  name: "name",
                  label: "이름",
                  type: "text",
                  autoComplete: "name",
                  inputMode: "text",
                  maxLength: 30,
                },
                {
                  name: "phone",
                  label: "휴대폰",
                  type: "tel",
                  autoComplete: "tel",
                  inputMode: "numeric",
                  maxLength: 13,
                },
                {
                  name: "email",
                  label: "이메일",
                  type: "email",
                  autoComplete: "email",
                  inputMode: "email",
                  maxLength: 254,
                },
              ] as const
            ).map((field) => (
              <div key={field.name}>
                <label htmlFor={field.name} className="font-medium">
                  {field.label}
                </label>
                {field.name === "phone" ? (
                  <PhoneInput
                    id="phone"
                    name="phone"
                    required
                    autoComplete="tel"
                    inputMode="numeric"
                    placeholder="010-1234-5678"
                    value={contact.phone}
                    onValueChange={(value) => changeContact("phone", value)}
                    onBlur={() => checkField("phone")}
                    aria-invalid={!!errors.phone}
                    aria-describedby={errors.phone ? "phone-error" : undefined}
                    className={`${contactInputClass} ${errors.phone ? "border-error" : "border-border"}`}
                  />
                ) : (
                  <input
                    name={field.name}
                    type={field.type}
                    autoComplete={field.autoComplete}
                    inputMode={field.inputMode}
                    maxLength={field.maxLength}
                    id={field.name}
                    required
                    value={contact[field.name]}
                    onChange={(event) =>
                      changeContact(field.name, event.target.value)
                    }
                    onBlur={() => checkField(field.name)}
                    aria-invalid={!!errors[field.name]}
                    aria-describedby={
                      [
                        field.name === "email" ? "email-help" : "",
                        errors[field.name] ? `${field.name}-error` : "",
                      ]
                        .filter(Boolean)
                        .join(" ") || undefined
                    }
                    className={`${contactInputClass} ${errors[field.name] ? "border-error" : "border-border"}`}
                  />
                )}
                {field.name === "email" && (
                  <p id="email-help" className="mt-1 text-caption text-muted">
                    예약 조회에 쓰여요.
                  </p>
                )}
                {errorFor(field.name)}
              </div>
            ))}
          </fieldset>
          <fieldset disabled={busy} className={deskCard}>
            <legend className="mb-3 text-lg font-bold">결제 방법</legend>
            {cardReady || pointBalance !== null ? (
              <div className="space-y-2">
                <label
                  className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-card border bg-surface p-3 ${payChoice === "bank" ? "border-brand" : "border-border"}`}
                >
                  <input
                    type="radio"
                    name="paymentChoice"
                    value="bank"
                    checked={payChoice === "bank"}
                    onChange={() => {
                      setPayChoice("bank");
                      setCardMessage("");
                    }}
                  />
                  무통장입금
                </label>
                {cardReady ? (
                  <label
                    className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-card border bg-surface p-3 ${payChoice === "card" ? "border-brand" : "border-border"}`}
                  >
                    <input
                      type="radio"
                      name="paymentChoice"
                      value="card"
                      checked={payChoice === "card"}
                      onChange={() => setPayChoice("card")}
                    />
                    카드
                  </label>
                ) : null}
                {pointBalance !== null && pointsLeft !== null ? (
                  <div
                    className={`rounded-card border bg-surface px-3 pb-3 ${payWithPoints && pointCanPay ? "border-brand" : "border-border"}`}
                  >
                    <label
                      className={`flex min-h-11 items-center gap-2 ${pointCanPay ? "cursor-pointer" : ""}`}
                    >
                      <input
                        type="radio"
                        name="paymentChoice"
                        value="points"
                        checked={payWithPoints && pointCanPay}
                        disabled={!pointCanPay}
                        aria-describedby="booking-point-balance"
                        onChange={() => {
                          setPayChoice("points");
                          setCardMessage("");
                        }}
                      />
                      포인트
                    </label>
                    <div
                      id="booking-point-balance"
                      className="space-y-1 text-caption text-muted"
                    >
                      <p>
                        보유 포인트 {pointBalance.toLocaleString("ko-KR")}포인트
                      </p>
                      {pointsLeft < 0 ? (
                        <p className="font-semibold text-error">
                          포인트가 {(-pointsLeft).toLocaleString("ko-KR")}{" "}
                          부족해요.
                        </p>
                      ) : pointCanPay ? (
                        <p>
                          결제 후 남는 포인트{" "}
                          {pointsLeft.toLocaleString("ko-KR")}포인트
                        </p>
                      ) : (
                        <p>이 상품은 포인트로 결제할 수 없어요.</p>
                      )}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : (
              <label className="flex min-h-11 items-center gap-2 rounded-card border border-brand bg-surface p-3">
                <input type="radio" checked readOnly name="paymentChoice" />
                무통장입금
              </label>
            )}
            {errorFor("paymentMethod")}
            {payWithCard || payWithPoints ? null : (
              <>
                <label className="mt-3 flex min-h-11 items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={sameDepositor}
                    onChange={(event) => {
                      setSameDepositor(event.target.checked);
                      setErrors((previous) => ({
                        ...previous,
                        depositor: undefined,
                      }));
                    }}
                  />
                  예약자 이름으로 입금
                </label>
                {sameDepositor ? (
                  <input type="hidden" name="depositor" value="" />
                ) : (
                  <div>
                    <label htmlFor="depositor" className="block font-medium">
                      입금자명
                    </label>
                    <input
                      id="depositor"
                      name="depositor"
                      maxLength={30}
                      autoComplete="name"
                      value={contact.depositor}
                      onChange={(event) =>
                        changeContact("depositor", event.target.value)
                      }
                      onBlur={() => checkField("depositor")}
                      className={`${inputClass} ${errors.depositor ? "border-error" : "border-border"}`}
                      aria-invalid={!!errors.depositor}
                      aria-describedby={`depositor-help${errors.depositor ? " depositor-error" : ""}`}
                    />
                    <p
                      id="depositor-help"
                      className="mt-1 text-caption text-muted"
                    >
                      비우면 예약자 이름으로 처리돼요.
                    </p>
                    {errorFor("depositor")}
                  </div>
                )}
              </>
            )}
          </fieldset>
          <fieldset disabled={busy} className={`space-y-4 ${deskCard}`}>
            <legend className="mb-3 text-lg font-bold">안내와 동의</legend>
            <div className="rounded-card border border-border bg-surface p-3 @3xl/app:p-4">
              <label className="flex min-h-11 items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  name="refundConsent"
                  aria-invalid={!!errors.refundConsent}
                  required
                  checked={consent.refundConsent}
                  onChange={(event) => toggleConsent(event, "refundConsent")}
                  aria-describedby={
                    errors.refundConsent ? "refundConsent-error" : undefined
                  }
                />
                [필수] 환불 규정 확인
              </label>
              <div className="space-y-2 text-caption leading-relaxed text-muted">
                <p>
                  상담 시작 전에는 언제든 전액 환불됩니다. 상담이 시작된 뒤에는
                  환불되지 않습니다. 다만 상담사 사정으로 상담이 제대로
                  이루어지지 않은 경우에는 전액 환불 또는 재예약해 드립니다.
                </p>
                <p>
                  예약 시간에 상담사가 매장 번호로 전화드립니다. 받지 못하시면
                  1회 무료로 다시 예약해 드립니다.
                </p>
                <p>사주타로 상담은 참고용 해석이며 결과를 보장하지 않습니다.</p>
              </div>
              {errorFor("refundConsent")}
            </div>
            <div className="rounded-card border border-border bg-surface p-3 @3xl/app:p-4">
              <label className="flex min-h-11 items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  name="privacyConsent"
                  aria-invalid={!!errors.privacyConsent}
                  required
                  checked={consent.privacyConsent}
                  onChange={(event) => toggleConsent(event, "privacyConsent")}
                  aria-describedby={
                    errors.privacyConsent ? "privacyConsent-error" : undefined
                  }
                />
                [필수] 개인정보 수집이용
              </label>
              <p className="text-caption leading-relaxed text-muted">
                수집 항목: 이름, 휴대폰 번호, 이메일 / 목적: 상담 예약과 연락,
                예약 조회 / 보관 기간: 전자상거래법에 따라 5년
              </p>
              {errorFor("privacyConsent")}
            </div>
          </fieldset>
          <section className="rounded-card bg-brand-soft p-3 @3xl/app:p-4 desk:hidden">
            <SectionTitle title="예약 요약" />
            <p className="font-semibold">{product.name}</p>
            <p className="mt-1">{whenLabel}</p>
            {summary.offer ? (
              <p className="mt-1 text-caption text-muted">
                <span className="line-through">
                  {won(summary.offer.listPrice)}
                </span>
                {` ${summary.offer.percent}% 할인`}
              </p>
            ) : null}
            <p className="mt-1 font-bold">{payableLabel}</p>
            {depositNotice}
            <p className="mt-3 text-body text-foreground">
              상담이 시작된 뒤에는 환불되지 않아요. 상담 시작 전 취소는 전액
              환불해 드려요.
            </p>
            <Link
              href="/refund-policy"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 cursor-pointer items-center font-bold text-brand underline underline-offset-2"
            >
              민원·환불 처리방침
            </Link>
            <Button
              type="submit"
              disabled={submitDisabled}
              className="mt-3 w-full disabled:opacity-50 desk:hidden!"
            >
              {submitLabel}
            </Button>
            <p role="alert" className="mt-2 font-semibold text-brand">
              {cardMessage || state.message}
            </p>
          </section>
        </form>
      </div>
      <aside className="hidden desk:sticky desk:top-[96px] desk:col-span-4 desk:flex desk:flex-col desk:gap-3 desk:rounded-card desk:border desk:border-border desk:bg-surface desk:p-6">
        <SectionTitle title="예약 요약" />
        <div className="flex items-start justify-between gap-3 text-body">
          <span className="text-muted">상담사</span>
          <span className="min-w-0 text-right font-semibold wrap-anywhere">
            {counselorName}
          </span>
        </div>
        <div className="flex items-start justify-between gap-3 text-body">
          <span className="text-muted">상품</span>
          <span className="min-w-0 text-right font-semibold wrap-anywhere">
            {product.name}
          </span>
        </div>
        <div className="flex items-start justify-between gap-3 text-body">
          <span className="shrink-0 text-muted">일시</span>
          <span className="min-w-0 text-right font-semibold wrap-anywhere">
            {whenLabel}
          </span>
        </div>
        {summary.offer ? (
          <p className="text-caption text-muted">
            <span className="line-through">{won(summary.offer.listPrice)}</span>
            {` ${summary.offer.percent}% 할인`}
          </p>
        ) : null}
        <div className="flex items-baseline justify-between gap-3 border-t border-border pt-3">
          <span className="text-body font-bold">결제 금액</span>
          <span className="text-[24px] leading-8 font-extrabold text-pink">
            {payableLabel}
          </span>
        </div>
        {summaryNotes}
        <Button
          type="submit"
          form="booking-form"
          disabled={submitDisabled}
          className="mt-2 h-[52px] w-full text-base! disabled:opacity-50"
        >
          {submitLabel}
        </Button>
        <p role="alert" className="font-semibold text-brand">
          {cardMessage || state.message}
        </p>
      </aside>
    </div>
  );
}
