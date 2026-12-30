"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import {
  formatMobileInput,
  nextMobileDigits,
} from "@/components/ai-saju/phone-input";
import { AiBadge } from "@/components/ai-saju/shell/ai-badge";
import { CharacterAvatar } from "@/components/ai-saju/shell/character-avatar";
import { PaymentWaiting } from "@/components/ai-saju/pay/payment-waiting";
import { reportStatusPaymentNote } from "@/components/ai-saju/report/report-status-text";
import { BankTransferAccount } from "@/components/payments/bank-transfer-account";
import { Button } from "@/components/ui/button";
import {
  createSajuKcpOrder,
  getSajuKcpCheckoutMethod,
  startSajuKcpCheckout,
} from "@/lib/ai-saju/kcp-checkout-actions";
import {
  createSajuOrder,
  type SajuOrderState,
} from "@/lib/ai-saju/order-actions";
import type { SajuOrderErrors } from "@/lib/ai-saju/order-rules";
import {
  createSajuPointOrder,
  getSajuPointBalance,
} from "@/lib/ai-saju/point-order-actions";
import type { SajuPreview } from "@/lib/ai-saju/preview-actions";
import type { AiSajuProduct } from "@/lib/ai-saju/product-detail";
import { finalizeSajuPayment } from "@/lib/ai-saju/report-actions";
import { siteConfig } from "@/lib/site-config";
import { listPriceLabel, salePriceLabel } from "./preview-step";
import type { AiSajuBirthForm } from "./start-flow";

const actionBarClass =
  "fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] left-1/2 z-20 w-full max-w-app -translate-x-1/2 border-t border-border bg-surface px-4 pt-3 pb-3 pc:max-w-pc @3xl/app:px-6 desk:sticky! desk:bottom-0! desk:left-auto desk:right-auto desk:z-10 desk:mt-2 desk:-mx-4 desk:w-auto desk:max-w-none desk:translate-none!";

const fieldClass =
  "h-13 w-full min-w-0 rounded-input border border-border bg-surface px-3.5 text-body text-foreground disabled:bg-background";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

const phoneLengthMessage = "휴대폰 번호 11자리를 입력해 주세요.";
const unexpectedMessage = "잠시 후 다시 시도해 주세요.";
const pointCheckMessage =
  "결제 결과를 받지 못했어요. 결제 확인하기를 눌러 주세요.";

const paymentChoices = {
  bank: "무통장입금",
  card: "카드 결제",
  points: "포인트",
} as const;
type PaymentChoice = keyof typeof paymentChoices;

function pointLabel(amount: number) {
  return `${amount.toLocaleString("ko-KR")}포인트`;
}

type SavedOrder = Extract<SajuOrderState, { ok: true }>;
type BankOrder = Extract<SavedOrder, { paymentMethod: "bank_transfer" }>;
type KcpMethod = NonNullable<
  Awaited<ReturnType<typeof getSajuKcpCheckoutMethod>>
>;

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
  // LITE PAY의 PayUrl을 가공하지 않고 approval_key와 함께 같은 탭에 보낸다.
  // 제출 직후 폼을 지우면 브라우저가 POST를 취소한다.
  document.body.append(form);
  form.submit();
}

const seoulDeadline = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  dateStyle: "long",
  timeStyle: "short",
});

const bankOrderStatus = {
  pending: "입금 대기",
  paid: "입금 확인",
  cancelled: "주문 취소",
  refunded: "환불 완료",
};

export type PayStepProps = {
  product: AiSajuProduct;
  characterName: string;
  birthForm: AiSajuBirthForm;
  preview: SajuPreview;
  onBack: () => void;
  onBackBlockedChange: (blocked: boolean) => void;
};

export function canStartSajuPayment(
  withdrawalAgreed: boolean,
  privacyAgreed: boolean,
) {
  return withdrawalAgreed && privacyAgreed;
}

export function phoneDigits(value: string) {
  return value.replace(/\D/g, "").slice(0, 11);
}

export function isElevenDigitPhone(digits: string) {
  return /^\d{11}$/.test(digits);
}

let sharedSiteHeaderRestore: {
  element: HTMLElement;
  display: string;
} | null = null;

// 숨길 때 찾은 헤더와 그때의 인라인 display만 기억한다.
// 정리할 때는 그 요소만 되돌리고, document에서 헤더를 다시 찾지 않는다.
export function setSharedSiteHeaderHidden(hidden: boolean) {
  if (hidden) {
    if (typeof document === "undefined") return;
    if (sharedSiteHeaderRestore) return;
    const header = document.querySelector("[data-site-header]");
    if (!header || !("style" in header)) return;
    const element = header as HTMLElement;
    sharedSiteHeaderRestore = {
      element,
      display: element.style.display,
    };
    element.style.display = "none";
    return;
  }

  const restore = sharedSiteHeaderRestore;
  sharedSiteHeaderRestore = null;
  if (!restore) return;
  restore.element.style.display = restore.display;
}

// PC 결제 대기는 주소를 바꾸지 않고 결과지 머리줄을 쓴다.
// 공통 헤더는 이 화면이 보일 때만 숨기고, 숨긴 그 요소만 되돌린다.
function SharedSiteHeaderHidden() {
  useLayoutEffect(() => {
    setSharedSiteHeaderHidden(true);
    return () => {
      setSharedSiteHeaderHidden(false);
    };
  }, []);
  return null;
}

export function shortBirthLabel(birthLabel: string) {
  const parts = birthLabel.split(" · ");
  const datePart = parts[0] ?? "";
  const timePart = parts[1] ?? "";
  const matched = datePart.match(/^(양력|음력) (\d+)년 (윤)?(\d+)월 (\d+)일$/);
  if (!matched || timePart === "") return birthLabel;
  const leap = matched[3] ?? "";
  const month = `${leap}${matched[4].padStart(2, "0")}`;
  const day = matched[5].padStart(2, "0");
  const time =
    timePart === "시간 모름"
      ? timePart
      : timePart.replace(
          /^(\d+)시 (\d+)분$/,
          (_match, hour: string, minute: string) =>
            `${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`,
        );
  return `· ${matched[1]} ${matched[2]}.${month}.${day} · ${time}`;
}

function sellerLine() {
  const business = siteConfig.business;
  return `판매 ${business.name} · 대표 ${business.representative} · 사업자등록번호 ${business.registrationNumber} · 통신판매업 신고번호 ${business.mailOrderNumber} · 문의 ${siteConfig.phone}`;
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-caption text-error">
      {message}
    </p>
  );
}

export function BankOrderReceipt({ order }: { order: BankOrder }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const awaitingDeposit = order.paymentStatus === "pending";
  const hasDepositDetails =
    order.depositorName !== null && order.depositDueAt !== null;

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
    heading.current?.focus({ preventScroll: true });
  }, []);

  return (
    <section className="flex w-full min-w-0 flex-col gap-4 rounded-card border border-border bg-surface p-4">
      <div className="min-w-0">
        <p className="text-label font-bold text-brand">
          {bankOrderStatus[order.paymentStatus]}
        </p>
        <h2 ref={heading} tabIndex={-1} className="mt-1 text-title">
          {awaitingDeposit ? "결과지 주문을 접수했어요" : "결과지 주문 내역"}
        </h2>
        {awaitingDeposit ? (
          <p className="mt-1 text-body text-muted">
            {hasDepositDetails
              ? "주문한 뒤 24시간 안에 적어 주신 입금자명으로 입금해 주세요. 입금을 확인하면 결과지 만들기를 시작해요."
              : "이 주문의 입금 안내는 고객센터에 문의해 주세요."}
          </p>
        ) : null}
      </div>
      <dl className="grid w-full min-w-0 grid-cols-[max-content_minmax(0,1fr)] gap-x-3 gap-y-2 rounded-input bg-background p-3 text-body">
        <dt className="font-bold">주문번호</dt>
        <dd className="min-w-0 wrap-anywhere">{order.orderNo}</dd>
        <dt className="font-bold">입금 금액</dt>
        <dd className="min-w-0 text-price font-extrabold wrap-anywhere text-pink">
          {salePriceLabel(order.amount)}
        </dd>
        {order.depositorName !== null ? (
          <>
            <dt className="font-bold">입금자명</dt>
            <dd className="min-w-0 wrap-anywhere">{order.depositorName}</dd>
          </>
        ) : null}
        {order.depositDueAt !== null ? (
          <>
            <dt className="font-bold">입금 기한</dt>
            <dd className="min-w-0">
              <time dateTime={order.depositDueAt}>
                {seoulDeadline.format(new Date(order.depositDueAt))}
              </time>{" "}
              <span className="whitespace-nowrap">(한국 시간)</span>
            </dd>
          </>
        ) : null}
        {awaitingDeposit && hasDepositDetails ? (
          <>
            <dt className="pt-2 font-bold">입금 계좌</dt>
            <dd className="min-w-0 wrap-anywhere">
              <BankTransferAccount account={order.account} />
            </dd>
          </>
        ) : null}
      </dl>
      <Button href="/ai-saju/me" variant="secondary" className="w-full">
        내 정보로 가기
      </Button>
    </section>
  );
}

export function PayStep({
  product,
  characterName,
  birthForm,
  preview,
  onBack,
  onBackBlockedChange,
}: PayStepProps) {
  const router = useRouter();
  const [requestKey] = useState(() => crypto.randomUUID());
  const [cardRequestKey] = useState(() => crypto.randomUUID());
  const [pointRequestKey] = useState(() => crypto.randomUUID());
  const [kcpMethod, setKcpMethod] = useState<KcpMethod | null>(null);
  const [paymentChoice, setPaymentChoice] = useState<PaymentChoice>("bank");
  const [amount, setAmount] = useState(product.price);
  const [pointAmount, setPointAmount] = useState(product.price);
  const [pointBalance, setPointBalance] = useState<number | null>(null);
  const [pointRetry, setPointRetry] = useState<FormData | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [depositorName, setDepositorName] = useState<string | null>(null);
  const [withdrawalAgreed, setWithdrawalAgreed] = useState(false);
  const [privacyAgreed, setPrivacyAgreed] = useState(false);
  const [errors, setErrors] = useState<SajuOrderErrors>({});
  const [formMessage, setFormMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState<
    BankOrder | Extract<SavedOrder, { paymentMethod: "portone_test" }> | null
  >(null);
  const [confirmMessage, setConfirmMessage] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const lock = useRef(false);
  const mounted = useRef(true);
  const formRef = useRef<HTMLFormElement>(null);
  const actionBarRef = useRef<HTMLDivElement>(null);
  const ready = canStartSajuPayment(withdrawalAgreed, privacyAgreed);
  const allAgreed = withdrawalAgreed && privacyAgreed;
  const payingByCard = paymentChoice === "card" && kcpMethod !== null;
  const payingByPoints = paymentChoice === "points";
  const payingByBank = !payingByCard && !payingByPoints;
  const pointRemainder =
    pointBalance === null ? null : pointBalance - pointAmount;
  const enoughPoints = pointRemainder !== null && pointRemainder >= 0;
  const formLocked = pending || pointRetry !== null;
  const choices: PaymentChoice[] = ["bank"];
  if (kcpMethod) choices.push("card");
  if (pointBalance !== null || payingByPoints) choices.push("points");
  const listPrice = listPriceLabel(product.listPrice);
  const salePrice = payingByPoints
    ? pointLabel(pointAmount)
    : salePriceLabel(amount);
  const typedPhoneError =
    phone.length > 0 && !isElevenDigitPhone(phone)
      ? phoneLengthMessage
      : undefined;

  useEffect(() => {
    mounted.current = true;
    let active = true;
    void getSajuKcpCheckoutMethod()
      .then((method) => {
        if (active) setKcpMethod(method);
      })
      .catch(() => undefined);
    void getSajuPointBalance()
      .then((balance) => {
        if (active) setPointBalance(balance);
      })
      .catch(() => undefined);
    return () => {
      active = false;
      mounted.current = false;
    };
  }, []);

  const checkingPointPayment = payingByPoints && formLocked;
  useEffect(() => {
    if (!checkingPointPayment) return;
    const navigation =
      "navigation" in window && window.navigation instanceof EventTarget
        ? window.navigation
        : null;
    function preventLeave(event: BeforeUnloadEvent) {
      event.preventDefault();
    }
    function preventBack(event: Event) {
      if ("navigationType" in event && event.navigationType === "traverse") {
        event.preventDefault();
      }
    }
    window.addEventListener("beforeunload", preventLeave);
    navigation?.addEventListener("navigate", preventBack);
    return () => {
      window.removeEventListener("beforeunload", preventLeave);
      navigation?.removeEventListener("navigate", preventBack);
    };
  }, [checkingPointPayment]);

  useLayoutEffect(() => {
    if (saved) return;
    const form = formRef.current;
    const actionBar = actionBarRef.current;
    if (!form || !actionBar) return;

    const updateActionBarHeight = () => {
      form.style.setProperty(
        "--saju-pay-bar-height",
        `${actionBar.getBoundingClientRect().height}px`,
      );
    };

    updateActionBarHeight();
    const observer = new ResizeObserver(updateActionBarHeight);
    observer.observe(actionBar);
    return () => observer.disconnect();
  }, [saved]);

  useEffect(() => {
    if (!saved || saved.paymentMethod !== "portone_test") return;
    let active = true;
    void finalizeSajuPayment(saved.orderId).then((result) => {
      if (!active || !mounted.current) return;
      if (result.ok) {
        router.replace(`/ai-saju/report/${saved.orderId}`);
        return;
      }
      setConfirmMessage(result.message);
      setConfirming(false);
    });
    return () => {
      active = false;
    };
  }, [attempt, router, saved]);

  function clearError(field: keyof SajuOrderErrors) {
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !ready ||
      lock.current ||
      (payingByPoints && !pointRetry && !enoughPoints)
    )
      return;
    lock.current = true;
    onBackBlockedChange(true);
    setPending(true);
    setFormMessage(null);
    setErrors({});
    // 잔액·가격이 달라져도 확인 요청은 처음 보낸 항목과 요청 번호를 그대로 쓴다.
    const form = pointRetry ?? new FormData(event.currentTarget);
    let keepLocked = false;
    let keepBackBlocked = false;
    try {
      if (payingByPoints) {
        const created = await createSajuPointOrder(form);
        if (!mounted.current) return;
        if (created.ok) {
          keepLocked = true;
          router.replace(`/ai-saju/report/${created.orderId}`);
          return;
        }
        keepBackBlocked =
          created.code === "unconfirmed" ||
          (pointRetry !== null && created.code === "unavailable");
        setPointRetry(keepBackBlocked ? form : null);
        if (created.currentAmount !== undefined)
          setPointAmount(created.currentAmount);
        if (created.balance !== undefined) setPointBalance(created.balance);
        setErrors(created.errors ?? {});
        setFormMessage(created.message);
        return;
      }
      const created = payingByCard
        ? await createSajuKcpOrder(form)
        : await createSajuOrder(null, form);
      if (!mounted.current) return;
      if (!created.ok) {
        if ("code" in created) {
          setAmount(created.currentAmount);
        } else {
          setErrors(created.errors ?? {});
        }
        setFormMessage(created.message);
        return;
      }
      if (created.amount !== amount) {
        setFormMessage(unexpectedMessage);
        return;
      }
      if (
        created.paymentMethod === "kcp_test" ||
        created.paymentMethod === "kcp_live"
      ) {
        const device = window.matchMedia("(hover: hover) and (pointer: fine)")
          .matches
          ? "web"
          : "mobile";
        const checkout = await startSajuKcpCheckout({
          orderId: created.orderId,
          device,
        });
        if (!mounted.current) return;
        if (!checkout.ok) {
          setFormMessage(checkout.message);
          return;
        }
        submitKcpPayment(checkout.payUrl, checkout.fields);
        return;
      }
      if (created.paymentMethod === "portone_test") {
        if (created.paymentStatus !== "paid") {
          setFormMessage("이 주문은 카드 결제로 진행할 수 없어요.");
          return;
        }
        setConfirming(true);
        onBackBlockedChange(false);
      }
      if (
        created.paymentMethod === "bank_transfer" ||
        created.paymentMethod === "portone_test"
      ) {
        keepLocked = true;
        setSaved(created);
      }
    } catch {
      if (mounted.current) {
        if (payingByPoints) {
          keepLocked = false;
          keepBackBlocked = true;
          setPointRetry(form);
        }
        setFormMessage(payingByPoints ? pointCheckMessage : unexpectedMessage);
      }
    } finally {
      if (mounted.current && !keepLocked) {
        lock.current = false;
        setPending(false);
        onBackBlockedChange(keepBackBlocked);
      }
    }
  }

  if (saved?.paymentMethod === "bank_transfer") {
    return <BankOrderReceipt order={saved} />;
  }

  if (saved) {
    return (
      <>
        <SharedSiteHeaderHidden />
        <PaymentWaiting
          paymentMethod={saved.paymentMethod}
          productName={product.displayName}
          orderNo={saved.orderNo}
          character={
            product.characterKey === "dosa"
              ? undefined
              : { key: product.characterKey, name: characterName }
          }
        >
          {confirmMessage ? (
            <div className="mt-4 flex flex-col gap-3">
              <p role="alert" className="text-caption text-error">
                {confirmMessage}
              </p>
              <Button
                type="button"
                onClick={() => {
                  setConfirming(true);
                  setAttempt((current) => current + 1);
                }}
                disabled={confirming}
                className="h-12 w-full disabled:opacity-60"
              >
                다시 확인하기
              </Button>
            </div>
          ) : null}
        </PaymentWaiting>
      </>
    );
  }

  // The start flow already reserves 8rem below the form.
  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      autoComplete="off"
      className="flex flex-col gap-4 pb-[max(0px,calc(var(--saju-pay-bar-height,0px)-8rem))] desk:pb-0 [&_section_:is(input,a,button)]:scroll-mb-[var(--saju-pay-bar-height,0px)]"
    >
      <input
        type="hidden"
        name="requestKey"
        value={
          payingByPoints
            ? pointRequestKey
            : payingByCard
              ? cardRequestKey
              : requestKey
        }
      />
      <input
        type="hidden"
        name="expectedAmount"
        value={payingByPoints ? pointAmount : amount}
      />
      <input type="hidden" name="productSlug" value={product.slug} />
      <input type="hidden" name="gender" value={birthForm.gender} />
      <input type="hidden" name="calendar" value={birthForm.calendar} />
      <input type="hidden" name="year" value={birthForm.year} />
      <input type="hidden" name="month" value={birthForm.month} />
      <input type="hidden" name="day" value={birthForm.day} />
      <input
        type="hidden"
        name="leapMonth"
        value={birthForm.leapMonth ? "on" : ""}
      />
      <input
        type="hidden"
        name="timeUnknown"
        value={birthForm.timeUnknown ? "on" : ""}
      />
      <input type="hidden" name="hour" value={birthForm.hour} />
      <input type="hidden" name="minute" value={birthForm.minute} />
      <input type="hidden" name="consent" value={ready ? "on" : ""} />
      <section className="flex flex-col gap-2.5 rounded-card border border-border bg-surface p-4">
        <div className="flex items-center gap-2.5">
          <CharacterAvatar
            characterKey={product.characterKey}
            characterName={characterName}
            size={44}
          />
          <div className="min-w-0">
            <p className="text-body font-extrabold">{product.displayName}</p>
            <p className="flex flex-wrap items-center gap-1.5 text-caption text-muted">
              <span className="wrap-anywhere">{characterName}</span> <AiBadge />{" "}
              {shortBirthLabel(preview.birthLabel)}
            </p>
          </div>
        </div>
        <div className="h-px bg-border" />
        {listPrice ? (
          <div className="flex items-center justify-between text-label text-muted">
            <span>정가</span>
            <s>
              {payingByPoints && product.listPrice !== null
                ? pointLabel(product.listPrice)
                : listPrice}
            </s>
          </div>
        ) : null}
        <div className="flex items-baseline justify-between gap-3">
          <b className="text-body">
            {payingByPoints ? "결제 포인트" : "결제 금액"}
          </b>
          <span className="text-price font-extrabold text-pink">
            {salePrice}
          </span>
        </div>
        {choices.length > 1 ? (
          <fieldset
            className={`grid gap-2 ${choices.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}
            disabled={formLocked}
          >
            <legend className="sr-only">결제 수단</legend>
            {choices.map((choice) => (
              <label
                key={choice}
                className="flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-full border border-border px-2 text-label has-checked:border-brand has-checked:bg-brand-soft has-checked:text-brand-deep"
              >
                <input
                  type="radio"
                  name="saju-payment-choice"
                  checked={paymentChoice === choice}
                  onChange={() => {
                    setPaymentChoice(choice);
                    setFormMessage(null);
                    clearError("depositorName");
                  }}
                  className="accent-brand"
                />
                {paymentChoices[choice]}
              </label>
            ))}
          </fieldset>
        ) : null}
        {payingByPoints ? (
          <div className="rounded-input bg-brand-soft px-3 py-2.5 text-label text-brand-deep">
            {pointBalance !== null && pointRemainder !== null ? (
              <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
                <dt>보유 포인트</dt>
                <dd className="text-right font-bold">
                  {pointLabel(pointBalance)}
                </dd>
                <dt>결제 후 남는 포인트</dt>
                <dd className="text-right font-bold">
                  {pointLabel(Math.max(0, pointRemainder))}
                </dd>
                {pointRemainder < 0 ? (
                  <>
                    <dt className="text-error">부족한 포인트</dt>
                    <dd className="text-right font-bold text-error">
                      {pointLabel(-pointRemainder)}
                    </dd>
                  </>
                ) : null}
              </dl>
            ) : (
              <p>보유 포인트를 확인하지 못했어요.</p>
            )}
            <p className="mt-1 break-keep">
              포인트 결제를 마치면 결과지 만들기를 시작해요.
            </p>
          </div>
        ) : payingByCard ? (
          <div className="rounded-input bg-brand-soft px-3 py-2.5 text-label text-brand-deep">
            <p className="font-bold">
              {kcpMethod === "kcp_test" ? reportStatusPaymentNote : "카드 결제"}
            </p>
            <p className="mt-1 break-keep">
              카드 결제를 마치면 결과지 만들기를 시작해요.
            </p>
          </div>
        ) : (
          <div className="rounded-input bg-brand-soft px-3 py-2.5 text-label text-brand-deep">
            <p className="font-bold">무통장입금</p>
            <p className="mt-1 break-keep">
              주문한 뒤 24시간 안에 입금해 주세요. 입금을 확인하면 결과지
              만들기를 시작해요.
            </p>
          </div>
        )}
        <FieldError message={errors.productSlug} />
        <FieldError message={errors.gender} />
        <FieldError message={errors.birth} />
        {errors.birth && !(payingByPoints && formLocked) ? (
          <Button
            type="button"
            variant="secondary"
            onClick={onBack}
            className="h-12 w-full"
          >
            정보 입력으로 돌아가기
          </Button>
        ) : null}
      </section>
      <section className="flex flex-col gap-3.5 rounded-card border border-border bg-surface p-4">
        <div>
          <h2 className="text-subtitle">결과지 다시 보기 정보</h2>
          <p className="mt-1 text-caption text-muted">
            {payingByPoints
              ? "주문에 쓸 이름과 휴대폰 번호를 입력해 주세요. 결제한 계정으로 로그인하면 내 정보에서 결과지를 다시 볼 수 있어요."
              : "결과지를 다시 볼 때 사용할 이름과 휴대폰 번호를 입력해 주세요. 결과지에서도 이 이름으로 불러 드려요."}
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="saju-pay-name" className="text-label font-bold">
            이름
          </label>
          <input
            id="saju-pay-name"
            name="name"
            value={name}
            disabled={formLocked}
            onChange={(event) => {
              setName(event.target.value);
              clearError("name");
              if (depositorName === null) clearError("depositorName");
            }}
            className={`${fieldClass} ${focus}`}
          />
          <FieldError message={errors.name} />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="saju-pay-phone" className="text-label font-bold">
            휴대폰 번호
          </label>
          <input
            id="saju-pay-phone"
            name="phone"
            inputMode="numeric"
            autoComplete="tel"
            maxLength={13}
            value={formatMobileInput(phone)}
            disabled={formLocked}
            aria-invalid={Boolean(errors.phone ?? typedPhoneError)}
            aria-describedby="saju-pay-phone-hint"
            onChange={(event) => {
              const input = event.currentTarget;
              const native = event.nativeEvent;
              const inputType =
                native instanceof InputEvent ? native.inputType : "";
              setPhone(
                nextMobileDigits(
                  phone,
                  input.value,
                  input.selectionStart ?? input.value.length,
                  inputType,
                ),
              );
              clearError("phone");
            }}
            onPaste={(event) => {
              event.preventDefault();
              const input = event.currentTarget;
              const start = input.selectionStart ?? 0;
              const end = input.selectionEnd ?? start;
              const merged =
                input.value.slice(0, start) +
                event.clipboardData.getData("text") +
                input.value.slice(end);
              setPhone(formatMobileInput(merged).replace(/\D/g, ""));
              clearError("phone");
            }}
            className={`${fieldClass} ${focus}`}
          />
          <div className="flex items-start justify-between gap-3">
            <p id="saju-pay-phone-hint" className="text-caption text-muted">
              숫자만 입력하면 ‘-’가 자동으로 들어가요
            </p>
            <span className="shrink-0 text-caption font-bold text-brand">
              {phone.length} / 11
            </span>
          </div>
          <FieldError message={errors.phone ?? typedPhoneError} />
        </div>
        {payingByBank ? (
          <div className="flex flex-col gap-2">
            <label
              htmlFor="saju-pay-depositor"
              className="text-label font-bold"
            >
              입금자명
            </label>
            <input
              id="saju-pay-depositor"
              name="depositorName"
              value={depositorName ?? name}
              disabled={pending}
              aria-invalid={Boolean(errors.depositorName)}
              aria-describedby="saju-pay-depositor-hint"
              onChange={(event) => {
                setDepositorName(event.target.value);
                clearError("depositorName");
              }}
              className={`${fieldClass} ${focus}`}
            />
            <p id="saju-pay-depositor-hint" className="text-caption text-muted">
              실제 입금할 이름을 적어 주세요. 20자까지 쓸 수 있어요.
            </p>
            <FieldError message={errors.depositorName} />
          </div>
        ) : null}
      </section>
      <section className="flex flex-col gap-2.5 rounded-card border border-border bg-surface p-4">
        <h2 className="text-subtitle">청약철회·환불 안내</h2>
        <p className="text-label">
          결과지를 열람할 수 있게 되기 전까지 취소를 요청하면 전액 환불해
          드려요.{" "}
          <b>결과지를 열람할 수 있게 되면 청약철회가 제한될 수 있어요.</b>
        </p>
        <p className="text-label">
          결과지를 만들지 못하면 다시 만들어 드리거나 환불해 드려요.
        </p>
        {payingByPoints ? (
          <p className="text-label">쓴 포인트로 돌려드려요.</p>
        ) : null}
        <a
          href="/refund-policy"
          target="_blank"
          rel="noreferrer"
          className={`inline-flex min-h-11 cursor-pointer items-center text-caption font-bold text-brand ${focus}`}
        >
          청약철회·환불 조건 전문 보기 ›
        </a>
      </section>
      <section className="rounded-card border border-border bg-surface px-4 pt-2 pb-3.5">
        <label className="flex min-h-13 cursor-pointer items-center gap-2.5 border-b border-border text-body font-extrabold">
          <input
            type="checkbox"
            checked={allAgreed}
            disabled={formLocked}
            onChange={(event) => {
              setWithdrawalAgreed(event.target.checked);
              setPrivacyAgreed(event.target.checked);
              clearError("consent");
            }}
            className="size-5 shrink-0 accent-brand"
          />
          모두 동의해요
        </label>
        <label className="flex min-h-12 cursor-pointer items-center gap-2.5 text-label break-keep">
          <input
            type="checkbox"
            checked={withdrawalAgreed}
            disabled={formLocked}
            onChange={(event) => {
              setWithdrawalAgreed(event.target.checked);
              clearError("consent");
            }}
            className="size-5 shrink-0 accent-brand"
          />
          (필수) 청약철회 제한 내용을 확인했어요
        </label>
        <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-label break-keep">
          <input
            type="checkbox"
            checked={privacyAgreed}
            disabled={formLocked}
            onChange={(event) => {
              setPrivacyAgreed(event.target.checked);
              clearError("consent");
            }}
            className="size-5 shrink-0 accent-brand"
          />
          (필수) 개인정보 수집·이용 동의
        </label>
        <dl className="mt-1 ml-8 grid grid-cols-[minmax(44px,max-content)_1fr] gap-x-2 gap-y-1.5 rounded-input bg-background p-3 text-caption">
          <dt className="font-bold">항목</dt>
          <dd>
            {payingByPoints
              ? "회원 식별 정보, 이름, 휴대폰 번호, 생년월일·시간·성별"
              : payingByBank
                ? "이름, 휴대폰 번호, 입금자명, 생년월일·시간·성별"
                : "이름, 휴대폰 번호, 생년월일·시간·성별"}
          </dd>
          <dt className="font-bold">목적</dt>
          <dd>
            {payingByPoints ? "포인트 결제, " : null}
            결과지 작성, 다시 보기, 주문 확인
          </dd>
          <dt className="font-bold">보관</dt>
          <dd>
            {payingByPoints
              ? "포인트 결제일부터 1년 동안 다시 볼 수 있어요. 결제 기록은 법에 따라 5년 보관해요."
              : payingByCard
                ? "결제일로부터 1년 동안 다시 볼 수 있어요. 결제 기록은 법에 따라 5년"
                : "입금 확인일부터 1년 동안 다시 볼 수 있어요. 입금자명은 입금 확인일부터 1년 뒤 파기해요. 결제 기록은 법에 따라 5년"}
          </dd>
        </dl>
        <p className="mt-2 ml-8 text-caption text-muted">
          동의해야 주문할 수 있어요.
        </p>
        <FieldError message={errors.consent} />
      </section>
      <p className="px-1 text-fine text-muted">{sellerLine()}</p>
      <div
        ref={actionBarRef}
        className={`${actionBarClass} flex flex-col gap-1.5`}
      >
        {formMessage ? (
          <p role="alert" className="text-center text-caption text-error">
            {formMessage}
          </p>
        ) : null}
        <p className="text-center text-caption font-bold text-muted">
          {paymentChoices[paymentChoice]} · {salePrice}
        </p>
        <Button
          type="submit"
          disabled={
            !ready ||
            pending ||
            (payingByPoints && !pointRetry && !enoughPoints)
          }
          className="min-h-13 w-full py-2 text-center break-keep disabled:opacity-60"
        >
          {pointRetry
            ? "결제 확인하기"
            : payingByPoints
              ? "포인트로 결제하기"
              : payingByCard
                ? "카드 결제하기"
                : "결과지 주문하기"}
        </Button>
      </div>
    </form>
  );
}
