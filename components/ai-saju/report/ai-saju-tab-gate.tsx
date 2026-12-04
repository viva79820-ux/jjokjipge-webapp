"use client";

import { usePathname } from "next/navigation";
import { AiSajuTabs } from "@/components/ai-saju/shell/ai-saju-tabs";
import { isAiSajuReportPath } from "@/lib/site-path";

export function AiSajuTabGate() {
  const pathname = usePathname();
  // 06 결과지는 자체 머리줄만 쓰고 3탭을 두지 않는다.
  if (isAiSajuReportPath(pathname)) return null;
  return <AiSajuTabs />;
}
