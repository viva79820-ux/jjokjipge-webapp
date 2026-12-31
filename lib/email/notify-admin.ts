import "server-only";

import { after } from "next/server";
import { productionOrigin } from "@/lib/site-origin";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  formatAdminNotice,
  type CardAdminNoticeMessage,
} from "./admin-notice-message";
import { sendResendMail } from "./send-resend";

type PaidDetails = { productName: string; amount: number; receivedAt: string };

type CardNotice = { paymentMethod: "card"; orderId: string } & (
  | { kind: "reservation" | "shop" | "saju-report" }
  | { kind: "saju-chat"; issueFailed: boolean }
);

type AdminNotice =
  | CardNotice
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

async function loadCardDetails(
  notice: CardNotice,
): Promise<CardAdminNoticeMessage | null> {
  const db = createAdminClient();
  const { kind, orderId, paymentMethod } = notice;

  switch (kind) {
    case "reservation": {
      const { data, error } = await db
        .from("reservations")
        .select(
          "reservation_no,product_name,price,starts_at,created_at,counselors(name)",
        )
        .eq("id", orderId)
        .maybeSingle<{
          reservation_no: string;
          product_name: string;
          price: number;
          starts_at: string;
          created_at: string;
          counselors: { name: string } | null;
        }>();
      if (error || !data?.counselors) return null;
      return {
        kind,
        paymentMethod,
        number: data.reservation_no,
        productName: data.product_name,
        amount: data.price,
        counselorName: data.counselors.name,
        startsAt: data.starts_at,
        receivedAt: data.created_at,
      };
    }
    case "shop": {
      const { data, error } = await db
        .from("orders")
        .select("order_no,total,created_at,order_items(product_name,quantity)")
        .eq("id", orderId)
        .order("line_no", { referencedTable: "order_items" })
        .maybeSingle();
      if (error || !data?.order_items.length) return null;
      return {
        kind,
        paymentMethod,
        number: data.order_no,
        amount: Number(data.total),
        productName: data.order_items
          .map((item) => `${item.product_name} × ${item.quantity}`)
          .join(", "),
        receivedAt: data.created_at,
      };
    }
    case "saju-report": {
      const { data, error } = await db
        .from("saju_orders")
        .select("order_no,product_name,amount,created_at")
        .eq("id", orderId)
        .maybeSingle();
      if (error || !data) return null;
      return {
        kind,
        paymentMethod,
        number: data.order_no,
        productName: data.product_name,
        amount: data.amount,
        receivedAt: data.created_at,
      };
    }
    case "saju-chat": {
      const { data, error } = await db
        .from("saju_chat_orders")
        .select("id,amount,created_at")
        .eq("id", orderId)
        .maybeSingle();
      if (error || !data) return null;
      return {
        kind,
        paymentMethod,
        number: data.id,
        productName: "AI 사주 대화 상담권",
        amount: data.amount,
        receivedAt: data.created_at,
        issueFailed: notice.issueFailed,
      };
    }
  }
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
        let idempotencyPrefix: string | undefined;
        if ("paymentMethod" in notice && notice.paymentMethod === "card") {
          const details = await loadCardDetails(notice);
          if (!details) {
            logFailure("details_failed");
            return;
          }
          mail = formatAdminNotice(details, productionOrigin);
          idempotencyPrefix = `admin-notice/card/${notice.kind}/${notice.orderId}`;
        } else if (notice.kind === "shop") {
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
          idempotencyPrefix = `admin-notice/shop/${notice.number}`;
        } else {
          mail = formatAdminNotice(notice, productionOrigin);
        }

        await Promise.all(
          addresses.map(async (to, index) => {
            try {
              // Separate requests need separate keys. The sorted slot contains no address.
              const idempotencyKey = idempotencyPrefix
                ? `${idempotencyPrefix}/${index + 1}`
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
