"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  updateSajuCharacterName,
  type SajuCharacterActionState,
} from "@/lib/admin/saju-character-actions";
import type { SajuCharacter } from "@/lib/admin/saju-character-rules";

const initialState: SajuCharacterActionState = { success: false, message: "" };

export function SajuCharacterEditor({
  character,
}: {
  character: SajuCharacter;
}) {
  const [name, setName] = useState(character.name);
  // Keep the version this draft started from when a different form refreshes the list.
  const [updatedAt, setUpdatedAt] = useState(character.updated_at);
  const notice = useRef<HTMLParagraphElement>(null);
  const [state, action, pending] = useActionState(
    async (previous: SajuCharacterActionState, form: FormData) => {
      const result = await updateSajuCharacterName(previous, form);
      if (result.success) setUpdatedAt(result.updatedAt);
      return result;
    },
    initialState,
  );
  const inputId = `saju-character-${character.key}`;
  const noticeId = `${inputId}-notice`;
  const nameInvalid = !state.success && state.nameInvalid;
  const conflict = !state.success && state.conflict;

  useEffect(() => {
    if (state.message) notice.current?.focus();
  }, [state]);

  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="key" value={character.key} />
      <input type="hidden" name="updated_at" value={updatedAt} />
      <label htmlFor={inputId} className="block text-label font-semibold">
        이름
      </label>
      <div className="flex items-start gap-2">
        <input
          id={inputId}
          name="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          readOnly={pending || conflict}
          aria-invalid={nameInvalid}
          aria-describedby={state.message ? noticeId : undefined}
          className="min-h-11 min-w-0 flex-1 rounded-input border border-border bg-surface px-3 text-body"
        />
        <Button
          type="submit"
          disabled={pending || conflict}
          className="shrink-0 disabled:cursor-default disabled:opacity-60"
        >
          {pending ? "저장 중…" : "저장"}
        </Button>
      </div>
      {state.message && (
        <p
          id={noticeId}
          ref={notice}
          tabIndex={-1}
          role={state.success ? "status" : "alert"}
          className={
            state.success
              ? "text-caption text-brand"
              : "text-caption text-error"
          }
        >
          {state.message}
        </p>
      )}
    </form>
  );
}
