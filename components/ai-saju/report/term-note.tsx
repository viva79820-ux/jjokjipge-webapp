"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

const openEvent = "term-note-open";

export function TermNote({
  children,
  meaning,
}: {
  children: ReactNode;
  meaning: string;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const rootRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    function onAnother(event: Event) {
      if ((event as CustomEvent<string>).detail !== id) setOpen(false);
    }
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    window.addEventListener(openEvent, onAnother);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener(openEvent, onAnother);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open, id]);

  return (
    <span ref={rootRef} className="relative inline-flex items-baseline">
      <button
        type="button"
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onClick={() => {
          setOpen((value) => {
            const next = !value;
            if (next) {
              window.dispatchEvent(new CustomEvent(openEvent, { detail: id }));
            }
            return next;
          });
        }}
        className="relative inline-flex cursor-pointer items-baseline appearance-none border-0 bg-transparent p-0 font-[inherit] text-[length:inherit] leading-[inherit] text-brand-deep focus-visible:outline-2 focus-visible:outline-brand"
      >
        <span className="underline decoration-brand underline-offset-2">
          {children}
        </span>
        <span aria-hidden="true" className="absolute -inset-y-2.5 inset-x-0" />
      </button>
      {open ? (
        <span
          id={id}
          role="tooltip"
          className="absolute bottom-full left-0 z-20 mb-1 w-max max-w-56 rounded-input border border-border bg-brand-soft px-2 py-1 text-left text-caption font-medium text-brand-deep"
        >
          {meaning}
        </span>
      ) : null}
    </span>
  );
}
