import { ReportHeader } from "@/components/ai-saju/report/report-header";
import type { ReportCharacterKey } from "@/components/ai-saju/report/report-text";

export type ReportStatusPlaceholderProps = {
  orderId: string;
  reportStatus: "none" | "generating" | "ready" | "failed";
  productSlug: string;
  characterKey: ReportCharacterKey;
};

// 05 결과지 상태 화면이 이 파일을 교체한다. props 형태는 유지한다.
export function ReportStatusPlaceholder({
  orderId,
  reportStatus,
  productSlug,
  characterKey,
}: ReportStatusPlaceholderProps) {
  return (
    <div data-ai-saju-report="status">
      <ReportHeader />
      <section
        aria-label="결과지 상태"
        data-order-id={orderId}
        data-report-status={reportStatus}
        data-product-slug={productSlug}
        data-character-key={characterKey}
        className="mx-4 my-6 rounded-card border border-dashed border-border bg-surface px-4 py-8 text-center text-body text-muted pc:mx-6"
      >
        결과지 상태 화면은 다음 작업에서 붙어요
      </section>
    </div>
  );
}
