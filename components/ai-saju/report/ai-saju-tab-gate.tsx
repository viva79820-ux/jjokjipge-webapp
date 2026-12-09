"use client";

import { usePathname } from "next/navigation";
import { useId, useSyncExternalStore } from "react";
import { AiSajuTabs } from "@/components/ai-saju/shell/ai-saju-tabs";
import { isAiSajuReportPath } from "@/lib/site-path";

// usePathname already subscribes to navigation changes.
function subscribe() {
  return () => {};
}

export function AiSajuTabGate() {
  const currentPathname = usePathname();
  const snapshotId = useId();
  const pathname = useSyncExternalStore(
    subscribe,
    () => currentPathname,
    () => {
      // Navigation can update the router before this streamed tab bar hydrates.
      // First match the pathname that produced its server HTML.
      if (typeof document === "undefined") return currentPathname;
      return (
        document.getElementById(snapshotId)?.dataset.pathname ?? currentPathname
      );
    },
  );

  return (
    <>
      <span id={snapshotId} hidden data-pathname={pathname} />
      {isAiSajuReportPath(pathname) ? null : <AiSajuTabs pathname={pathname} />}
    </>
  );
}
