import type { SajuLookupOrder } from "@/lib/ai-saju/lookup-actions";

type PaidOrder = Extract<SajuLookupOrder, { paymentStatus: "paid" }>;
type SajuReportStatus = PaidOrder["reportStatus"];

const LOOKUP_LOCK_PHRASE = "10분 동안 조회할 수 없어요";
const orderIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isLookupLockedMessage(message: string) {
  return message.includes(LOOKUP_LOCK_PHRASE);
}

export function lookupLockMessage(message: string, phone: string) {
  return `${message} 급하면 ${phone}로 문의해 주세요.`;
}

export function reportPath(id: string) {
  if (!orderIdPattern.test(id)) return null;
  return `/ai-saju/report/${id}`;
}

export function orderReportPath(order: SajuLookupOrder, now: number) {
  if (order.paymentStatus !== "paid" || isOrderExpired(order.expiresAt, now))
    return null;
  return reportPath(order.id);
}

export function automaticReportPath(orders: SajuLookupOrder[], now: number) {
  const [order] = orders;
  if (orders.length !== 1 || !order || order.paymentMethod === "bank_transfer")
    return null;
  return orderReportPath(order, now);
}

export function listHeading(count: number, hasBankOrders: boolean) {
  return `${hasBankOrders ? "내 결과지 주문" : "내 결과지"} ${count}건`;
}

function seoulDateParts(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  const year = read("year");
  const month = read("month");
  const day = read("day");
  if (!year || !month || !day) return null;
  return { year, month, day };
}

export function formatPaidDate(iso: string) {
  const parts = seoulDateParts(iso);
  if (!parts) return "";
  return `${parts.year}.${parts.month}.${parts.day}`;
}

export function formatExpiresDate(iso: string) {
  const parts = seoulDateParts(iso);
  if (!parts) return "";
  return `${parts.year}년 ${Number(parts.month)}월 ${Number(parts.day)}일`;
}

// 대화방 ChatRoomClient가 결제 방식을 넘기지 않을 때의 기본값과 같다.
export const chatRoomPaymentMethod = "bank_transfer";

export function showsMemberChatPassPurchase(input: {
  isMember: boolean;
  paymentMethod: string;
  chatEnabled: boolean;
}) {
  return (
    input.isMember &&
    input.paymentMethod === chatRoomPaymentMethod &&
    input.chatEnabled
  );
}

export function showsGuestChatPassPrompt(input: {
  isMember: boolean;
  paymentMethod: string;
  chatEnabled: boolean;
}) {
  return (
    !input.isMember &&
    input.paymentMethod === chatRoomPaymentMethod &&
    input.chatEnabled
  );
}

export function defaultChatPassCharacter(
  recentKey: string | null | undefined,
  keys: readonly string[],
) {
  if (typeof recentKey === "string" && keys.includes(recentKey)) {
    return recentKey;
  }
  return keys[0] ?? null;
}

export function usablePassLabel(
  items: {
    status: string;
    remaining: number;
    expiresAt: string | null;
    questionsTotal: number;
  }[],
) {
  const usable = items.flatMap((item) => {
    if (
      item.status !== "사용 가능" ||
      item.remaining <= 0 ||
      !item.expiresAt ||
      !Number.isInteger(item.questionsTotal) ||
      item.questionsTotal <= 0
    ) {
      return [];
    }
    const time = Date.parse(item.expiresAt);
    const parts = seoulDateParts(item.expiresAt);
    if (!parts || Number.isNaN(time)) return [];
    return [
      {
        time,
        label: `${Number(parts.month)}월 ${Number(parts.day)}일`,
        remaining: item.remaining,
        questionsTotal: item.questionsTotal,
      },
    ];
  });
  const earliest = usable.reduce<(typeof usable)[number] | null>(
    (picked, item) => (!picked || item.time < picked.time ? item : picked),
    null,
  );
  if (!earliest) return null;
  const remaining = usable.reduce((sum, item) => sum + item.remaining, 0);
  return {
    headline: `상담권 ${usable.length}장 · 남은 질문 ${remaining}개 · ${earliest.label}까지`,
    hint: `상담권 1장으로 질문 ${earliest.questionsTotal}개를 할 수 있어요`,
  };
}

export function paidLine(paidAt: string) {
  return `· 결제 ${formatPaidDate(paidAt)}`;
}

export function formatDepositDue(iso: string) {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}

export function bankPaymentLabel(order: SajuLookupOrder) {
  if (order.paymentMethod !== "bank_transfer") return null;
  if (order.paymentStatus === "cancelled") return "취소된 주문이에요";
  if (order.paymentStatus === "paid") return "입금 확인 완료";
  return order.deposit
    ? "입금 대기"
    : "입금 기한이 지났어요. 이미 입금하셨다면 확인 후 결과지를 만들어 드려요";
}

export function isOrderExpired(expiresAt: string, now: number) {
  const time = new Date(expiresAt).getTime();
  return Number.isNaN(time) || time <= now;
}

export function orderStatusLine(
  order: { reportStatus: SajuReportStatus; expiresAt: string },
  now: number,
) {
  if (isOrderExpired(order.expiresAt, now)) return "다시 보기 기간이 끝났어요";
  if (order.reportStatus === "ready") {
    return `${formatExpiresDate(order.expiresAt)}까지 볼 수 있어요`;
  }
  if (order.reportStatus === "failed") return "만들지 못했어요";
  return "만드는 중이에요";
}

export function orderActionLabel(status: SajuReportStatus) {
  if (status === "ready") return "결과지 열기";
  if (status === "failed") return "상태 확인";
  return "만드는 중 · 상태 확인";
}

export function orderActionVariant(
  status: SajuReportStatus,
): "primary" | "secondary" {
  return status === "ready" ? "primary" : "secondary";
}
