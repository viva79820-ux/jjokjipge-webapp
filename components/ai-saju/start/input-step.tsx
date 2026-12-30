"use client";

import {
  useActionState,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  type FocusEvent,
} from "react";
import {
  birthDays,
  birthHours,
  birthMinutes,
  birthYears,
  clampBirthDraft,
} from "@/components/ai-saju/birth-date-fields";
import { BirthSelect } from "@/components/ai-saju/birth-select";
import { Button } from "@/components/ui/button";
import {
  previewSaju,
  type PreviewState,
  type SajuPreview,
} from "@/lib/ai-saju/preview-actions";
import type { AiSajuBirthForm } from "./start-flow";

const actionBarClass =
  "fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] left-1/2 z-20 w-full max-w-app -translate-x-1/2 border-t border-border bg-surface px-4 pt-3 pb-3 pc:max-w-pc @3xl/app:px-6 desk:sticky! desk:bottom-0! desk:left-auto desk:right-auto desk:z-10 desk:mt-2 desk:-mx-4 desk:w-auto desk:max-w-none desk:translate-none!";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

const radioLabelFocus =
  "scroll-mb-12 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand";

const checkboxClass = `size-5 accent-brand ${focus}`;

function revealFocusedRadio({ currentTarget }: FocusEvent<HTMLInputElement>) {
  if (currentTarget.matches(":focus-visible")) {
    currentTarget.labels?.[0]?.scrollIntoView({ block: "nearest" });
  }
}

export function showsLeapMonth(calendar: "solar" | "lunar") {
  return calendar === "lunar";
}

function textValue(form: FormData, key: string) {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export function birthFormFrom(
  form: FormData,
  current: AiSajuBirthForm,
): AiSajuBirthForm {
  const calendar = textValue(form, "calendar") === "lunar" ? "lunar" : "solar";
  const genderValue = textValue(form, "gender");
  const gender =
    genderValue === "female" || genderValue === "male" ? genderValue : "";
  const hour = form.get("hour");
  const minute = form.get("minute");
  return {
    productSlug: textValue(form, "productSlug") || current.productSlug,
    calendar,
    year: textValue(form, "year"),
    month: textValue(form, "month"),
    day: textValue(form, "day"),
    leapMonth: showsLeapMonth(calendar) && form.get("leapMonth") !== null,
    timeUnknown: form.get("timeUnknown") !== null,
    hour: typeof hour === "string" ? hour.trim() : current.hour,
    minute: typeof minute === "string" ? minute.trim() : current.minute,
    gender,
    consent: form.get("consent") !== null,
  };
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-caption text-error">
      {message}
    </p>
  );
}

export function InputStep({
  birthForm,
  canPay,
  prefilled = false,
  onBirthForm,
  onPreview,
}: {
  birthForm: AiSajuBirthForm;
  canPay: boolean;
  prefilled?: boolean;
  onBirthForm: (value: AiSajuBirthForm) => void;
  onPreview: (preview: SajuPreview) => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const syncInitialInputs = useEffectEvent(() => {
    const form = formRef.current;
    if (form) onBirthForm(birthFormFrom(new FormData(form), birthForm));
  });

  useLayoutEffect(() => {
    // The browser can update native inputs before React attaches onChange.
    syncInitialInputs();
  }, []);

  const [state, action, pending] = useActionState(
    async (previous: PreviewState | null, form: FormData) => {
      onBirthForm(birthFormFrom(form, birthForm));
      const result = await previewSaju(previous, form);
      if (result.ok) onPreview(result.preview);
      return result;
    },
    null,
  );
  const errors = state && !state.ok ? state.errors : {};
  const leapMonthVisible = showsLeapMonth(birthForm.calendar);

  function update(patch: Partial<AiSajuBirthForm>) {
    onBirthForm(clampBirthDraft({ ...birthForm, ...patch }));
  }

  const years = birthYears(new Date());
  const days = birthDays(birthForm.calendar, birthForm.year, birthForm.month);

  return (
    <>
      <div>
        <h2 className="text-display font-extrabold">태어난 날을 알려 주세요</h2>
        <p className="mt-1 text-label font-normal text-muted">
          무료 풀이에 필요한 것만 받아요.
          {canPay ? " 이름과 연락처는 결제할 때 받아요." : null}
        </p>
        {prefilled ? (
          <p className="mt-2 text-caption font-bold text-brand-deep">
            지난번 정보로 채웠어요
          </p>
        ) : null}
      </div>
      <form
        ref={formRef}
        action={action}
        autoComplete="off"
        className="flex flex-col gap-4.5"
      >
        <input type="hidden" name="productSlug" value={birthForm.productSlug} />
        <FieldError message={errors.productSlug} />
        <div className="flex flex-col gap-5.5 rounded-card border border-border bg-surface px-4 py-5">
          <fieldset className="m-0 flex flex-col gap-2.5 border-0 p-0">
            <legend className="p-0 text-label font-bold">생년월일</legend>
            <div
              role="group"
              aria-label="달력"
              className="grid grid-cols-2 rounded-full bg-brand-soft p-1"
            >
              {(
                [
                  ["solar", "양력"],
                  ["lunar", "음력"],
                ] as const
              ).map(([value, label]) => {
                const selected = birthForm.calendar === value;
                return (
                  <label
                    key={value}
                    className={`flex h-11 cursor-pointer items-center justify-center rounded-full text-label ${radioLabelFocus} ${selected ? "bg-brand font-bold text-on-brand" : "bg-transparent font-semibold text-brand-deep"}`}
                  >
                    <input
                      type="radio"
                      name="calendar"
                      value={value}
                      checked={selected}
                      onChange={() => update({ calendar: value })}
                      onFocus={revealFocusedRadio}
                      className="sr-only"
                    />
                    {label}
                  </label>
                );
              })}
            </div>
            <div className="grid grid-cols-[1.4fr_1fr_1fr] gap-2">
              <BirthSelect
                name="year"
                label="년"
                value={birthForm.year}
                options={years}
                onChange={(year) => update({ year })}
              />
              <BirthSelect
                name="month"
                label="월"
                value={birthForm.month}
                options={[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]}
                onChange={(month) => update({ month })}
              />
              <BirthSelect
                name="day"
                label="일"
                value={birthForm.day}
                options={days}
                onChange={(day) => update({ day })}
              />
            </div>
            {leapMonthVisible ? (
              <label className="flex h-11 items-center gap-2 rounded-input bg-brand-soft px-3 text-body font-bold text-brand-deep">
                <input
                  type="checkbox"
                  name="leapMonth"
                  checked={birthForm.leapMonth}
                  onChange={(event) =>
                    update({ leapMonth: event.target.checked })
                  }
                  className={checkboxClass}
                />
                윤달
              </label>
            ) : (
              <p className="text-caption text-muted">
                음력을 고르면 ‘윤달’ 선택이 나타나요.
              </p>
            )}
          </fieldset>
          <fieldset className="m-0 flex flex-col gap-2.5 border-0 p-0">
            <legend className="p-0 text-label font-bold">태어난 시간</legend>
            <div
              className={`grid grid-cols-2 gap-2 ${birthForm.timeUnknown ? "opacity-45" : ""}`}
            >
              <BirthSelect
                name="hour"
                label="시"
                value={birthForm.hour}
                options={birthHours}
                disabled={birthForm.timeUnknown}
                onChange={(hour) => update({ hour })}
              />
              <BirthSelect
                name="minute"
                label="분"
                value={birthForm.minute}
                options={birthMinutes}
                disabled={birthForm.timeUnknown}
                onChange={(minute) => update({ minute })}
              />
            </div>
            <label className="flex h-11 items-center gap-2 rounded-input bg-brand-soft px-3 text-body font-bold text-brand-deep">
              <input
                type="checkbox"
                name="timeUnknown"
                checked={birthForm.timeUnknown}
                onChange={(event) =>
                  update({ timeUnknown: event.target.checked })
                }
                className={checkboxClass}
              />
              태어난 시간을 몰라요
            </label>
            <p className="text-caption text-muted">
              시간을 모르면 시주를 빼고 풀이해요.
            </p>
            <FieldError message={errors.birth} />
          </fieldset>
          <fieldset className="m-0 border-0 p-0">
            <legend className="p-0 text-label font-bold">성별</legend>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["female", "여성"],
                  ["male", "남성"],
                ] as const
              ).map(([value, label]) => {
                const selected = birthForm.gender === value;
                return (
                  <label
                    key={value}
                    className={`flex h-12 cursor-pointer items-center justify-center rounded-input text-body ${radioLabelFocus} ${selected ? "border-2 border-brand bg-brand-soft font-extrabold text-brand-deep" : "border border-border bg-surface font-semibold text-muted"}`}
                  >
                    <input
                      type="radio"
                      name="gender"
                      value={value}
                      checked={selected}
                      onChange={() => update({ gender: value })}
                      onFocus={revealFocusedRadio}
                      className="sr-only"
                    />
                    {label}
                  </label>
                );
              })}
            </div>
            <FieldError message={errors.gender} />
          </fieldset>
        </div>
        <section className="flex flex-col gap-2.5 rounded-card border border-border bg-surface p-4">
          <label className="flex min-h-11 items-center gap-2 text-body font-extrabold">
            <input
              type="checkbox"
              name="consent"
              checked={birthForm.consent}
              onChange={(event) => update({ consent: event.target.checked })}
              className={checkboxClass}
            />
            (필수) 개인정보 수집·이용 동의
          </label>
          <dl className="grid grid-cols-[44px_1fr] gap-x-2 gap-y-1.5 text-caption">
            <dt className="font-bold">항목</dt>
            <dd>생년월일, 양력·음력, 태어난 시간, 성별</dd>
            <dt className="font-bold">목적</dt>
            <dd>사주 계산과 무료 풀이</dd>
            <dt className="font-bold">보관</dt>
            <dd>
              {canPay
                ? "결과지를 주문하기 전에는 입력한 정보를 저장하지 않아요"
                : "무료 풀이에 입력한 정보는 저장하지 않아요."}
            </dd>
          </dl>
          <p className="text-caption text-muted">
            동의하지 않을 수 있어요. 다만 동의하지 않으면 무료 풀이를 볼 수
            없어요.
          </p>
          <FieldError message={errors.consent} />
        </section>
        <div data-ai-saju-bottom-bar="input" className={actionBarClass}>
          <Button
            type="submit"
            disabled={pending}
            className="h-13 w-full disabled:opacity-60"
          >
            {prefilled ? "바로 시작" : "무료 풀이 보기"}
          </Button>
        </div>
      </form>
    </>
  );
}
