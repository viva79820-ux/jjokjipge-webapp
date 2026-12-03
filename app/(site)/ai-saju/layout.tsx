import { Suspense } from "react";
import { AiSajuTabs } from "@/components/ai-saju/shell/ai-saju-tabs";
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
        <AiSajuTabs />
      </Suspense>
    </>
  );
}
