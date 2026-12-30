import "server-only";

import { after } from "next/server";
import { productionOrigin } from "@/lib/site-origin";
import { formatAdminNotice } from "./admin-notice-message";
import { sendResendMail } from "./send-resend";

type PaidDetails = { productName: string; amount: number; receivedAt: string };

type AdminNotice =
  | (PaidDetails & {
      kind: "reservation";
      number: string;
      counselorName: string;
      startsAt: string;
      paymentMethod?: "points";
    })
  | {
      kind: "shop";
      number: string;
      amount: number;
      loadDetails: () => Promise<Omit<PaidDetails, "amount"> | null>;
    }
  | (PaidDetails & { kind: "saju-report"; number: string })
  | (PaidDetails & { kind: "saju-chat" })
  | { kind: "point-charge"; number: string; amount: number; receivedAt: string }
  | { kind: "inquiry"; number: string; receivedAt: string };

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
          mail = formatAdminNotice(
            {
              kind: notice.kind,
              number: notice.number,
              amount: notice.amount,
              productName: details.productName,
              receivedAt: details.receivedAt,
            },
            productionOrigin,
          );
        } else {
          mail = formatAdminNotice(notice, productionOrigin);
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
