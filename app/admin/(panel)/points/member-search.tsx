"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { findPointMember } from "@/lib/admin/point-actions";

export function PointMemberSearch() {
  const [email, setEmail] = useState("");
  const [result, action, pending] = useActionState(findPointMember, {
    success: false,
    message: "",
  });

  return (
    <section className="space-y-3 rounded-card border border-border bg-surface p-4">
      <h2 className="text-subtitle font-bold">회원 찾기</h2>
      <form
        action={action}
        className="flex flex-col gap-3 desk:flex-row desk:items-end"
      >
        <label className="min-w-0 flex-1 space-y-1 text-label">
          회원 이메일
          <input
            type="email"
            name="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
            maxLength={254}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            className="block min-h-11 w-full rounded-input border border-border px-3 text-body"
          />
        </label>
        <Button
          type="submit"
          disabled={pending}
          className="self-start disabled:opacity-60 desk:self-auto"
        >
          {pending ? "찾는 중…" : "회원 찾기"}
        </Button>
      </form>
      {result.message && (
        <p role="alert" className="text-label text-error">
          {result.message}
        </p>
      )}
    </section>
  );
}
