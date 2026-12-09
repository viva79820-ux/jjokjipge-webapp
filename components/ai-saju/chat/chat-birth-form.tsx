"use client";

// 결과지 시작 화면과 같은 생년월일·시각·달력·성별 칸이다.
// 저장하는 값은 주문의 birth_input과 같은 SajuInput이고, 검증도 calculateSaju와
// sajuErrorMessage를 쓴다. 이름과 휴대폰은 받지 않는다.

import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { sajuErrorMessage } from "@/lib/ai-saju/order-rules";
import { calculateSaju } from "@/lib/saju/calculate";
import type { SajuError, SajuInput } from "@/lib/saju/types";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

const radioFocus =
  "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand";

const fieldClass =
  "h-13 w-full min-w-0 rounded-input border border-border bg-surface px-3.5 text-body text-foreground placeholder:text-muted disabled:bg-background";

const GENDER_REQUIRED = "성별을 골라 주세요.";

type BirthDraft = {
  calendar: "solar" | "lunar";
  year: string;
  month: string;
  day: string;
  leapMonth: boolean;
  timeUnknown: boolean;
  hour: string;
  minute: string;
  gender: "female" | "male" | "";
};

type FieldErrors = {
  gender?: string;
  date?: string;
  time?: string;
  input?: keyof BirthDraft;
};

function emptyDraft(): BirthDraft {
  return {
    calendar: "solar",
    year: "",
    month: "",
    day: "",
    leapMonth: false,
    timeUnknown: false,
    hour: "",
    minute: "",
    gender: "",
  };
}

function wholeNumber(value: string) {
  const text = value.trim();
  if (!/^-?\d+$/.test(text)) return null;
  const parsed = Number(text);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function birthInputFrom(
  draft: BirthDraft,
): { ok: true; value: SajuInput } | { ok: false; error: SajuError } {
  const year = wholeNumber(draft.year);
  const month = wholeNumber(draft.month);
  const day = wholeNumber(draft.day);
  const hour = wholeNumber(draft.hour);
  const minute = wholeNumber(draft.minute);
  const isLeapMonth = draft.calendar === "lunar" && draft.leapMonth;
  const result = calculateSaju({
    calendar: draft.calendar,
    year: year === null ? Number.NaN : year,
    month: month === null ? Number.NaN : month,
    day: day === null ? Number.NaN : day,
    isLeapMonth,
    hour: draft.timeUnknown ? null : hour === null ? Number.NaN : hour,
    minute: draft.timeUnknown ? null : minute === null ? Number.NaN : minute,
  });
  if (!result.ok) return result;
  return {
    ok: true,
    value: {
      calendar: draft.calendar,
      year: year as number,
      month: month as number,
      day: day as number,
      isLeapMonth,
      hour: draft.timeUnknown ? null : (hour as number),
      minute: draft.timeUnknown ? null : (minute as number),
    },
  };
}

function FieldError({ id, message }: { id?: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="text-caption text-error">
      {message}
    </p>
  );
}

export function ChatBirthForm({
  onSubmit,
  pending = false,
  error = null,
}: {
  onSubmit?: (
    gender: "female" | "male",
    birth: SajuInput,
  ) => void | Promise<void>;
  pending?: boolean;
  error?: string | null;
}) {
  const [draft, setDraft] = useState(emptyDraft);
  const [errors, setErrors] = useState<FieldErrors>({});
  const errorId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const closed = !onSubmit;
  const leapMonthVisible = draft.calendar === "lunar";

  useLayoutEffect(() => {
    if (!errors.input) return;
    const input = formRef.current?.querySelector<HTMLInputElement>(
      `input[name="${errors.input}"]`,
    );
    input?.focus({ preventScroll: true });
    input?.closest("fieldset")?.scrollIntoView({ block: "center" });
  }, [errors]);

  function update(patch: Partial<BirthDraft>) {
    setDraft((current) => {
      const next = { ...current, ...patch };
      if (next.calendar === "solar") next.leapMonth = false;
      return next;
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!onSubmit || pending) return;
    const nextErrors: FieldErrors = {};
    let invalidInput: keyof BirthDraft = "gender";
    const gender = draft.gender;
    const birth = birthInputFrom(draft);
    if (!birth.ok) {
      const field =
        birth.error === "invalid_time" || birth.error === "nonexistent_time"
          ? "time"
          : "date";
      nextErrors[field] = sajuErrorMessage(birth.error);
      if (field === "time") {
        const hour = wholeNumber(draft.hour);
        invalidInput = draft.timeUnknown
          ? "timeUnknown"
          : birth.error === "nonexistent_time" ||
              hour === null ||
              hour < 0 ||
              hour > 23
            ? "hour"
            : "minute";
      } else {
        const month = wholeNumber(draft.month);
        if (birth.error === "invalid_leap_month") {
          invalidInput = "leapMonth";
        } else if (
          birth.error === "out_of_range" ||
          wholeNumber(draft.year) === null
        ) {
          invalidInput = "year";
        } else {
          invalidInput =
            month === null || month < 1 || month > 12 ? "month" : "day";
        }
      }
    }
    if (gender !== "female" && gender !== "male") {
      nextErrors.gender = GENDER_REQUIRED;
    }
    if (!birth.ok || gender === "") {
      setErrors({ ...nextErrors, input: invalidInput });
      return;
    }
    setErrors(nextErrors);
    await onSubmit(gender, birth.value);
  }

  return (
    <form
      ref={formRef}
      autoComplete="off"
      className="flex flex-col gap-4"
      onSubmit={handleSubmit}
    >
      <h2 className="text-body font-extrabold">
        사주 정보를 먼저 입력해 주세요
      </h2>
      <div className="flex flex-col gap-5.5 rounded-card border border-border bg-surface px-4 py-5">
        <fieldset
          aria-describedby={errors.date ? `${errorId}-date` : undefined}
          className="m-0 min-w-0 flex flex-col gap-2.5 border-0 p-0"
        >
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
              const selected = draft.calendar === value;
              return (
                <label
                  key={value}
                  className={`relative flex h-11 cursor-pointer items-center justify-center rounded-full text-label ${radioFocus} ${selected ? "bg-brand font-bold text-on-brand" : "bg-transparent font-semibold text-brand-deep"}`}
                >
                  <input
                    type="radio"
                    name="calendar"
                    value={value}
                    checked={selected}
                    onChange={() => update({ calendar: value })}
                    className="sr-only"
                  />
                  {label}
                </label>
              );
            })}
          </div>
          <div className="grid grid-cols-[1.4fr_1fr_1fr] gap-2">
            <input
              className={fieldClass}
              name="year"
              inputMode="numeric"
              aria-label="년"
              placeholder="년"
              value={draft.year}
              onChange={(event) => update({ year: event.target.value })}
            />
            <input
              className={fieldClass}
              name="month"
              inputMode="numeric"
              aria-label="월"
              placeholder="월"
              value={draft.month}
              onChange={(event) => update({ month: event.target.value })}
            />
            <input
              className={fieldClass}
              name="day"
              inputMode="numeric"
              aria-label="일"
              placeholder="일"
              value={draft.day}
              onChange={(event) => update({ day: event.target.value })}
            />
          </div>
          {leapMonthVisible ? (
            <label className="flex h-11 items-center gap-2 rounded-input bg-brand-soft px-3 text-body font-bold text-brand-deep">
              <input
                type="checkbox"
                name="leapMonth"
                checked={draft.leapMonth}
                onChange={(event) =>
                  update({ leapMonth: event.target.checked })
                }
                className="size-5 accent-brand"
              />
              윤달
            </label>
          ) : (
            <p className="text-caption text-muted">
              음력을 고르면 ‘윤달’ 선택이 나타나요.
            </p>
          )}
          <FieldError id={`${errorId}-date`} message={errors.date} />
        </fieldset>
        <fieldset
          aria-describedby={errors.time ? `${errorId}-time` : undefined}
          className="m-0 min-w-0 flex flex-col gap-2.5 border-0 p-0"
        >
          <legend className="p-0 text-label font-bold">태어난 시간</legend>
          <div
            className={`grid grid-cols-2 gap-2 ${draft.timeUnknown ? "opacity-45" : ""}`}
          >
            <input
              className={fieldClass}
              name="hour"
              inputMode="numeric"
              aria-label="시"
              placeholder="시"
              value={draft.hour}
              disabled={draft.timeUnknown}
              onChange={(event) => update({ hour: event.target.value })}
            />
            <input
              className={fieldClass}
              name="minute"
              inputMode="numeric"
              aria-label="분"
              placeholder="분"
              value={draft.minute}
              disabled={draft.timeUnknown}
              onChange={(event) => update({ minute: event.target.value })}
            />
          </div>
          <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-input bg-brand-soft px-3 py-2 text-body font-bold text-brand-deep">
            <input
              type="checkbox"
              name="timeUnknown"
              checked={draft.timeUnknown}
              onChange={(event) =>
                update({ timeUnknown: event.target.checked })
              }
              className="size-5 shrink-0 accent-brand"
            />
            태어난 시간을 몰라요
          </label>
          <p className="text-caption text-muted">
            시간을 모르면 시주를 빼고 풀이해요.
          </p>
          <FieldError id={`${errorId}-time`} message={errors.time} />
        </fieldset>
        <fieldset
          aria-describedby={errors.gender ? `${errorId}-gender` : undefined}
          className="m-0 min-w-0 border-0 p-0"
        >
          <legend className="p-0 text-label font-bold">성별</legend>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["female", "여성"],
                ["male", "남성"],
              ] as const
            ).map(([value, label]) => {
              const selected = draft.gender === value;
              return (
                <label
                  key={value}
                  className={`relative flex h-12 cursor-pointer items-center justify-center rounded-input text-body ${radioFocus} ${selected ? "border-2 border-brand bg-brand-soft font-extrabold text-brand-deep" : "border border-border bg-surface font-semibold text-muted"}`}
                >
                  <input
                    type="radio"
                    name="gender"
                    value={value}
                    checked={selected}
                    onChange={() => update({ gender: value })}
                    className="sr-only"
                  />
                  {label}
                </label>
              );
            })}
          </div>
          <FieldError id={`${errorId}-gender`} message={errors.gender} />
        </fieldset>
      </div>
      <div className="space-y-2 text-caption text-muted">
        <p>
          입력한 사주는 이 대화방에서만 쓰고, 마지막 이용 후 1년 뒤에 삭제돼요.
        </p>
        <p>
          질문과 이 방의 최근 대화, 사주 명식·성별·나이대는 답변을 만들기 위해
          AI 업체(OpenAI, 미국)로 보내요. 생년월일 원문은 보내지 않지만, 질문에
          직접 적은 내용은 그대로 전달돼요.
        </p>
        <Link
          href="/privacy"
          className={`inline-flex min-h-11 cursor-pointer items-center font-bold text-brand underline underline-offset-2 ${focus}`}
        >
          개인정보 처리방침
        </Link>
      </div>
      <FieldError message={error ?? undefined} />
      <Button
        type="submit"
        disabled={closed || pending}
        className="h-13 w-full disabled:cursor-not-allowed disabled:bg-border disabled:text-muted disabled:opacity-100"
      >
        {closed ? "대화 준비 중" : "이 사주로 대화하기"}
      </Button>
    </form>
  );
}
