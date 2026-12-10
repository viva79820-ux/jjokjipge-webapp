"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { BookOpen, MessageCircle, UserRound } from "lucide-react";
import { appFixedBarClass } from "@/lib/app-frame";

const tabs = [
  { label: "풀이", href: "/ai-saju", icon: BookOpen },
  { label: "대화", href: "/ai-saju/chat", icon: MessageCircle },
  { label: "내 정보", href: "/ai-saju/me", icon: UserRound },
] as const;

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand";

function normalizedPath(pathname: string | null) {
  if (!pathname) return "";
  const path = pathname.split("?")[0]?.split("#")[0] ?? "";
  return path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
}

function subscribeChatInputFocus(onStoreChange: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("chatinputfocus", onStoreChange);
  return () => window.removeEventListener("chatinputfocus", onStoreChange);
}

function chatInputFocused() {
  return (
    typeof document !== "undefined" &&
    document.documentElement.dataset.chatInputFocus === "1"
  );
}

export function AiSajuTabs({ pathname }: { pathname: string | null }) {
  const path = normalizedPath(pathname);
  const hideForKeyboard = useSyncExternalStore(
    subscribeChatInputFocus,
    chatInputFocused,
    () => false,
  );
  return (
    <nav
      aria-label="AI 사주 메뉴"
      aria-hidden={hideForKeyboard || undefined}
      style={hideForKeyboard ? { display: "none" } : undefined}
      className={`${appFixedBarClass} grid h-[calc(4.5rem+env(safe-area-inset-bottom))] grid-cols-3 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)]`}
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const active =
          path === tab.href ||
          (tab.href !== "/ai-saju" && path.startsWith(`${tab.href}/`));
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={`flex h-full min-h-11 cursor-pointer flex-col items-center justify-center gap-1 text-fine ${focus} ${active ? "font-extrabold text-brand" : "font-semibold text-muted"}`}
          >
            <Icon size={24} aria-hidden="true" />
            {tab.label}
            <span
              className={`h-[3px] w-5 rounded-full ${active ? "bg-brand" : "bg-transparent"}`}
            />
          </Link>
        );
      })}
    </nav>
  );
}
