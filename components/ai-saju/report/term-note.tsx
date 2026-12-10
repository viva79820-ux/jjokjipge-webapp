"use client";

import { useId, useState, type ReactNode } from "react";

export function TermNote({
  children,
  meaning,
}: {
  children: ReactNode;
  meaning: string;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
        className="inline-grid min-h-11 min-w-11 cursor-pointer place-items-center rounded-sm align-middle text-brand-deep underline decoration-brand underline-offset-4 focus-visible:outline-2 focus-visible:outline-brand"
      >
        {children}
      </button>
      <span
        id={id}
        hidden={!open}
        className="mx-1 rounded-input bg-brand-soft px-2 py-1 text-caption text-brand-deep"
      >
        {meaning}
      </span>
    </>
  );
}
