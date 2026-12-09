import "server-only";

export const PAYMENT_METHOD_DEFAULT = "bank_transfer";

export function depositDueAtFrom(orderedAt: Date) {
  return new Date(orderedAt.getTime() + 24 * 60 * 60 * 1000).toISOString();
}

function seoulYearMonth(now: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Seoul",
    calendar: "gregory",
    year: "numeric",
    month: "numeric",
  }).formatToParts(now);
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  return { year, month };
}

export function targetYearFor(slug: string, now = new Date()) {
  const { year, month } = seoulYearMonth(now);
  if (slug === "newyear" && month >= 10) return year + 1;
  return year;
}

export function expiresAtFrom(paidAtIso: string) {
  const paid = new Date(paidAtIso);
  const year = paid.getUTCFullYear() + 1;
  const month = paid.getUTCMonth();
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(paid.getUTCDate(), lastDay);
  return new Date(
    Date.UTC(
      year,
      month,
      day,
      paid.getUTCHours(),
      paid.getUTCMinutes(),
      paid.getUTCSeconds(),
      paid.getUTCMilliseconds(),
    ),
  ).toISOString();
}
