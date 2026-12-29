"use server";

import "server-only";

import { after } from "next/server";
import { isPointsEnabled } from "@/lib/points/feature";
import { getMemberPointSummary } from "@/lib/points/member";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAiSajuEnabled } from "./feature";
import { targetYearFor } from "./order-data";
import { parseSajuOrderForm, type SajuOrderErrors } from "./order-rules";
import { generateSajuReport } from "./report";
import { getSajuSessionUserId } from "./report-view";
import {
  isSajuStartProductSlug,
  SAJU_START_CHARACTERS,
  type SajuStartProductSlug,
} from "./start-products";

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const unavailableMessage = "지금은 포인트로 결제할 수 없어요.";
const invalidMessage = "입력한 내용을 확인해 주세요.";
const productMessage =
  "지금은 이 상품을 주문할 수 없어요. 상품을 다시 골라 주세요.";
const priceMessage =
  "결제 포인트가 바뀌었어요. 새 금액을 확인한 뒤 다시 눌러 주세요.";
const unconfirmed = {
  ok: false,
  code: "unconfirmed",
  message: "결제 결과를 받지 못했어요. 결제 확인하기를 눌러 주세요.",
} as const;

type PointOrderResult =
  | { ok: true; orderId: string }
  | {
      ok: false;
      code: "unconfirmed" | "unavailable" | "rejected";
      message: string;
      errors?: SajuOrderErrors;
      currentAmount?: number;
      balance?: number | null;
    };

async function memberBalance(userId: string) {
  const summary = await getMemberPointSummary(userId);
  return summary.ok && Number.isSafeInteger(summary.data.totalBalance)
    ? summary.data.totalBalance
    : null;
}

export async function getSajuPointBalance(): Promise<number | null> {
  if (!isPointsEnabled()) return null;
  try {
    const userId = await getSajuSessionUserId();
    return userId ? await memberBalance(userId) : null;
  } catch {
    return null;
  }
}

function readFormField(form: FormData, key: string) {
  const values = form.getAll(key);
  return values.length === 1 && typeof values[0] === "string"
    ? values[0]
    : null;
}

function readProduct(
  db: ReturnType<typeof createAdminClient>,
  slug: SajuStartProductSlug,
) {
  // DB 함수가 기존 주문을 먼저 확인하므로 여기서는 숨긴 상품도 찾는다.
  return db
    .from("saju_products")
    .select("id, price")
    .eq("slug", slug)
    .eq("character_key", SAJU_START_CHARACTERS[slug])
    .maybeSingle();
}

function scheduleReport(
  db: ReturnType<typeof createAdminClient>,
  orderId: string,
  replayed: boolean,
) {
  after(async () => {
    try {
      if (replayed) {
        const { data, error } = await db
          .from("saju_orders")
          .select("report_status")
          .eq("id", orderId)
          .eq("payment_status", "paid")
          .maybeSingle();
        if (error) console.error("saju-point-order-report-status");
        if (data?.report_status !== "none") return;
      }
      await generateSajuReport(orderId);
    } catch {
      console.error("saju-point-order-report");
    }
  });
}

export async function createSajuPointOrder(
  form: FormData,
): Promise<PointOrderResult> {
  if (!isPointsEnabled() || !isAiSajuEnabled()) {
    return { ok: false, code: "unavailable", message: unavailableMessage };
  }
  if (!(form instanceof FormData)) {
    return { ok: false, code: "rejected", message: invalidMessage };
  }
  const requestKey = readFormField(form, "requestKey");
  const expected = readFormField(form, "expectedAmount");
  const amount = Number(expected);
  if (
    !requestKey ||
    !uuidPattern.test(requestKey) ||
    String(amount) !== expected ||
    !Number.isSafeInteger(amount) ||
    amount < 1 ||
    amount > 10_000_000
  ) {
    return { ok: false, code: "rejected", message: invalidMessage };
  }
  const fields = Object.fromEntries(
    Array.from(new Set(form.keys()), (key) => [key, readFormField(form, key)]),
  );
  const parsed = parseSajuOrderForm(fields);
  if (!parsed.ok) {
    return {
      ok: false,
      code: "rejected",
      message: invalidMessage,
      errors: parsed.errors,
    };
  }
  const {
    productSlug,
    customerName,
    customerPhone,
    gender,
    birthInput,
    chart,
    consentVersion,
  } = parsed.value;
  if (!isSajuStartProductSlug(productSlug)) {
    return { ok: false, code: "rejected", message: productMessage };
  }

  try {
    const userId = await getSajuSessionUserId();
    if (!userId) {
      return {
        ok: false,
        code: "unavailable",
        message: "로그인한 뒤 포인트로 결제해 주세요.",
      };
    }
    const db = createAdminClient();
    const { data: product, error: productError } = await readProduct(
      db,
      productSlug,
    );
    if (productError) return unconfirmed;
    if (!product) {
      return { ok: false, code: "rejected", message: productMessage };
    }

    const { data, error } = await db.rpc("create_point_saju_order", {
      p_request_key: requestKey.toLowerCase(),
      p_user_id: userId,
      p_product_id: product.id,
      p_amount: amount,
      p_target_year: targetYearFor(productSlug),
      p_customer_name: customerName,
      p_customer_phone: customerPhone,
      p_gender: gender,
      p_birth_input: birthInput,
      p_chart: chart,
      p_chart_version: chart.version,
      p_consent_version: consentVersion,
    });
    if (error) {
      if (error.code === "PGRST202") {
        return { ok: false, code: "unavailable", message: unavailableMessage };
      }
      switch (error.message) {
        case "POINT_BALANCE_INSUFFICIENT":
          return {
            ok: false,
            code: "rejected",
            message: "보유 포인트가 부족해요.",
            balance: await memberBalance(userId),
          };
        case "POINT_PRODUCT_UNAVAILABLE":
          return { ok: false, code: "rejected", message: productMessage };
        case "POINT_PRICE_CHANGED": {
          const current = await readProduct(db, productSlug);
          const price = current.data?.price;
          if (!Number.isSafeInteger(price) || price < 1 || price > 10_000_000) {
            return { ok: false, code: "rejected", message: productMessage };
          }
          return {
            ok: false,
            code: "rejected",
            message: priceMessage,
            currentAmount: price,
          };
        }
        case "POINT_REQUEST_CONFLICT":
          return {
            ok: false,
            code: "rejected",
            message:
              "같은 요청으로 결제할 수 없어요. 내 정보에서 주문을 확인해 주세요.",
          };
        case "POINT_INVALID_INPUT":
          return { ok: false, code: "rejected", message: invalidMessage };
        case "POINT_MEMBER_NOT_FOUND":
          return {
            ok: false,
            code: "unavailable",
            message: unavailableMessage,
          };
        default:
          return unconfirmed;
      }
    }
    const order = Array.isArray(data) && data.length === 1 ? data[0] : null;
    if (
      typeof order?.order_id !== "string" ||
      !uuidPattern.test(order.order_id) ||
      typeof order.replayed !== "boolean"
    ) {
      return unconfirmed;
    }
    try {
      scheduleReport(db, order.order_id, order.replayed);
    } catch {
      // 결과지 예약이 실패해도 이미 끝난 결제는 그대로 둔다.
      console.error("saju-point-order-report-schedule");
    }
    return { ok: true, orderId: order.order_id };
  } catch {
    return unconfirmed;
  }
}
