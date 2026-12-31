"use client";

import { useEffect } from "react";

export const ORDER_BAR_SCROLL_GAP = 8;
export const ORDER_BAR_TOP_OFFSET = 40;
const FIELD_FOCUS_RELEASE_MS = 400;

const keyboardInputTypes = new Set([
  "text",
  "tel",
  "email",
  "number",
  "search",
  "url",
  "password",
]);

export type OrderBarMotion = {
  hidden: boolean;
  lastTop: number;
  pending: number;
};

export function initialOrderBarMotion(top = 0): OrderBarMotion {
  return { hidden: false, lastTop: top, pending: 0 };
}

export function scrollIsAtBottom(
  top: number,
  viewport: number,
  height: number,
) {
  return top + viewport >= height - 2;
}

/**
 * 한 방향으로 8px를 넘기기 전에는 숨김을 바꾸지 않는다.
 * 맨 위(40px 이하)와 맨 아래에서는 항상 보인다.
 */
export function stepOrderBarMotion(
  state: OrderBarMotion,
  top: number,
  atBottom: boolean,
): OrderBarMotion {
  if (top <= ORDER_BAR_TOP_OFFSET || atBottom) {
    return { hidden: false, lastTop: top, pending: 0 };
  }
  const delta = top - state.lastTop;
  if (delta === 0) return state;
  let pending = state.pending;
  if ((pending > 0 && delta < 0) || (pending < 0 && delta > 0)) {
    pending = 0;
  }
  pending += delta;
  let hidden = state.hidden;
  if (pending > ORDER_BAR_SCROLL_GAP) hidden = true;
  else if (pending < -ORDER_BAR_SCROLL_GAP) hidden = false;
  if (hidden !== state.hidden) pending = 0;
  return { hidden, lastTop: top, pending };
}

export function isAiSajuField(target: EventTarget | null) {
  return (
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLInputElement && keyboardInputTypes.has(target.type))
  );
}

function isTouchDevice() {
  return (
    typeof window.matchMedia !== "function" ||
    !window.matchMedia("(hover: hover) and (pointer: fine)").matches
  );
}

function setRootFlag(
  name: "aiSajuFieldFocus" | "aiSajuOrderHidden",
  on: boolean,
) {
  const root = document.documentElement;
  if (on) {
    if (root.dataset[name] === "1") return;
    root.dataset[name] = "1";
    return;
  }
  if (root.dataset[name] === undefined) return;
  delete root.dataset[name];
}

function readScroll() {
  const scrolling = document.scrollingElement ?? document.documentElement;
  return {
    top: scrolling.scrollTop,
    atBottom: scrollIsAtBottom(
      scrolling.scrollTop,
      scrolling.clientHeight,
      scrolling.scrollHeight,
    ),
  };
}

export function useAiSajuBottomChrome() {
  useEffect(() => {
    let fieldFocusTimer: number | undefined;
    const cancelFieldFocusRelease = () => {
      window.clearTimeout(fieldFocusTimer);
      fieldFocusTimer = undefined;
    };
    const onFocusIn = (event: FocusEvent) => {
      cancelFieldFocusRelease();
      setRootFlag(
        "aiSajuFieldFocus",
        isTouchDevice() && isAiSajuField(event.target),
      );
    };
    const onFocusOut = (event: FocusEvent) => {
      if (!isTouchDevice() || !isAiSajuField(event.target)) return;
      cancelFieldFocusRelease();
      fieldFocusTimer = window.setTimeout(() => {
        fieldFocusTimer = undefined;
        setRootFlag("aiSajuFieldFocus", false);
      }, FIELD_FOCUS_RELEASE_MS);
    };
    let motion = initialOrderBarMotion(readScroll().top);
    const onScroll = () => {
      const next = readScroll();
      const stepped = stepOrderBarMotion(motion, next.top, next.atBottom);
      if (stepped === motion) return;
      motion = stepped;
      setRootFlag("aiSajuOrderHidden", motion.hidden);
    };
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.visualViewport?.addEventListener("scroll", onScroll, {
      passive: true,
    });
    return () => {
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      window.removeEventListener("scroll", onScroll);
      window.visualViewport?.removeEventListener("scroll", onScroll);
      cancelFieldFocusRelease();
      setRootFlag("aiSajuFieldFocus", false);
      setRootFlag("aiSajuOrderHidden", false);
    };
  }, []);
}
