"use client";

import { ArrowLeft } from "lucide-react";
import { useRouter } from "next/navigation";

type WindowWithNavigation = Window & {
  navigation?: {
    currentEntry: { index: number } | null;
    entries(): { sameDocument: boolean }[];
  };
};

export function CharacterIntroBackButton() {
  const router = useRouter();

  function goBack() {
    const { navigation } = window as WindowWithNavigation;
    const sameOriginReferrer =
      document.referrer &&
      new URL(document.referrer).origin === window.location.origin;

    // Next.js links change history without updating document.referrer.
    const previousEntry =
      navigation?.entries()[(navigation.currentEntry?.index ?? 0) - 1];
    const canGoBack = navigation
      ? previousEntry && (previousEntry.sameDocument || sameOriginReferrer)
      : window.history.length > 1 && sameOriginReferrer;

    if (canGoBack) {
      router.back();
    } else {
      router.replace("/ai-saju");
    }
  }

  return (
    <button
      type="button"
      aria-label="뒤로 가기"
      onClick={goBack}
      className="absolute top-4 left-4 z-20 inline-flex size-11 cursor-pointer items-center justify-center rounded-full bg-foreground/75 text-on-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-on-brand @3xl/app:left-6"
    >
      <ArrowLeft aria-hidden="true" size={24} />
    </button>
  );
}
