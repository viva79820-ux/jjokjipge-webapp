import type { SajuPaymentMethod } from "@/lib/ai-saju/report-view";

export const REPORT_STATUS_POLL_MS = 5_000;
export const REPORT_STATUS_DELAY_MS = 180_000;

export type ReportStatusValue = "none" | "generating" | "ready" | "failed";
export type ReportStatusPhase = "preparing" | "delayed" | "failed";

export type ReportRetryLock = {
  current: boolean;
};

// generating은 준비 중, 180초가 지나면 지연, failed는 실패.
// ready는 이 화면이 아니라 결과지로 넘어간다.
export function reportStatusPhase(
  reportStatus: ReportStatusValue,
  elapsedMs: number,
): ReportStatusPhase {
  if (reportStatus === "failed") return "failed";
  if (reportStatus === "generating" && elapsedMs >= REPORT_STATUS_DELAY_MS) {
    return "delayed";
  }
  return "preparing";
}

// 같은 주문의 다시 만들기가 한 번만 나가게 한다. StrictMode가 effect를
// 다시 실행해도 잠금을 풀지 않는다.
export function claimReportRetry(lock: ReportRetryLock) {
  if (lock.current) return false;
  lock.current = true;
  return true;
}

export const reportStatusCopy = {
  preparing: {
    chip: "준비 중",
    title: "결과지를\n만들고 있어요",
    body: "이 화면을 닫아도\n내 정보에서 확인할 수 있어요.",
  },
  delayed: {
    chip: "지연",
    title: "결과지가 조금\n늦어지고 있어요",
    body: "결제가 완료됐어요. 다시 결제할 필요 없이 결과지 상태를 확인해 주세요.",
  },
  failed: {
    chip: "만들기 실패",
    title: "결과지를\n만들지 못했어요",
    body: "결제는 그대로 남아 있어요. 다시 만들거나 환불을 문의할 수 있어요.",
    hint: "문의할 때 주문번호를 알려 주시면 빨리 확인할 수 있어요.",
  },
} as const;

export const reportStatusPaymentNote = "테스트 결제 · 실제 청구 없음";

export function reportPaymentNote(paymentMethod: SajuPaymentMethod) {
  if (paymentMethod === "bank_transfer") return "입금 확인 완료";
  if (paymentMethod === "points") return "포인트 결제 완료";
  if (paymentMethod === "kcp_test") return reportStatusPaymentNote;
  return "결제 완료";
}

export function reportStatusBody(
  phase: ReportStatusPhase,
  paymentMethod: SajuPaymentMethod,
) {
  if (paymentMethod === "bank_transfer") {
    if (phase === "delayed") {
      return "입금 확인이 끝났어요. 다시 입금할 필요 없이 결과지 상태를 확인해 주세요.";
    }
    if (phase === "failed") {
      return "입금 확인이 끝났어요. 다시 만들거나 환불을 문의할 수 있어요.";
    }
  }
  return reportStatusCopy[phase].body;
}

export const reportStatusCheckLabel = "결과지 상태 확인";
export const reportStatusRetryLabel = "다시 만들기 · 추가 결제 없음";
export const reportStatusLaterLabel = "나중에 내 정보에서 보기";
export const reportStatusLaterHref = "/ai-saju/me";
export const reportStatusStillMaking = "아직 만들고 있어요.";
export const reportStatusMakingLabel = "만드는 중";
export const reportStatusHeading = "결과지";

export function reportStatusOrderLine(orderNo: string) {
  return `주문번호 ${orderNo}`;
}

export function refundInquiryLabel(phone: string) {
  return `환불 문의 ${phone}`;
}

export function refundInquiryTel(phone: string) {
  return `tel:${phone.replace(/\D/g, "")}`;
}
