"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

function syncInquirySpace(frame: HTMLElement) {
  const main = frame.closest("main");
  const mainPad = main
    ? Number.parseFloat(getComputedStyle(main).paddingBottom) || 0
    : 0;
  const bar = frame.querySelector<HTMLElement>("[data-class-inquiry]");
  const barVisible = !!bar && bar.getClientRects().length > 0;
  const barHeight = barVisible ? bar.getBoundingClientRect().height : 0;
  const nextMargin = mainPad > 0 ? `-${mainPad}px` : "";
  const nextPad = barHeight > 0 ? `${Math.ceil(barHeight)}px` : "";
  if (frame.style.marginBottom !== nextMargin)
    frame.style.marginBottom = nextMargin;
  if (frame.style.paddingBottom !== nextPad)
    frame.style.paddingBottom = nextPad;
}

export function ClassDetailFrame({ children }: { children: ReactNode }) {
  const frameRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    let active = true;
    const observed = new Set<Element>();
    const apply = () => {
      if (!active) return;
      syncInquirySpace(frame);
      const bar = frame.querySelector<HTMLElement>("[data-class-inquiry]");
      if (bar && !observed.has(bar)) {
        observed.add(bar);
        resizeObserver.observe(bar, { box: "border-box" });
      }
    };
    const resizeObserver = new ResizeObserver(() => apply());
    apply();
    const mutationObserver = new MutationObserver(() => apply());
    mutationObserver.observe(frame, { childList: true, subtree: true });
    const main = frame.closest<HTMLElement>("main");
    if (main) resizeObserver.observe(main, { box: "border-box" });
    window.addEventListener("resize", apply);
    const viewport = window.visualViewport;
    viewport?.addEventListener("resize", apply);
    return () => {
      active = false;
      mutationObserver.disconnect();
      resizeObserver.disconnect();
      window.removeEventListener("resize", apply);
      viewport?.removeEventListener("resize", apply);
      frame.style.marginBottom = "";
      frame.style.paddingBottom = "";
    };
  }, []);
  return (
    <div
      ref={frameRef}
      data-class-detail
      data-pc-wide
      className="min-w-0 desk:-mx-6 desk:-my-6 desk:w-[calc(100%+3rem)]"
    >
      {children}
    </div>
  );
}
