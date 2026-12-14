"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  sendSajuPreviewEmail,
  sendSajuReportEmail,
  type SajuEmailFormState,
} from "@/lib/ai-saju/email-actions";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

const fieldClass = `h-13 w-full min-w-0 rounded-input border border-border bg-surface px-3.5 text-body text-foreground disabled:bg-background ${focus}`;

const reportConsent =
  "결과지 안내를 받기 위해 이메일 주소를 이용하는 데 동의해요. 주소 원문은 발송 뒤 저장하지 않아요.";
const previewConsent =
  "무료 풀이를 받기 위해 이메일 주소를 이용하는 데 동의해요. 주소 원문은 발송 뒤 저장하지 않아요.";

function EmailRequestForm({
  action,
  triggerLabel,
  consentLabel,
  defaultEmail,
  hiddenFields,
  fieldId,
}: {
  action: (
    previous: SajuEmailFormState | null,
    form: FormData,
  ) => Promise<SajuEmailFormState>;
  triggerLabel: string;
  consentLabel: string;
  defaultEmail: string;
  hiddenFields: Record<string, string>;
  fieldId: string;
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState(action, null);
  const panelId = `${fieldId}-panel`;

  return (
    <div className="flex flex-col gap-3">
      <Button
        type="button"
        variant="secondary"
        className="w-full disabled:cursor-not-allowed disabled:opacity-60"
        aria-expanded={open}
        aria-controls={panelId}
        disabled={pending}
        onClick={() => setOpen(true)}
      >
        <span className="min-w-0 text-center wrap-anywhere break-keep">
          {triggerLabel}
        </span>
      </Button>
      {open ? (
        <form
          id={panelId}
          action={formAction}
          className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4"
        >
          {Object.entries(hiddenFields).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <div className="flex flex-col gap-2">
            <label htmlFor={fieldId} className="text-label font-bold">
              이메일
            </label>
            <input
              id={fieldId}
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={254}
              required
              defaultValue={defaultEmail}
              disabled={pending}
              className={fieldClass}
            />
          </div>
          <label className="flex min-h-11 items-start gap-2 text-caption font-bold break-keep">
            <input
              type="checkbox"
              name="emailConsent"
              value="on"
              required
              disabled={pending}
              className={`mt-0.5 size-5 shrink-0 accent-brand ${focus}`}
            />
            <span>{consentLabel}</span>
          </label>
          <Button
            type="submit"
            disabled={pending}
            aria-busy={pending}
            className="w-full disabled:cursor-not-allowed disabled:opacity-60"
          >
            보내기
          </Button>
          {state ? (
            <p
              role="status"
              className={`text-caption font-bold break-keep ${state.ok ? "text-brand-deep" : "text-error"}`}
            >
              {state.message}
            </p>
          ) : null}
        </form>
      ) : null}
    </div>
  );
}

export function ReportEmailRequest({
  orderId,
  defaultEmail = "",
}: {
  orderId: string;
  defaultEmail?: string;
}) {
  return (
    <EmailRequestForm
      action={sendSajuReportEmail}
      triggerLabel="이메일로 결과지 받기"
      consentLabel={reportConsent}
      defaultEmail={defaultEmail}
      hiddenFields={{ orderId }}
      fieldId="saju-report-email"
    />
  );
}

export function PreviewEmailRequest({
  defaultEmail = "",
  hiddenFields,
}: {
  defaultEmail?: string;
  hiddenFields: Record<string, string>;
}) {
  return (
    <EmailRequestForm
      action={sendSajuPreviewEmail}
      triggerLabel="무료 풀이 이메일로 받기"
      consentLabel={previewConsent}
      defaultEmail={defaultEmail}
      hiddenFields={hiddenFields}
      fieldId="saju-preview-email"
    />
  );
}
