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
import { Button } from "@/components/ui/button";
import { createSajuOrder } from "@/lib/ai-saju/order-actions";
import type { SajuPreview } from "@/lib/ai-saju/preview-actions";
import type { AiSajuProduct } from "@/lib/ai-saju/product-detail";
import { finalizeSajuPayment } from "@/lib/ai-saju/report-actions";
import { requestSajuPayment } from "@/lib/payments/portone-client";
import { siteConfig } from "@/lib/site-config";
import { listPriceLabel, salePriceLabel } from "./preview-step";
import type { AiSajuBirthForm } from "./start-flow";

const actionBarClass =
  "fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] left-1/2 z-20 w-full max-w-app -translate-x-1/2 border-t border-border bg-surface px-4 pt-3 pb-3 pc:max-w-pc @3xl/app:px-6";

const fieldClass =
  "h-13 w-full min-w-0 rounded-input border border-border bg-surface px-3.5 text-body text-foreground disabled:bg-background";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

export const configMissingMessage =
  "결제 설정이 아직 준비되지 않았어요. 잠시 뒤 다시 시도해 주세요.";

export const paymentCancelledMessage = "결제를 취소했어요.";

const phoneLengthMessage = "휴대폰 번호 11자리를 입력해 주세요.";
const unexpectedMessage = "잠시 후 다시 시도해 주세요.";

type PayField =
  "productSlug" | "name" | "phone" | "gender" | "birth" | "consent";

type PayErrors = Partial<Record<PayField, string>>;

type SavedOrder = {
  orderId: string;
  orderNo: string;
};

export type PayStepProps = {
  product: AiSajuProduct;
  characterName: string;
  birthForm: AiSajuBirthForm;
  preview: SajuPreview;
  onBack: () => void;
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

export function PayStep({
  product,
  characterName,
  birthForm,
  preview,
  onBack,
}: PayStepProps) {
  const router = useRouter();
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID());
  const [amount, setAmount] = useState(product.price);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [withdrawalAgreed, setWithdrawalAgreed] = useState(false);
  const [privacyAgreed, setPrivacyAgreed] = useState(false);
  const [errors, setErrors] = useState<PayErrors>({});
  const [formMessage, setFormMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState<SavedOrder | null>(null);
  const [confirmMessage, setConfirmMessage] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const lock = useRef(false);
  const mounted = useRef(true);
  const formRef = useRef<HTMLFormElement>(null);
  const actionBarRef = useRef<HTMLDivElement>(null);
  const ready = canStartSajuPayment(withdrawalAgreed, privacyAgreed);
  const allAgreed = withdrawalAgreed && privacyAgreed;
  const listPrice = listPriceLabel(product.listPrice);
  const salePrice = salePriceLabel(amount);
  const typedPhoneError =
    phone.length > 0 && !isElevenDigitPhone(phone)
      ? phoneLengthMessage
      : undefined;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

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
    if (!saved) return;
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

  function clearError(field: PayField) {
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || lock.current) return;
    lock.current = true;
    setPending(true);
    setFormMessage(null);
    setErrors({});
    const form = new FormData(event.currentTarget);
    try {
      const created = await createSajuOrder(null, form);
      if (!mounted.current) return;
      if (!created.ok) {
        if ("code" in created) {
          setRequestKey(crypto.randomUUID());
          setAmount(created.currentAmount);
        } else {
          setErrors(created.errors ?? {});
        }
        setFormMessage(created.message);
        lock.current = false;
        setPending(false);
        return;
      }
      if (created.amount !== amount) {
        setFormMessage(unexpectedMessage);
        lock.current = false;
        setPending(false);
        return;
      }
      const paid = await requestSajuPayment({
        paymentId: created.paymentId,
        orderName: created.orderName,
        amount: created.amount,
        customerName: name.trim(),
        customerPhone: phone,
        redirectUrl: `${window.location.origin}/ai-saju/pay/return`,
      });
      if (!mounted.current) return;
      if (!paid.ok) {
        if (paid.reason === "config_missing") {
          setFormMessage(configMissingMessage);
        } else if (paid.reason === "cancelled") {
          setFormMessage(paymentCancelledMessage);
        } else if (paid.message) {
          setFormMessage(paid.message);
        }
        lock.current = false;
        setPending(false);
        return;
      }
      setConfirming(true);
      setSaved({ orderId: created.orderId, orderNo: created.orderNo });
    } catch {
      if (!mounted.current) return;
      setFormMessage(unexpectedMessage);
      lock.current = false;
      setPending(false);
    }
  }

  if (saved) {
    return (
      <>
        <SharedSiteHeaderHidden />
        <PaymentWaiting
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
      className="flex flex-col gap-4 pb-[max(0px,calc(var(--saju-pay-bar-height,0px)-8rem))] [&_section_:is(input,a,button)]:scroll-mb-[var(--saju-pay-bar-height,0px)]"
    >
      <input type="hidden" name="requestKey" value={requestKey} />
      <input type="hidden" name="expectedAmount" value={amount} />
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
            <s>{listPrice}</s>
          </div>
        ) : null}
        <div className="flex items-baseline justify-between gap-3">
          <b className="text-body">결제 금액</b>
          <span className="text-price font-extrabold text-pink">
            {salePrice}
          </span>
        </div>
        <p className="flex items-center gap-2 rounded-input bg-halo/40 px-3 py-2.5 text-label">
          <span className="inline-flex min-h-6 shrink-0 items-center rounded-full bg-halo px-2 text-fine font-extrabold">
            테스트 결제
          </span>
          실제로 청구되지 않아요.
        </p>
        <FieldError message={errors.productSlug} />
        <FieldError message={errors.gender} />
        <FieldError message={errors.birth} />
        {errors.birth ? (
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
            결과지를 다시 볼 때 사용할 이름과 휴대폰 번호를 입력해 주세요.
            결과지에서도 이 이름으로 불러 드려요.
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
            disabled={pending}
            onChange={(event) => {
              setName(event.target.value);
              clearError("name");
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
            disabled={pending}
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
      </section>
      <section className="flex flex-col gap-2.5 rounded-card border border-border bg-surface p-4">
        <h2 className="text-subtitle">청약철회·환불 안내</h2>
        <p className="text-label">
          결과지는 결제 직후 만들어지는 디지털 콘텐츠예요.{" "}
          <b>
            결과지 제공이 시작되면 전자상거래법에 따라 청약철회(결제 취소)가
            제한돼요.
          </b>
        </p>
        <p className="text-label">
          결과지를 만들지 못하면 다시 만들어 드리거나 환불해 드려요.
        </p>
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
            disabled={pending}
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
            disabled={pending}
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
            disabled={pending}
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
          <dd>이름, 휴대폰 번호 (02의 생년월일·시간·성별 포함)</dd>
          <dt className="font-bold">목적</dt>
          <dd>결과지 작성, 다시 보기, 주문 확인</dd>
          <dt className="font-bold">보관</dt>
          <dd>결제 후 1년. 결제 기록은 법에 따라 5년</dd>
        </dl>
        <p className="mt-2 ml-8 text-caption text-muted">
          동의하지 않으면 결제할 수 없어요.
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
        <p className="text-center text-fine font-bold break-keep text-muted">
          <span className="rounded-md bg-halo px-1.5 text-foreground">
            테스트 결제
          </span>{" "}
          포트원 테스트 모드 · 실제 청구 없음
        </p>
        <Button
          type="submit"
          disabled={!ready || pending}
          className="min-h-13 w-full py-2 text-center break-keep disabled:opacity-60"
        >
          {salePrice} 테스트 결제하기
        </Button>
      </div>
    </form>
  );
}
