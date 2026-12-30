"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "./auth";
import {
  isPointChargeId,
  readPointChargeOrder,
  readPointChargeRefunds,
  type RefundCommand,
  type RefundResult,
  type RefundState,
} from "./point-charge-refunds";

const denied = {
  kind: "unavailable",
  message: "관리자만 충전 환불을 처리할 수 있습니다.",
} satisfies RefundState;
const readFailed = {
  kind: "unavailable",
  message: "충전 주문을 다시 읽지 못했습니다.",
} satisfies RefundState;
const invalid = {
  kind: "settled",
  ok: false,
  message: "환불 입력 내용을 확인해 주세요.",
} satisfies RefundResult;

function isAmount(value: number) {
  return Number.isInteger(value) && value > 0 && value <= 2_147_483_647;
}

function normalize(command: RefundCommand): RefundCommand | null {
  if (!command || !isPointChargeId(command.refundId)) return null;
  const refundId = command.refundId.toLowerCase();
  if (command.kind === "prepare") {
    if (typeof command.reason !== "string" || !isAmount(command.amount))
      return null;
    const reason = command.reason.trim();
    return reason && [...reason].length <= 500 && !reason.includes("\0")
      ? { kind: "prepare", refundId, amount: command.amount, reason }
      : null;
  }
  if (command.kind === "complete") {
    if (
      typeof command.reference !== "string" ||
      [...command.reference].length > 120 ||
      /[\p{Cc}\u2028\u2029]/u.test(command.reference) ||
      !isAmount(command.amount)
    )
      return null;
    const reference = command.reference.trim();
    return reference
      ? { kind: "complete", refundId, amount: command.amount, reference }
      : null;
  }
  return command.kind === "cancel" && command.confirmed === true
    ? { kind: "cancel", refundId, confirmed: true }
    : null;
}

async function currentState(
  db: ReturnType<typeof createAdminClient>,
  orderId: string,
): Promise<RefundState> {
  const result = await readPointChargeOrder(db, orderId);
  return result.kind === "ok" && result.order
    ? readPointChargeRefunds(db, result.order)
    : readFailed;
}

export async function reloadPointChargeRefund(
  orderId: string,
): Promise<RefundState> {
  if (!(await requireAdmin())) return denied;
  if (!isPointChargeId(orderId)) return readFailed;
  try {
    return await currentState(createAdminClient(), orderId);
  } catch {
    return readFailed;
  }
}

function refusal(kind: RefundCommand["kind"], message: string, code: string) {
  switch (message) {
    case "POINT_INVALID_INPUT":
      return invalid.message;
    case "POINT_CHARGE_REFUND_CHANGED":
      return kind === "complete"
        ? "실제 송금액이 확정 금액과 다릅니다. 은행 거래 내역을 확인해 주세요."
        : "환불 견적이 바뀌었습니다. 새 금액을 확인한 뒤 다시 시작해 주세요.";
    case "POINT_CHARGE_REFUND_NOTHING":
      return "돌려줄 금액이 없습니다.";
    case "POINT_CHARGE_REFUND_INVALID_STATE":
      return "주문이나 환불 상태가 바뀌었습니다. 현재 기록을 확인해 주세요.";
    case "POINT_REQUEST_CONFLICT":
      return kind === "complete"
        ? "이미 사용한 거래번호이거나 기존 송금 기록과 다릅니다. 은행 거래 내역과 현재 환불 기록을 확인해 주세요."
        : "기존 환불 요청과 일치하지 않습니다. 현재 기록을 확인해 주세요.";
  }
  if (["PGRST202", "PGRST205", "42883", "42P01", "42501"].includes(code)) {
    return "환불 기능을 사용할 수 없습니다. 지금은 이 화면에서 처리할 수 없습니다.";
  }
  return null;
}

export async function submitPointChargeRefund(
  orderId: string,
  input: RefundCommand,
): Promise<RefundResult> {
  const admin = await requireAdmin();
  if (!admin)
    return {
      kind: "settled",
      ok: false,
      message: denied.message,
      state: denied,
    };
  if (!isPointChargeId(orderId)) return invalid;
  const command = normalize(input);
  if (!command) return invalid;

  try {
    const db = createAdminClient();
    if (command.kind !== "prepare") {
      // Check the order binding without filtering status: terminal rows can replay.
      const { data: target, error } = await db
        .from("point_charge_refunds")
        .select("id")
        .eq("order_id", orderId)
        .eq("id", command.refundId)
        .maybeSingle();
      if (error) return { kind: "retry" };
      if (!target) {
        return {
          kind: "settled",
          ok: false,
          message: "이 주문의 환불 기록을 찾지 못했습니다.",
          state: await currentState(db, orderId),
        };
      }
    }

    const common = { p_refund_id: command.refundId, p_admin_id: admin.userId };
    const rpc =
      command.kind === "prepare"
        ? db.rpc("prepare_point_charge_refund", {
            ...common,
            p_order_id: orderId,
            p_expected_amount: command.amount,
            p_reason: command.reason,
          })
        : command.kind === "complete"
          ? db.rpc("complete_point_charge_refund", {
              ...common,
              p_bank_reference: command.reference,
              p_refunded_amount: command.amount,
            })
          : db.rpc("cancel_point_charge_refund", common);
    const { data, error } = await rpc.single<{
      refund_id: string;
      replayed: boolean;
    }>();
    if (error) {
      if (error.message === "POINT_ADMIN_REQUIRED") {
        return {
          kind: "settled",
          ok: false,
          message: denied.message,
          state: denied,
        };
      }
      const message = refusal(command.kind, error.message, error.code);
      if (!message) return { kind: "retry" };
      return {
        kind: "settled",
        ok: false,
        message,
        state: await currentState(db, orderId),
      };
    }
    if (
      data?.refund_id !== command.refundId ||
      typeof data.replayed !== "boolean"
    ) {
      return { kind: "retry" };
    }
    const state = await currentState(db, orderId);
    return {
      kind: "settled",
      ok: true,
      message: data.replayed
        ? "같은 요청은 이미 처리됐습니다. 현재 환불 상태를 확인해 주세요."
        : {
            prepare: "환불을 시작하고 포인트를 묶었습니다.",
            complete: "송금 기록을 저장했습니다.",
            cancel: "환불을 취소하고 포인트를 돌려줬습니다.",
          }[command.kind],
      state,
      newPreparation:
        command.kind === "prepare" && !data.replayed
          ? data.refund_id
          : undefined,
    };
  } catch {
    return { kind: "retry" };
  }
}
