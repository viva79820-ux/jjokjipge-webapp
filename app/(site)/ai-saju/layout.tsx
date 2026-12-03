import { Suspense } from "react";
import { AiSajuTabGate } from "@/components/ai-saju/report/ai-saju-tab-gate";
import { isAiSajuEnabled } from "@/lib/ai-saju/feature";

export default function AiSajuLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  if (!isAiSajuEnabled()) return children;
  return (
    <>
      {children}
      <Suspense fallback={null}>
        <AiSajuTabGate />
      </Suspense>
    </>
  );
}
