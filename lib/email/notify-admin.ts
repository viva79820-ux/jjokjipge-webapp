import "server-only";

import { after } from "next/server";
import { productionOrigin } from "@/lib/site-origin";
import { sendResendMail } from "./send-resend";

type PaidDetails = { productName: string; amount: number; receivedAt: string };

type AdminNotice =
  | (PaidDetails & {
      kind: "reservation";
      number: string;
      counselorName: string;
      startsAt: string;
    })
  | {
      kind: "shop";
      number: string;
      amount: number;
      loadDetails: () => Promise<Omit<PaidDetails, "amount"> | null>;
    }
  | (PaidDetails & { kind: "saju-report"; number: string })
  | (PaidDetails & { kind: "saju-chat" })
  | { kind: "inquiry"; number: string; receivedAt: string };

const notices = {
  reservation: ["전화상담 예약", "새 예약", "/admin/reservations", "예약번호"],
  shop: ["천사샵 주문", "새 천사샵 주문", "/admin/orders", "주문번호"],
  "saju-report": [
    "AI 사주 결과지 주문",
    "새 AI 사주 결과지 주문",
    "/admin/saju-orders",
    "주문번호",
  ],
  "saju-chat": [
    "AI 대화 상담권 주문",
    "새 AI 대화 상담권 주문",
    "/admin/saju-chat",
    "",
  ],
  inquiry: ["1:1 문의", "새 문의", "/admin/support/inquiries", "문의번호"],
} as const;

const dateOptions = {
  timeZone: "Asia/Seoul",
  month: "long",
  day: "numeric",
} as const;
const shortDate = new Intl.DateTimeFormat("ko-KR", dateOptions);
const fullDate = new Intl.DateTimeFormat("ko-KR", {
  ...dateOptions,
  year: "numeric",
});
const time = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const amountFormat = new Intl.NumberFormat("ko-KR");

function koreanTime(value: string, date = fullDate) {
  const parsed = new Date(value);
  return `${date.format(parsed)} ${time.format(parsed)}`;
}

function recipients(value = "") {
  const addresses = new Set<string>();
  const localPart =
    /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/i;
  const domainName =
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
  for (const entry of value.split(",")) {
    const address = entry.trim();
    const [local = "", domain = "", extra] = address.split("@");
    if (
      extra === undefined &&
      address.length <= 254 &&
      local.length <= 64 &&
      localPart.test(local) &&
      domainName.test(domain)
    ) {
      addresses.add(`${local}@${domain.toLowerCase()}`);
    }
  }
  return [...addresses].sort();
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function formatNotice(
  notice:
    | Exclude<AdminNotice, { kind: "shop" }>
    | ({
        kind: "shop";
        number: string;
      } & PaidDetails),
) {
  const [label, heading, path, numberLabel] = notices[notice.kind];
  const amount =
    "amount" in notice ? `${amountFormat.format(notice.amount)}원` : null;
  const subjectDetail =
    notice.kind === "reservation"
      ? koreanTime(notice.startsAt, shortDate)
      : amount;
  const subject = `[쪽집게천사] ${heading}${subjectDetail ? ` · ${subjectDetail}` : ""}`;
  const lines: string[] = [];
  if (notice.kind === "reservation") {
    lines.push(`상담 일시: ${koreanTime(notice.startsAt)} (한국 시간)`);
  }
  lines.push(`종류: ${label}`);
  if ("number" in notice) lines.push(`${numberLabel}: ${notice.number}`);
  if ("productName" in notice) lines.push(`상품: ${notice.productName}`);
  if (amount) lines.push(`금액: ${amount}`, "입금 확인이 필요해요");
  if (notice.kind === "reservation")
    lines.push(`상담사: ${notice.counselorName}`);
  lines.push(`접수 시각: ${koreanTime(notice.receivedAt)} (한국 시간)`);

  const url = new URL(path, productionOrigin).href;
  return {
    subject,
    text: [...lines, `관리자 목록: ${url}`].join("\n"),
    html: `${lines.map((line) => `<p>${escapeHtml(line)}</p>`).join("")}<p><a href="${url}">관리자 목록</a></p>`,
  };
}

export function scheduleAdminNotice(notice: AdminNotice) {
  const logFailure = (code: string) =>
    console.error(`admin-notice:${notice.kind}`, code);
  try {
    const addresses = recipients(process.env.ADMIN_NOTICE_EMAILS);
    if (addresses.length === 0) return;

    after(async () => {
      try {
        let mail;
        if (notice.kind === "shop") {
          const details = await notice.loadDetails();
          if (!details) {
            logFailure("details_failed");
            return;
          }
          mail = formatNotice({
            kind: notice.kind,
            number: notice.number,
            amount: notice.amount,
            productName: details.productName,
            receivedAt: details.receivedAt,
          });
        } else {
          mail = formatNotice(notice);
        }

        await Promise.all(
          addresses.map(async (to, index) => {
            try {
              // Separate requests need separate keys. The sorted slot contains no address.
              const idempotencyKey =
                notice.kind === "shop"
                  ? `admin-notice/shop/${notice.number}/${index + 1}`
                  : undefined;
              const result = await sendResendMail({
                ...mail,
                to,
                idempotencyKey,
              });
              if (!result.ok) logFailure(result.reason);
            } catch {
              logFailure("send_failed");
            }
          }),
        );
      } catch {
        logFailure("notice_failed");
      }
    });
  } catch {
    logFailure("schedule_failed");
  }
}
