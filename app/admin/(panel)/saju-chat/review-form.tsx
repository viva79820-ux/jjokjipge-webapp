"use client";

import {
  startTransition,
  useActionState,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Button } from "@/components/ui/button";

type ActionState = { success: boolean; message: string; voided?: boolean };
type Review = {
  facts: [label: string, value: string][];
  confirm: string;
};

export const refundFieldClass =
  "block min-h-11 w-full min-w-0 max-w-full rounded-input border border-border bg-surface px-2";

export function ReviewForm({
  action,
  review,
  label,
  secondary = false,
  children,
}: {
  action: (state: ActionState, data: FormData) => Promise<ActionState>;
  review: (data: FormData) => Review;
  label: string;
  secondary?: boolean;
  children?: ReactNode;
}) {
  const [state, dispatch, pending] = useActionState(action, {
    success: false,
    message: "",
  });
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [snapshot, setSnapshot] = useState<
    (Review & { data: FormData }) | null
  >(null);

  return (
    <>
      <form
        className="min-w-0 space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          setSnapshot({ ...review(data), data });
          dialog.current?.showModal();
        }}
      >
        {children}
        <Button
          type="submit"
          variant={secondary ? "secondary" : "primary"}
          className="max-w-full py-1.5 wrap-anywhere"
          disabled={pending}
        >
          {pending ? "처리 중" : label}
        </Button>
        {state.message && (
          <p
            role={state.success ? "status" : "alert"}
            className={
              state.success
                ? "text-label text-brand-deep"
                : "text-label text-error"
            }
          >
            {state.message}
          </p>
        )}
      </form>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="m-auto max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-[32rem] overflow-auto rounded-card border border-border bg-surface p-3 text-foreground backdrop:bg-foreground/60"
      >
        <h3 id={titleId} className="text-subtitle font-bold">
          {label}
        </h3>
        <dl className="my-2 space-y-1 text-label">
          {snapshot?.facts.map(([name, value]) => (
            <div key={name} className="flex flex-wrap gap-x-2 wrap-anywhere">
              <dt className="text-muted">{name}</dt>
              <dd className="min-w-0 font-bold">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={() => dialog.current?.close()}
          >
            돌아가기
          </Button>
          <Button
            type="button"
            className="max-w-full py-1.5 wrap-anywhere"
            disabled={pending || !snapshot}
            onClick={() => {
              if (!snapshot) return;
              dialog.current?.close();
              startTransition(() => dispatch(snapshot.data));
            }}
          >
            {snapshot?.confirm}
          </Button>
        </div>
      </dialog>
    </>
  );
}

export function RefundReceiptFields() {
  return (
    <>
      <label className="block min-w-0 text-label">
        접수 시각 (한국 시간)
        <input
          type="datetime-local"
          name="receivedAt"
          required
          className={refundFieldClass}
        />
      </label>
      <label className="block min-w-0 text-label">
        환불 근거
        <textarea
          name="eligibilityBasis"
          required
          maxLength={1000}
          rows={3}
          className={`${refundFieldClass} py-2`}
        />
      </label>
    </>
  );
}

export function receiptFacts(data: FormData): Review["facts"] {
  return [
    ["접수 시각 (한국)", String(data.get("receivedAt")).replace("T", " ")],
    ["환불 근거", String(data.get("eligibilityBasis")).trim()],
  ];
}
