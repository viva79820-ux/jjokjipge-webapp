import { bookingConfig } from "@/lib/booking-config";
import { siteConfig } from "@/lib/site-config";

export { pendingWindowStart } from "./deposit-expiry";

export const honeypotField = "bookingCheck";
export const elapsedMsField = "elapsedMs";

export function phoneKey(phone: string) {
  return phone.replace(/-/g, "");
}

export function emailKey(email: string) {
  return email.toLowerCase();
}

export function samePendingContact(
  row: { customer_phone?: unknown; customer_email?: unknown },
  phone: string,
  email: string,
) {
  const rowPhone =
    typeof row.customer_phone === "string" ? phoneKey(row.customer_phone) : "";
  const rowEmail =
    typeof row.customer_email === "string" ? emailKey(row.customer_email) : "";
  const phoneMatches = rowPhone !== "" && rowPhone === phoneKey(phone);
  const emailMatches = rowEmail !== "" && rowEmail === emailKey(email);
  return phoneMatches || emailMatches;
}

export function pendingLimitMessage() {
  return `결제 대기 중인 예약이 ${bookingConfig.maxPendingPerContact}건 있어요. 결제하거나 기존 예약을 정리한 뒤 다시 예약해 주세요. 문의 ${siteConfig.phone}`;
}

export function isHoneypotTripped(form: FormData) {
  const value = form.get(honeypotField);
  if (typeof value !== "string") return value != null;
  return value.trim() !== "";
}

export function isSubmitTooFast(form: FormData) {
  const raw = form.get(elapsedMsField);
  if (typeof raw !== "string" || !/^\d{1,16}$/.test(raw)) return true;
  const elapsedMs = Number(raw);
  return (
    !Number.isSafeInteger(elapsedMs) ||
    elapsedMs < bookingConfig.minSubmitSeconds * 1000
  );
}

export function getReservationBlockMessage(form: FormData) {
  const reason = isHoneypotTripped(form)
    ? "hidden_field"
    : isSubmitTooFast(form)
      ? "too_fast"
      : null;
  if (!reason) return null;
  console.warn("Reservation blocked", { reason });
  return "예약을 확인하지 못했어요. 잠시 후 예약하기를 한 번 더 눌러 주세요.";
}
