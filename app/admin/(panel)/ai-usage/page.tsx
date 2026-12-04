import { Suspense } from "react";
import { AiUsageView } from "@/components/admin/ai-usage-view";
import { AdminAccessDenied } from "@/components/admin/access-denied";
import {
  AdminPageSkeleton,
  gateAdminPage,
} from "@/components/admin/admin-skeleton";
import { getAiUsageSummary } from "@/lib/admin/ai-usage";

const description =
  "이번 달 호출 비용과 최근 호출입니다. 날짜와 시각은 한국 시간입니다.";

export default function Page() {
  return (
    <Suspense
      fallback={
        <AdminPageSkeleton
          title="AI 사용량"
          heading="display"
          description={description}
        />
      }
    >
      <AiUsage />
    </Suspense>
  );
}

async function AiUsage() {
  if (!(await gateAdminPage())) return <AdminAccessDenied />;
  const summary = await getAiUsageSummary();
  if (!summary) return <AdminAccessDenied />;
  return <AiUsageView summary={summary} />;
}
