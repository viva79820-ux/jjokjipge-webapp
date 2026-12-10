import { Suspense } from "react";
import { AiSajuTabGate } from "@/components/ai-saju/report/ai-saju-tab-gate";
import { isAiSajuEnabled } from "@/lib/ai-saju/feature";
import "@/components/ai-saju/shell/ai-saju-shell.css";

export default function AiSajuLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  if (!isAiSajuEnabled()) return children;
  return (
    <div data-ai-saju-shell>
      {children}
      <Suspense fallback={null}>
        <AiSajuTabGate />
      </Suspense>
    </div>
  );
}
