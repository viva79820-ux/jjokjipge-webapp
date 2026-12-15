"use client";

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { logout } from "@/lib/member-auth/actions";
import { messages } from "@/lib/member-auth/errors";
import {
  forgetHardNavigation,
  rememberHardNavigation,
} from "./navigation-reset";
import { alertClass, deskMenuLinkClass, deskSideLinkClass } from "./styles";

function isRedirectError(error: unknown) {
  if (!error || typeof error !== "object" || !("digest" in error)) return false;
  const digest = (error as { digest?: unknown }).digest;
  return typeof digest === "string" && digest.startsWith("NEXT_REDIRECT");
}

export function LogoutForm({ menu = false }: { menu?: boolean }) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const feedbackRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (message) feedbackRef.current?.focus();
  }, [message]);

  return (
    <form
      action={async () => {
        setPending(true);
        setMessage(null);
        const marked = rememberHardNavigation();
        try {
          const result = await logout();
          forgetHardNavigation();
          setMessage(result.message ?? messages.logout);
          setPending(false);
        } catch (error) {
          if (isRedirectError(error)) {
            // 저장소를 못 쓰면 로그인 화면을 통째로 다시 읽어 이전 회원 정보를 남기지 않는다.
            if (!marked) window.location.replace("/login");
            else throw error;
            return;
          }
          forgetHardNavigation();
          setMessage(messages.logout);
          setPending(false);
        }
      }}
    >
      {message && (
        <p
          ref={feedbackRef}
          tabIndex={-1}
          role="alert"
          className={`mb-3 ${alertClass}`}
        >
          {message}
        </p>
      )}
      {menu ? (
        <button
          type="submit"
          disabled={pending}
          className={`${deskSideLinkClass} w-full text-left disabled:cursor-not-allowed disabled:opacity-50`}
        >
          {pending ? "로그아웃 중..." : "로그아웃"}
        </button>
      ) : (
        <Button
          type="submit"
          disabled={pending}
          className="disabled:opacity-50"
        >
          {pending ? "로그아웃 중..." : "로그아웃"}
        </Button>
      )}
    </form>
  );
}

const deskSections = [
  ["#member-reservations", "예약·상담 내역"],
  ["#member-orders", "주문·배송 내역"],
  ["#my-reviews", "내 후기"],
  ["#member-inquiries", "내 문의"],
  ["#member-profile", "회원정보"],
] as const;

const deskSlotNodes: Record<"account" | "lecture", HTMLElement | null> = {
  account: null,
  lecture: null,
};
const deskSlotListeners = new Set<() => void>();

function subscribeDeskSlots(listener: () => void) {
  deskSlotListeners.add(listener);
  return () => deskSlotListeners.delete(listener);
}

function publishDeskSlots() {
  for (const listener of deskSlotListeners) listener();
}

export function MyPageDeskSlot({
  slot,
  children,
}: {
  slot: "account" | "lecture";
  children: ReactNode;
}) {
  const node = useSyncExternalStore(
    subscribeDeskSlots,
    () => deskSlotNodes[slot],
    () => null,
  );
  if (!node) return null;
  return createPortal(children, node);
}

function DeskSlotMount({ slot }: { slot: "account" | "lecture" }) {
  return (
    <div
      ref={(node) => {
        if (deskSlotNodes[slot] === node) return;
        deskSlotNodes[slot] = node;
        queueMicrotask(publishDeskSlots);
      }}
    />
  );
}

export function MyPageDeskNav() {
  const [current, setCurrent] = useState<(typeof deskSections)[number][0]>(
    "#member-reservations",
  );
  useEffect(() => {
    const read = () => {
      const hash = window.location.hash;
      if (deskSections.some(([href]) => href === hash)) {
        setCurrent(hash as (typeof deskSections)[number][0]);
      }
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  return (
    <nav
      aria-label="마이페이지 메뉴"
      className="hidden desk:sticky desk:top-[96px] desk:flex desk:w-[240px] desk:shrink-0 desk:flex-col desk:gap-4"
    >
      <DeskSlotMount slot="account" />
      <div className="flex flex-col gap-0.5">
        {deskSections.map(([href, label]) => (
          <a
            key={href}
            href={href}
            aria-current={current === href ? "true" : undefined}
            className={`${deskMenuLinkClass} ${current === href ? "bg-brand-soft font-bold text-brand-deep" : ""}`}
          >
            {label}
          </a>
        ))}
        <DeskSlotMount slot="lecture" />
      </div>
      <div className="flex flex-col border-t border-border pt-3">
        <Link href="/booking/lookup" className={deskSideLinkClass}>
          비회원 예약 조회
        </Link>
        <Link href="/shop/order/lookup" className={deskSideLinkClass}>
          비회원 주문 조회
        </Link>
        <Link href="/support/lookup" className={deskSideLinkClass}>
          문의 조회
        </Link>
        <LogoutForm menu />
        <Link href="/mypage/withdraw" className={deskSideLinkClass}>
          회원 탈퇴
        </Link>
      </div>
    </nav>
  );
}
