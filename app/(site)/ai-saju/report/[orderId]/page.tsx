import { Suspense } from "react";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { ReportAccessMessage } from "@/components/ai-saju/report/report-access-message";
import { ReportHeader } from "@/components/ai-saju/report/report-header";
import { ReportScreen } from "@/components/ai-saju/report/report-screen";
import { ReportStatus } from "@/components/ai-saju/report/report-status";
import { reportProductLabel } from "@/components/ai-saju/report/report-text";
import { getSajuCharacterNames } from "@/lib/ai-saju/character-names";
import { isAiSajuEnabled } from "@/lib/ai-saju/feature";
import { getSajuReportView } from "@/lib/ai-saju/report-view";
import { getConfirmedUser } from "@/lib/member-auth/session";
import { siteConfig } from "@/lib/site-config";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: `결과지 | ${siteConfig.name}`,
  robots: { index: false, follow: false },
};

export default function Page({
  params,
}: {
  params: Promise<{ orderId: string }>;
}) {
  if (!isAiSajuEnabled()) redirect("/ai-saju");
  return (
    <Suspense fallback={<ReportPending />}>
      <ReportRoute params={params} />
    </Suspense>
  );
}

function ReportPending() {
  return (
    <>
      <ReportHeader />
      <p role="status" className="px-4 py-6 text-body text-muted pc:px-6">
        결과지를 불러오는 중이에요.
      </p>
    </>
  );
}

async function ReportRoute({
  params,
}: {
  params: Promise<{ orderId: string }>;
}) {
  await connection();
  const result = await getSajuReportView((await params).orderId);
  if (!result.ok) {
    if (result.error === "invalid" || result.error === "not_found") {
      notFound();
    }
    return <ReportAccessMessage error={result.error} />;
  }
  const { view } = result;
  const names = await getSajuCharacterNames();
  const characterName = names[view.characterKey];
  const report = view.report;
  if (view.reportStatus !== "ready" || report == null) {
    return (
      <ReportStatus
        key={view.orderId}
        orderId={view.orderId}
        paymentMethod={view.paymentMethod}
        reportStatus={view.reportStatus}
        productSlug={view.productSlug}
        characterKey={view.characterKey}
        characterName={characterName}
        orderNo={view.orderNo}
        productLabel={reportProductLabel(
          view.productSlug,
          view.productName,
          view.targetYear,
        )}
      />
    );
  }
  const member = await getConfirmedUser();
  const memberEmail = member.status === "ok" ? member.email : "";
  return (
    <ReportScreen
      view={{ ...view, report }}
      characterName={characterName}
      orderId={view.orderId}
      memberEmail={memberEmail}
    />
  );
}
