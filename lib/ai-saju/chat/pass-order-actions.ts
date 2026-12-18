"use server";

import "server-only";

import { randomUUID } from "node:crypto";

import { isAiSajuChatEnabled } from "@/lib/ai-saju/feature";
import { readBankTransferAccount } from "@/lib/payments/bank-account";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isSajuChatCharacterKey } from "./character-key";

const amount = 9_900;
const currency = "KRW";
const orderColumns = "id,payment_id,amount,currency";
const bankOrderColumns = "id,deposit_due_at";
const depositWindowMs = 24 * 60 * 60 * 1_000;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type ChatPassOrderRow = {
  id: string;
  payment_id: string;
  amount: number;
  currency: string;
};

type ChatPassOrderResult =
  | {
      ok: true;
      orderId: string;
      paymentId: string;
      amount: number;
      currency: "KRW";
    }
  | {
      ok: false;
      error: "disabled" | "invalid_request" | "login_required" | "order_failed";
    };

type CardPassPaymentMethod = "portone_test" | "kcp_test" | "kcp_live";
type KcpPassOrderResult =
  | {
      ok: true;
      orderId: string;
      orderNo: string;
      amount: number;
      productName: string;
    }
  | Extract<ChatPassOrderResult, { ok: false }>;

type BankPassOrderRow = { id: string; deposit_due_at: string };

type BankPassOrderResult =
  | { ok: true; orderId: string; depositDueAt: string }
  | {
      ok: false;
      error:
        | "disabled"
        | "invalid_request"
        | "invalid_depositor"
        | "login_required"
        | "account_unavailable"
        | "order_failed";
    };

function isRequestKey(value: unknown): value is string {
  return (
    typeof value === "string" && value.length === 36 && uuidPattern.test(value)
  );
}

function validatedDepositorName(value: unknown) {
  if (typeof value !== "string") return null;
  const name = value.trim();
  if (
    Array.from(name).length > 20 ||
    /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(name) ||
    !/[\p{L}\p{N}\p{P}\p{S}]/u.test(
      name.replace(/[\p{Default_Ignorable_Code_Point}\u2800]/gu, ""),
    )
  ) {
    return null;
  }
  return name;
}

async function createCardPassOrder(
  requestKey: unknown,
  paymentMethod: CardPassPaymentMethod | null,
): Promise<ChatPassOrderResult> {
  if (!isAiSajuChatEnabled()) return { ok: false, error: "disabled" };
  if (!isRequestKey(requestKey)) {
    return { ok: false, error: "invalid_request" };
  }
  const key = requestKey.toLowerCase();

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user?.id || user.is_anonymous) {
      return { ok: false, error: "login_required" };
    }
    if (!paymentMethod) return { ok: false, error: "disabled" };

    const paymentIdFor = (id: string) =>
      paymentMethod === "portone_test"
        ? `saju-chat-${id}`
        : `c${id.replaceAll("-", "")}`;
    const orders = createAdminClient().from("saju_chat_orders");
    const orderId = randomUUID();
    const { data: inserted, error: insertError } = await orders
      .upsert(
        {
          id: orderId,
          user_id: user.id,
          request_key: key,
          payment_id: paymentIdFor(orderId),
          amount,
          currency,
          payment_method: paymentMethod,
          payment_status: "pending",
        },
        { onConflict: "request_key", ignoreDuplicates: true },
      )
      .select(orderColumns)
      .maybeSingle<ChatPassOrderRow>();
    if (insertError) return { ok: false, error: "order_failed" };

    let order = inserted;
    if (!order) {
      // 중복 키는 변경하지 않는다. 본인의 대기 주문만 다시 반환한다.
      const { data, error } = await orders
        .select(orderColumns)
        .eq("request_key", key)
        .eq("user_id", user.id)
        .eq("payment_method", paymentMethod)
        .eq("payment_status", "pending")
        .maybeSingle<ChatPassOrderRow>();
      if (error) return { ok: false, error: "order_failed" };
      order = data;
    }

    if (
      !order ||
      order.payment_id !== paymentIdFor(order.id) ||
      order.amount !== amount ||
      order.currency !== currency
    ) {
      return { ok: false, error: "order_failed" };
    }

    return {
      ok: true,
      orderId: order.id,
      paymentId: order.payment_id,
      amount: order.amount,
      currency: order.currency,
    };
  } catch {
    return { ok: false, error: "order_failed" };
  }
}

export async function createSajuChatPassOrder(
  requestKey: unknown,
): Promise<ChatPassOrderResult> {
  return createCardPassOrder(requestKey, "portone_test");
}

export async function createSajuChatKcpPassOrder(
  requestKey: unknown,
): Promise<KcpPassOrderResult> {
  const env = process.env.KCP_ENV;
  const order = await createCardPassOrder(
    requestKey,
    env === "test" ? "kcp_test" : env === "live" ? "kcp_live" : null,
  );
  if (!order.ok) return order;
  return {
    ok: true,
    orderId: order.orderId,
    orderNo: order.paymentId,
    amount: order.amount,
    productName: "AI 사주 대화 상담권",
  };
}

export async function createSajuChatBankPassOrder(
  requestKey: unknown,
  depositorName: unknown,
  characterKey: unknown,
): Promise<BankPassOrderResult> {
  if (!isAiSajuChatEnabled()) return { ok: false, error: "disabled" };
  if (
    !isRequestKey(requestKey) ||
    typeof characterKey !== "string" ||
    !isSajuChatCharacterKey(characterKey)
  ) {
    return { ok: false, error: "invalid_request" };
  }
  const name = validatedDepositorName(depositorName);
  if (name === null) return { ok: false, error: "invalid_depositor" };

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user?.id || user.is_anonymous) {
      return { ok: false, error: "login_required" };
    }

    const key = requestKey.toLowerCase();
    const orders = createAdminClient().from("saju_chat_orders");
    const accountReady = readBankTransferAccount().status === "confirmed";
    if (accountReady) {
      const now = Date.now();
      const { data, error } = await orders
        .upsert(
          {
            user_id: user.id,
            request_key: key,
            payment_method: "bank_transfer",
            payment_id: null,
            payment_status: "pending",
            amount,
            currency,
            depositor_name: name,
            character_key: characterKey,
            created_at: new Date(now).toISOString(),
            deposit_due_at: new Date(now + depositWindowMs).toISOString(),
          },
          { onConflict: "request_key", ignoreDuplicates: true },
        )
        .select(bankOrderColumns)
        .maybeSingle<BankPassOrderRow>();
      if (error) return { ok: false, error: "order_failed" };
      if (data) {
        return {
          ok: true,
          orderId: data.id,
          depositDueAt: data.deposit_due_at,
        };
      }
    }

    // 계좌 설정이 빠졌더라도 이미 만든 주문은 같은 주소에서 확인한다.
    const { data, error } = await orders
      .select(bankOrderColumns)
      .eq("request_key", key)
      .eq("user_id", user.id)
      .eq("payment_method", "bank_transfer")
      .maybeSingle<BankPassOrderRow>();
    if (error) return { ok: false, error: "order_failed" };
    if (data) {
      return { ok: true, orderId: data.id, depositDueAt: data.deposit_due_at };
    }
    return {
      ok: false,
      error: accountReady ? "order_failed" : "account_unavailable",
    };
  } catch {
    return { ok: false, error: "order_failed" };
  }
}
