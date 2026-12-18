"use server";

import { cookies } from "next/headers";
import { registerKcpLitePay } from "@/lib/payments/kcp";
import { productionOrigin, publicAbsoluteOrigin } from "@/lib/site-origin";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { abandonShopKcpOrder } from "./kcp-confirm";
import { createShopKcpOrder as placeShopKcpOrder } from "./kcp-order";

type KcpMethod = "kcp_test" | "kcp_live";
type CheckoutResult =
  | { ok: true; payUrl: string; fields: Record<string, string> }
  | { ok: false; message: string };

export type ShopKcpPayReceipt = {
  orderNo: string;
  subtotal: number;
  shippingFee: number;
  requiresShipping: boolean;
  total: number;
  testPayment: boolean;
};

export type ShopKcpPayReturnView = {
  result: "paid" | "failed" | "unknown";
  title: string;
  message: string;
  receipt: ShopKcpPayReceipt | null;
};

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const orderNumberPattern =
  /^O-\d{8}-(?:\d{3}[1-9]|\d{2}[1-9]\d|\d[1-9]\d{2}|[1-9]\d{3,9})$/;
const checkoutCookie = "shop_kcp_checkout";
const unavailable = "카드 결제가 아직 준비되지 않았어요.";
const invalidOrder = "카드 결제를 진행할 수 있는 주문을 찾지 못했어요.";
const registrationFailed =
  "카드 결제창을 열지 못했어요. 잠시 뒤 다시 시도해 주세요.";
const hiddenOrder = "주문 내용은 이 화면에서 확인할 수 없어요.";
const paidTitle = "결제가 완료되었어요";
const failedTitle = "결제가 완료되지 않았어요";
const unknownView: ShopKcpPayReturnView = {
  result: "unknown",
  title: "결제",
  message: "결제 정보를 확인하지 못했어요.",
  receipt: null,
};
const failureMessages = {
  cancelled: "결제를 취소했어요.",
  approve_failed: "카드 결제를 승인하지 못했어요. 결제 내역을 확인해 주세요.",
  amount_mismatch: "결제 금액이 주문과 달라요. 고객센터에 문의해 주세요.",
  save_failed:
    "결제 결과를 저장하지 못했어요. 다시 결제하기 전에 고객센터에 문의해 주세요.",
  invalid: "결제 정보를 확인하지 못했어요.",
} as const;

function isUuid(value: unknown): value is string {
  return typeof value === "string" && uuidPattern.test(value);
}

function won(value: unknown, allowZero = false) {
  const amount =
    typeof value === "string" && /^\d+(?:\.0+)?$/.test(value)
      ? Number(value)
      : value;
  if (typeof amount !== "number" || !Number.isSafeInteger(amount)) return null;
  if (amount < 0 || (!allowZero && amount <= 0)) return null;
  return amount;
}

export async function getShopKcpCheckoutMethod(): Promise<KcpMethod | null> {
  switch (process.env.KCP_ENV) {
    case "test":
      return "kcp_test";
    case "live":
      return "kcp_live";
    default:
      return null;
  }
}

export async function createShopKcpOrder(form: FormData) {
  return placeShopKcpOrder(form);
}

async function sessionUserId() {
  try {
    const auth = await createClient();
    const { data, error } = await auth.auth.getClaims();
    if (error || !data?.claims) return null;
    const subject = data.claims.sub;
    return typeof subject === "string" &&
      uuidPattern.test(subject.toLowerCase())
      ? subject.toLowerCase()
      : null;
  } catch {
    return null;
  }
}

async function productName(
  db: ReturnType<typeof createAdminClient>,
  orderId: string,
) {
  const fallback = "천사샵 주문";
  try {
    const { data, error } = await db
      .from("order_items")
      .select("product_name")
      .eq("order_id", orderId)
      .order("line_no");
    if (error || !Array.isArray(data)) return fallback;
    const names = data
      .map((row) =>
        typeof row.product_name === "string" ? row.product_name.trim() : "",
      )
      .filter(Boolean);
    if (!names.length) return fallback;
    const label =
      names.length > 1 ? `${names[0]} 외 ${names.length - 1}종` : names[0];
    return label.length <= 100 ? label : fallback;
  } catch {
    return fallback;
  }
}

export async function startShopKcpCheckout(input: {
  orderId: string;
  device: "web" | "mobile";
}): Promise<CheckoutResult> {
  const { orderId: rawOrderId, device } = input ?? {};
  const orderId =
    typeof rawOrderId === "string" ? rawOrderId.toLowerCase() : "";
  if (!isUuid(orderId) || (device !== "web" && device !== "mobile")) {
    return { ok: false, message: invalidOrder };
  }
  const method = await getShopKcpCheckoutMethod();
  if (!method) return { ok: false, message: unavailable };

  try {
    const db = createAdminClient();
    const { data: order, error } = await db
      .from("orders")
      .select("payment_method, status, kcp_order_no, total, user_id")
      .eq("id", orderId)
      .maybeSingle();
    const orderNo = `s${orderId.replaceAll("-", "")}`;
    const amount = won(order?.total);
    const owner =
      typeof order?.user_id === "string" ? order.user_id.toLowerCase() : null;
    if (
      error ||
      !order ||
      order.payment_method !== method ||
      order.status !== "pending_payment" ||
      order.kcp_order_no !== orderNo ||
      amount === null ||
      (owner !== null && owner !== (await sessionUserId()))
    ) {
      return { ok: false, message: error ? registrationFailed : invalidOrder };
    }

    const origin = publicAbsoluteOrigin() ?? productionOrigin;
    const failUrl = new URL("/shop/order/pay/return", origin);
    failUrl.search = new URLSearchParams({
      order: orderId,
      result: "failed",
      code: "approve_failed",
    }).toString();
    // 결제 금액은 손님이 보낸 값이 아니라 저장된 주문 금액이다.
    const registration = await registerKcpLitePay({
      orderNo,
      amount,
      productName: await productName(db, orderId),
      payMethod: "CARD",
      regType: device,
      returnUrl: `${origin}/api/kcp/return`,
      failUrl: failUrl.href,
    });
    if (!registration.ok) return { ok: false, message: registrationFailed };

    (await cookies()).set(checkoutCookie, orderId, {
      httpOnly: true,
      sameSite: "lax",
      // Vercel은 https라 Secure로 심는다. 로컬 http에서는 브라우저가 Secure 쿠키를 거절할 수 있다.
      secure:
        process.env.NODE_ENV === "production" && Boolean(process.env.VERCEL),
      path: "/shop",
      maxAge: 15 * 60,
    });
    return {
      ok: true,
      payUrl: registration.payUrl,
      fields: {
        approval_key: registration.approvalKey,
        ordr_idxx: orderNo,
        shop_user_id: owner ?? orderNo,
      },
    };
  } catch {
    return { ok: false, message: registrationFailed };
  }
}

function failureCopy(code: string | undefined) {
  if (code && Object.hasOwn(failureMessages, code)) {
    return failureMessages[code as keyof typeof failureMessages];
  }
  return failureMessages.invalid;
}

function paidStatus(status: unknown) {
  return (
    status === "payment_confirmed" ||
    status === "shipping" ||
    status === "completed"
  );
}

function receiptFrom(
  order: {
    order_no?: unknown;
    payment_method?: unknown;
    subtotal?: unknown;
    shipping_fee?: unknown;
    requires_shipping?: unknown;
    total?: unknown;
  } | null,
  visible: boolean,
): ShopKcpPayReceipt | null {
  if (!visible || !order || !orderNumberPattern.test(String(order.order_no))) {
    return null;
  }
  const total = won(order.total);
  const subtotal = won(order.subtotal);
  const shippingFee = won(order.shipping_fee, true);
  if (
    total === null ||
    subtotal === null ||
    shippingFee === null ||
    typeof order.requires_shipping !== "boolean"
  ) {
    return null;
  }
  return {
    orderNo: String(order.order_no),
    subtotal,
    shippingFee,
    requiresShipping: order.requires_shipping,
    total,
    testPayment: order.payment_method === "kcp_test",
  };
}

export async function readShopKcpPayReturn(query: {
  order?: string;
  result?: string;
  code?: string;
}): Promise<ShopKcpPayReturnView> {
  const orderId =
    typeof query?.order === "string" ? query.order.toLowerCase() : "";
  const result = query?.result;
  if (!isUuid(orderId) || (result !== "paid" && result !== "failed")) {
    return unknownView;
  }

  const cookieMatches =
    (await cookies()).get(checkoutCookie)?.value === orderId;
  // 주문 id는 복귀 주소에 보인다. 대기 취소는 결제창을 연 브라우저의 쿠키가 같을 때만 한다.
  if (result === "failed" && cookieMatches) {
    await abandonShopKcpOrder({ orderNo: `s${orderId.replaceAll("-", "")}` });
  }

  try {
    const userId = await sessionUserId();
    const { data: order, error } = await createAdminClient()
      .from("orders")
      .select(
        "order_no, user_id, status, payment_method, total, subtotal, shipping_fee, requires_shipping",
      )
      .eq("id", orderId)
      .maybeSingle();
    if (error) {
      return result === "paid"
        ? {
            result,
            title: "결제",
            message: "결제 완료를 확인하지 못했어요.",
            receipt: null,
          }
        : {
            result,
            title: failedTitle,
            message: cookieMatches
              ? failureCopy(query.code)
              : `${failureCopy(query.code)} ${hiddenOrder}`,
            receipt: null,
          };
    }
    const owner =
      typeof order?.user_id === "string" ? order.user_id.toLowerCase() : null;
    const visible = cookieMatches || (owner !== null && owner === userId);
    const kcpOrder =
      order?.payment_method === "kcp_test" ||
      order?.payment_method === "kcp_live";
    if (result === "paid") {
      const receipt =
        visible && paidStatus(order?.status) && kcpOrder
          ? receiptFrom(order, true)
          : null;
      if (!receipt) {
        return {
          result,
          title: visible ? "결제" : paidTitle,
          message: visible ? "결제 완료를 확인하지 못했어요." : hiddenOrder,
          receipt: null,
        };
      }
      return {
        result,
        title: paidTitle,
        message: "카드 결제가 완료되었어요.",
        receipt,
      };
    }
    return {
      result,
      title: failedTitle,
      message: visible
        ? failureCopy(query.code)
        : `${failureCopy(query.code)} ${hiddenOrder}`,
      receipt: receiptFrom(order, visible && kcpOrder),
    };
  } catch {
    return result === "failed"
      ? {
          result,
          title: failedTitle,
          message: cookieMatches
            ? failureCopy(query.code)
            : `${failureCopy(query.code)} ${hiddenOrder}`,
          receipt: null,
        }
      : {
          result: "paid",
          title: "결제",
          message: "결제 완료를 확인하지 못했어요.",
          receipt: null,
        };
  }
}
