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

const consentLabel = "[필수] 이메일 발송을 위한 개인정보 수집·이용에 동의해요";
const reportPurpose = "요청하신 결과지 안내 메일 발송";
const previewPurpose = "요청하신 무료 풀이 메일 발송";
const consentItems = "항목: 이메일 주소";
const consentRetention =
  "보유 기간: 발송 뒤 바로 파기. 남용 방지를 위해 복원할 수 없게 바꾼 값만 24시간 보관";
const consentChoice =
  "동의하지 않으면 메일은 받을 수 없지만, 화면에서는 그대로 볼 수 있어요.";

function EmailRequestForm({
  action,
  triggerLabel,
  purpose,
  defaultEmail,
  hiddenFields,
  fieldId,
}: {
  action: (
    previous: SajuEmailFormState | null,
    form: FormData,
  ) => Promise<SajuEmailFormState>;
  triggerLabel: string;
  purpose: string;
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
          <p className="text-caption text-muted break-keep">
            목적: {purpose}
            <br />
            {consentItems}
            <br />
            {consentRetention}
            <br />
            {consentChoice}
          </p>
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
      purpose={reportPurpose}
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
      purpose={previewPurpose}
      defaultEmail={defaultEmail}
      hiddenFields={hiddenFields}
      fieldId="saju-preview-email"
    />
  );
}
