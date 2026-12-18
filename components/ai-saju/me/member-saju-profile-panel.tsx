"use client";

import {
  useActionState,
  useState,
  useTransition,
  type FocusEvent,
} from "react";
import { useRouter } from "next/navigation";
import {
  birthDays,
  birthHours,
  birthMinutes,
  birthYears,
  clampBirthDraft,
  draftFromSaved,
  savedBirthLabel,
  type BirthDraftFields,
  type SavedBirth,
} from "@/components/ai-saju/birth-date-fields";
import { BirthSelect } from "@/components/ai-saju/birth-select";
import {
  deleteMemberSajuProfile,
  saveMemberSajuProfile,
  type SaveMemberSajuProfileState,
} from "@/lib/ai-saju/member-saju-profile-actions";
import { Button } from "@/components/ui/button";

const consentLines = [
  "(선택) AI 사주 입력 정보 저장",
  "· 저장 항목: 성별, 생년월일(양력·음력, 윤달 여부), 태어난 시각(모르면 저장하지 않음)",
  "· 목적: AI 사주 결과지·대화 상담의 입력 칸을 채우기",
  "· 보관 기간: 직접 지우거나 회원 탈퇴할 때까지",
  "동의하지 않아도 AI 사주를 이용할 수 있으며, 그때는 매번 직접 입력합니다.",
] as const;

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

const radioLabelFocus =
  "scroll-mb-12 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand";

const checkboxClass = `mt-0.5 size-5 shrink-0 accent-brand ${focus}`;

function revealFocusedRadio({ currentTarget }: FocusEvent<HTMLInputElement>) {
  if (currentTarget.matches(":focus-visible")) {
    currentTarget.labels?.[0]?.scrollIntoView({ block: "nearest" });
  }
}

function emptyDraft(): BirthDraftFields {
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

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-caption text-error">
      {message}
    </p>
  );
}

function ProfileForm({
  initial,
  errors,
  pending,
  action,
  onCancel,
}: {
  initial: SavedBirth | null;
  errors: SaveMemberSajuProfileState extends infer State
    ? State extends { ok: false; errors: infer Errors }
      ? Errors
      : never
    : never;
  pending: boolean;
  action: (form: FormData) => void;
  onCancel: (() => void) | null;
}) {
  const [draft, setDraft] = useState(
    () => draftFromSaved(initial) ?? emptyDraft(),
  );
  const [consent, setConsent] = useState(false);
  const years = birthYears(new Date());
  const days = birthDays(draft.calendar, draft.year, draft.month);
  const leapMonthVisible = draft.calendar === "lunar";

  function update(patch: Partial<BirthDraftFields>) {
    setDraft((current) => clampBirthDraft({ ...current, ...patch }));
  }

  return (
    <form action={action} autoComplete="off" className="flex flex-col gap-4">
      <FieldError message={"form" in errors ? errors.form : undefined} />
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
            const selected = draft.calendar === value;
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
                  disabled={pending}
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
            value={draft.year}
            options={years}
            disabled={pending}
            onChange={(year) => update({ year })}
          />
          <BirthSelect
            name="month"
            label="월"
            value={draft.month}
            options={[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]}
            disabled={pending}
            onChange={(month) => update({ month })}
          />
          <BirthSelect
            name="day"
            label="일"
            value={draft.day}
            options={days}
            disabled={pending}
            onChange={(day) => update({ day })}
          />
        </div>
        {leapMonthVisible ? (
          <label className="flex h-11 cursor-pointer items-center gap-2 rounded-input bg-brand-soft px-3 text-body font-bold text-brand-deep">
            <input
              type="checkbox"
              name="leapMonth"
              checked={draft.leapMonth}
              disabled={pending}
              onChange={(event) => update({ leapMonth: event.target.checked })}
              className={checkboxClass}
            />
            윤달
          </label>
        ) : (
          <p className="text-caption text-muted">
            음력을 고르면 ‘윤달’ 선택이 나타나요.
          </p>
        )}
        <FieldError message={"birth" in errors ? errors.birth : undefined} />
      </fieldset>
      <fieldset className="m-0 flex flex-col gap-2.5 border-0 p-0">
        <legend className="p-0 text-label font-bold">태어난 시간</legend>
        <div
          className={`grid grid-cols-2 gap-2 ${draft.timeUnknown ? "opacity-45" : ""}`}
        >
          <BirthSelect
            name="hour"
            label="시"
            value={draft.hour}
            options={birthHours}
            disabled={pending || draft.timeUnknown}
            onChange={(hour) => update({ hour })}
          />
          <BirthSelect
            name="minute"
            label="분"
            value={draft.minute}
            options={birthMinutes}
            disabled={pending || draft.timeUnknown}
            onChange={(minute) => update({ minute })}
          />
        </div>
        <label className="flex h-11 cursor-pointer items-center gap-2 rounded-input bg-brand-soft px-3 text-body font-bold text-brand-deep">
          <input
            type="checkbox"
            name="timeUnknown"
            checked={draft.timeUnknown}
            disabled={pending}
            onChange={(event) => update({ timeUnknown: event.target.checked })}
            className={checkboxClass}
          />
          태어난 시간을 몰라요
        </label>
        <p className="text-caption text-muted">
          시간을 모르면 시주를 빼고 풀이해요.
        </p>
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
            const selected = draft.gender === value;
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
                  disabled={pending}
                  onChange={() => update({ gender: value })}
                  onFocus={revealFocusedRadio}
                  className="sr-only"
                />
                {label}
              </label>
            );
          })}
        </div>
        <FieldError message={"gender" in errors ? errors.gender : undefined} />
      </fieldset>
      <div className="flex flex-col gap-2 border-t border-border pt-3">
        <label className="flex min-h-11 cursor-pointer items-start gap-2 py-2 text-body font-bold">
          <input
            type="checkbox"
            name="consent"
            checked={consent}
            disabled={pending}
            onChange={(event) => setConsent(event.target.checked)}
            className={checkboxClass}
          />
          <span>{consentLines[0]}</span>
        </label>
        <div className="flex flex-col gap-1 text-caption text-foreground">
          <p>{consentLines[1]}</p>
          <p>{consentLines[2]}</p>
          <p>{consentLines[3]}</p>
        </div>
        <p className="text-caption text-muted">{consentLines[4]}</p>
        <FieldError
          message={"consent" in errors ? errors.consent : undefined}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          disabled={pending}
          aria-busy={pending}
          className="disabled:opacity-60"
        >
          저장
        </Button>
        {onCancel ? (
          <Button
            type="button"
            variant="secondary"
            disabled={pending}
            onClick={onCancel}
          >
            취소
          </Button>
        ) : null}
      </div>
    </form>
  );
}

export function MemberSajuProfilePanel({
  initialProfile,
}: {
  initialProfile: SavedBirth | null;
}) {
  const router = useRouter();
  const [profile, setProfile] = useState(initialProfile);
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleteMessage, setDeleteMessage] = useState<string | null>(null);
  const [deletePending, startDelete] = useTransition();
  const [state, formAction, pending] = useActionState(
    async (previous: SaveMemberSajuProfileState | null, form: FormData) => {
      const result = await saveMemberSajuProfile(previous, form);
      if (result.ok) {
        setProfile(result.profile);
        setEditing(false);
        setConfirming(false);
        setDeleteMessage(null);
        router.refresh();
      }
      return result;
    },
    null,
  );
  const errors = state && !state.ok ? state.errors : {};
  const showForm = !profile || editing;

  function remove() {
    startDelete(async () => {
      const result = await deleteMemberSajuProfile();
      if (!result.ok) {
        setDeleteMessage(result.message);
        return;
      }
      setProfile(null);
      setEditing(false);
      setConfirming(false);
      setDeleteMessage(null);
      router.refresh();
    });
  }

  return (
    <section
      data-member-saju-profile=""
      aria-label="내 사주 정보"
      className="flex flex-col gap-3 rounded-card border border-border bg-surface px-4 py-4"
    >
      <h2 className="text-subtitle">내 사주 정보</h2>
      {showForm ? (
        <ProfileForm
          key={profile ? "edit" : "new"}
          initial={profile}
          errors={errors}
          pending={pending}
          action={formAction}
          onCancel={profile ? () => setEditing(false) : null}
        />
      ) : (
        <>
          <p className="text-body">{savedBirthLabel(profile)}</p>
          {confirming ? (
            <div
              role="group"
              aria-label="사주 정보 삭제 확인"
              className="flex flex-col gap-2"
            >
              <p className="text-body">저장한 사주 정보를 지울까요?</p>
              {deleteMessage ? (
                <p role="alert" className="text-label text-error">
                  {deleteMessage}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  disabled={deletePending}
                  aria-busy={deletePending}
                  onClick={remove}
                >
                  지우기
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={deletePending}
                  onClick={() => setConfirming(false)}
                >
                  취소
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setConfirming(false);
                  setEditing(true);
                }}
              >
                고치기
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setDeleteMessage(null);
                  setConfirming(true);
                }}
              >
                지우기
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
