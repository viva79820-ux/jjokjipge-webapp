"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import {
  draftFromSaved,
  type SavedBirth,
} from "@/components/ai-saju/birth-date-fields";
import { AiBadge } from "@/components/ai-saju/shell/ai-badge";
import { CharacterAvatar } from "@/components/ai-saju/shell/character-avatar";
import type { SajuPreview } from "@/lib/ai-saju/preview-actions";
import type { AiSajuProduct } from "@/lib/ai-saju/product-detail";
import {
  isSajuStartProductSlug,
  SAJU_START_CHARACTERS,
} from "@/lib/ai-saju/start-products";
import { InputStep } from "./input-step";
import { PayStep } from "./pay-step";
import { PreviewStep } from "./preview-step";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

export type StartStep = "input" | "preview" | "pay";

export type AiSajuBirthForm = {
  productSlug: string;
  calendar: "solar" | "lunar";
  year: string;
  month: string;
  day: string;
  leapMonth: boolean;
  timeUnknown: boolean;
  hour: string;
  minute: string;
  gender: "female" | "male" | "";
  consent: boolean;
};

const steps = [
  { id: "input", label: "1 정보 입력" },
  { id: "preview", label: "2 무료 미리보기" },
  { id: "pay", label: "3 결과지 주문" },
] as const;

export function emptyBirthForm(productSlug: string): AiSajuBirthForm {
  return {
    productSlug,
    calendar: "solar",
    year: "",
    month: "",
    day: "",
    leapMonth: false,
    timeUnknown: false,
    hour: "",
    minute: "",
    gender: "",
    consent: false,
  };
}

function savedBirthForm(
  productSlug: string,
  saved: SavedBirth | null,
): AiSajuBirthForm | null {
  const draft = draftFromSaved(saved);
  if (!draft) return null;
  return {
    productSlug,
    ...draft,
    consent: false,
  };
}

function stepIndex(step: StartStep) {
  return steps.findIndex((item) => item.id === step);
}

function StepList({ step, canPay }: { step: StartStep; canPay: boolean }) {
  const current = stepIndex(step);
  const visibleSteps = canPay ? steps : steps.slice(0, 2);
  return (
    <ol
      aria-label="진행 단계"
      className={`grid flex-1 gap-1.5 text-fine font-bold text-muted ${canPay ? "grid-cols-3" : "grid-cols-2"}`}
    >
      {visibleSteps.map((item, index) => {
        const active = index === current;
        const done = index <= current;
        return (
          <li
            key={item.id}
            className={`flex flex-col gap-1.5 ${active ? "text-brand" : ""}`}
            aria-current={active ? "step" : undefined}
          >
            <span
              className={`h-1 rounded-full ${done ? "bg-brand" : "bg-border"}`}
            />
            {item.label}
          </li>
        );
      })}
    </ol>
  );
}

function ProductLine({
  product,
  characterName,
}: {
  product: AiSajuProduct;
  characterName: string;
}) {
  return (
    <div className="flex items-center gap-2.5">
      <CharacterAvatar
        characterKey={product.characterKey}
        characterName={characterName}
        size={40}
        sizes="(min-resolution: 3dppx) 21px, (min-resolution: 2dppx) 40px, 80px"
      />
      <p className="min-w-0 text-label font-extrabold wrap-anywhere">
        {product.displayName}{" "}
        <span className="font-semibold text-muted">· {characterName}</span>{" "}
        <AiBadge />
      </p>
    </div>
  );
}

function FlowHeader({
  title,
  backHref,
  backLabel,
  onBack,
}: {
  title: string;
  backHref?: string;
  backLabel?: string;
  onBack?: () => void;
}) {
  return (
    <header className="flex h-14 items-center gap-1 border-b border-border bg-surface px-2">
      {backHref ? (
        <Link
          href={backHref}
          aria-label={backLabel}
          className={`flex size-11 cursor-pointer items-center justify-center text-foreground ${focus}`}
        >
          <ChevronLeft size={24} aria-hidden="true" />
        </Link>
      ) : null}
      {onBack ? (
        <button
          type="button"
          onClick={onBack}
          aria-label={backLabel}
          className={`flex size-11 cursor-pointer items-center justify-center text-foreground ${focus}`}
        >
          <ChevronLeft size={24} aria-hidden="true" />
        </button>
      ) : null}
      <h1 className="text-subtitle">{title}</h1>
    </header>
  );
}

function previewEmailFields(birthForm: AiSajuBirthForm) {
  const fields: Record<string, string> = {
    productSlug: birthForm.productSlug,
    calendar: birthForm.calendar,
    year: birthForm.year,
    month: birthForm.month,
    day: birthForm.day,
    hour: birthForm.hour,
    minute: birthForm.minute,
    gender: birthForm.gender,
  };
  if (birthForm.leapMonth) fields.leapMonth = "on";
  if (birthForm.timeUnknown) fields.timeUnknown = "on";
  if (birthForm.consent) fields.consent = "on";
  return fields;
}

export function StartFlow({
  product,
  characterName,
  savedBirth = null,
  memberEmail = "",
}: {
  product: AiSajuProduct;
  characterName: string;
  savedBirth?: SavedBirth | null;
  memberEmail?: string;
}) {
  const seeded = savedBirthForm(product.slug, savedBirth);
  const [step, setStep] = useState<StartStep>("input");
  const [birthForm, setBirthForm] = useState<AiSajuBirthForm>(
    () => seeded ?? emptyBirthForm(product.slug),
  );
  const [preview, setPreview] = useState<SajuPreview | null>(null);
  const [checkoutBackBlocked, setCheckoutBackBlocked] = useState(false);
  const canPay =
    isSajuStartProductSlug(product.slug) &&
    SAJU_START_CHARACTERS[product.slug] === product.characterKey;
  const title =
    step === "input"
      ? "정보 입력"
      : step === "preview"
        ? "무료 미리보기"
        : "결과지 주문";

  return (
    <div data-ai-saju-start={product.slug}>
      <FlowHeader
        title={title}
        backHref={step === "input" ? "/ai-saju" : undefined}
        backLabel="뒤로"
        onBack={
          step === "preview"
            ? () => setStep("input")
            : step === "pay" && !checkoutBackBlocked
              ? () => setStep("preview")
              : undefined
        }
      />
      <div
        className={`flex flex-col gap-4 px-4 pt-4 pb-32 @3xl/app:px-6 desk:pb-4 ${step === "preview" ? "bg-saju-preview-background" : ""}`}
      >
        <div className="flex items-start gap-2">
          <StepList step={step} canPay={canPay} />
          {step === "preview" ? (
            <button
              type="button"
              onClick={() => setStep("input")}
              className={`shrink-0 cursor-pointer text-caption font-bold text-brand ${focus}`}
            >
              다시 입력
            </button>
          ) : null}
        </div>
        {step === "pay" ? null : (
          <ProductLine product={product} characterName={characterName} />
        )}
        {step === "input" ? (
          <InputStep
            birthForm={birthForm}
            canPay={canPay}
            prefilled={seeded !== null}
            onBirthForm={setBirthForm}
            onPreview={(next) => {
              setPreview(next);
              setStep("preview");
            }}
          />
        ) : null}
        {step === "preview" && preview ? (
          <PreviewStep
            product={product}
            characterName={characterName}
            preview={preview}
            onPay={canPay ? () => setStep("pay") : undefined}
            memberEmail={memberEmail}
            emailFields={previewEmailFields(birthForm)}
          />
        ) : null}
        {canPay && step === "pay" && preview ? (
          <PayStep
            product={product}
            characterName={characterName}
            birthForm={birthForm}
            preview={preview}
            onBack={() => setStep("preview")}
            onBackBlockedChange={setCheckoutBackBlocked}
          />
        ) : null}
      </div>
    </div>
  );
}
