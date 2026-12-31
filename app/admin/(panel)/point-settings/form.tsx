"use client";

import { useActionState, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import {
  updatePointSettings,
  type PointSettingsActionState,
} from "@/lib/admin/point-settings-actions";
import {
  changedPointSettings,
  formatChargedPoints,
  formatPointSetting,
  parsePointSettingInput,
  pointSettingFields,
  readPointSettings,
  type PointSettingField,
  type PointSettingKey,
  type PointSettings,
} from "@/lib/admin/point-settings";

const idle: PointSettingsActionState = { status: "idle", message: "" };
const disabledStyle = "disabled:cursor-not-allowed disabled:opacity-60";

export function PointSettingsForm({
  initial,
  enabled,
}: {
  initial: PointSettings;
  enabled: boolean;
}) {
  const [baseline, setBaseline] = useState(initial);
  const [edits, setEdits] = useState<Partial<Record<PointSettingKey, string>>>(
    {},
  );
  const [review, setReview] = useState<PointSettings | null>(null);
  const formId = useId();
  const reviewButtonId = useId();
  const [result, save, pending] = useActionState(
    async (_previous: PointSettingsActionState, form: FormData) => {
      const state = await updatePointSettings(form);
      setReview(null);
      if (state.status === "saved") {
        setBaseline(state.settings);
        setEdits({});
      }
      return state;
    },
    idle,
  );

  const draft = readPointSettings(
    Object.fromEntries(
      pointSettingFields.map(({ key, max }) => [
        key,
        parsePointSettingInput(edits[key] ?? String(baseline[key]), max),
      ]),
    ),
  );
  const dirty =
    draft !== null && changedPointSettings(baseline, draft).length > 0;
  const blocked = result.status === "reload" || result.status === "denied";
  const editingDisabled = !enabled || pending || blocked;

  function renderField(field: PointSettingField) {
    const { key } = field;
    return (
      <PointSettingInput
        key={key}
        field={field}
        value={edits[key] ?? String(baseline[key])}
        onChange={(value) =>
          setEdits((current) => ({ ...current, [key]: value }))
        }
      />
    );
  }

  return (
    <div className="space-y-3">
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (draft && dirty && !editingDisabled) setReview(draft);
        }}
      >
        <fieldset
          disabled={editingDisabled}
          className="grid min-w-0 items-start gap-3 desk:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
        >
          <section
            aria-labelledby="point-rewards"
            className="min-w-0 space-y-3 rounded-card border border-border bg-surface p-4"
          >
            <h2 id="point-rewards" className="text-title font-bold">
              무료 지급
            </h2>
            <p className="text-caption text-muted">
              0으로 두면 지급하지 않습니다.
            </p>
            {pointSettingFields
              .filter(({ charge }) => charge === null)
              .map(renderField)}
          </section>
          <section
            aria-labelledby="point-bonuses"
            className="min-w-0 space-y-3 rounded-card border border-border bg-surface p-4"
          >
            <h2 id="point-bonuses" className="text-title font-bold">
              충전 보너스
            </h2>
            <p className="text-caption text-muted">
              보너스 비율에 따른 충전 후 적립 포인트입니다.
            </p>
            {pointSettingFields
              .filter(({ charge }) => charge !== null)
              .map(renderField)}
          </section>
        </fieldset>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            id={reviewButtonId}
            type="submit"
            disabled={!dirty || editingDisabled}
            className={disabledStyle}
          >
            변경 내용 확인
          </Button>
          {draft && !dirty && result.status === "idle" && (
            <p className="text-caption text-muted">바뀐 값이 없습니다.</p>
          )}
        </div>
      </form>

      {result.message && (
        <p
          role={result.status === "saved" ? "status" : "alert"}
          className={
            result.status === "saved"
              ? "text-body text-brand-deep"
              : "text-body text-error"
          }
        >
          {result.message}
        </p>
      )}
      {blocked && (
        <Button
          type="button"
          variant="secondary"
          onClick={() => window.location.reload()}
        >
          새로고침
        </Button>
      )}

      {enabled && review && (
        <Modal
          title="포인트 설정 변경 확인"
          busy={pending}
          onClose={() => setReview(null)}
          restoreFocusId={reviewButtonId}
          footer={
            <>
              <Button
                type="button"
                variant="secondary"
                disabled={pending}
                onClick={() => setReview(null)}
                className={disabledStyle}
              >
                돌아가기
              </Button>
              <Button
                type="submit"
                form={formId}
                disabled={pending}
                className={disabledStyle}
              >
                {pending ? "저장 중" : "확인하고 저장"}
              </Button>
            </>
          }
        >
          <form id={formId} action={save}>
            {pointSettingFields.map(({ key }) => (
              <div key={key} hidden>
                <input
                  type="hidden"
                  name={`original_${key}`}
                  value={baseline[key]}
                />
                <input type="hidden" name={key} value={review[key]} />
              </div>
            ))}
            <ul className="space-y-2 text-body">
              {changedPointSettings(baseline, review).map((field) => (
                <li key={field.key}>
                  <p className="font-bold">{field.label}</p>
                  <p className="text-muted">
                    {formatPointSetting(field, baseline[field.key])} →{" "}
                    {formatPointSetting(field, review[field.key])}
                  </p>
                </li>
              ))}
            </ul>
          </form>
        </Modal>
      )}
    </div>
  );
}

function PointSettingInput({
  field,
  value,
  onChange,
}: {
  field: PointSettingField;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const amount = parsePointSettingInput(value, field.max);
  const range = `0~${field.max.toLocaleString("ko-KR")} 사이의 정수`;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] items-center gap-x-3 border-t border-border pt-3">
      <div>
        <label htmlFor={id} className="text-label font-semibold">
          {field.label}
        </label>
        {field.charge !== null && amount !== null && (
          <output
            htmlFor={id}
            className="block text-caption font-semibold text-brand-deep"
          >
            적립 {formatChargedPoints(field.charge, amount)}
          </output>
        )}
      </div>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        required
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={amount === null || undefined}
        aria-describedby={`${id}-hint`}
        className="min-h-11 w-full min-w-0 rounded-input border border-border bg-surface px-2 text-right text-body tabular-nums aria-invalid:border-error focus-visible:outline-2 focus-visible:outline-brand"
      />
      <p
        id={`${id}-hint`}
        className={`col-span-2 text-caption ${amount === null ? "text-error" : "text-muted"}`}
      >
        {amount === null
          ? `${range}를 입력해 주세요.`
          : `${range}${field.charge === null ? "" : "(%)"}`}
      </p>
    </div>
  );
}
