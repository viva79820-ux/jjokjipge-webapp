"use server";

import { parseSajuDepositorName } from "@/lib/ai-saju/order-rules";
import type { BankTransferConfig } from "@/lib/bank-transfer-config";
import { scheduleAdminNotice } from "@/lib/email/notify-admin";
import { getConfirmedUser } from "@/lib/member-auth/session";
import { readBankTransferAccount } from "@/lib/payments/bank-account";
import {
  formatPointChargeTime,
  isPointChargeAmount,
  isPointChargeEnabled,
  type PointChargeReceipt,
} from "@/lib/points/charge";
import { createAdminClient } from "@/lib/supabase/admin";

export type PointChargeInput = {
  requestKey: string;
  amount: number;
  expectedBonusPoints: number;
  depositorName: string;
};

export type PointChargeResult =
  | {
      status: "created";
      receipt: PointChargeReceipt;
      account: Extract<BankTransferConfig, { status: "confirmed" }>;
    }
  | {
      status: "blocked" | "rejected" | "bonus_changed" | "retry";
      message: string;
    };

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const invalidInput = "충전 금액과 입금자명을 다시 확인해 주세요.";
const unknownResult = {
  status: "retry",
  message: "주문 결과를 받지 못했어요. 같은 요청 번호로 다시 확인해 주세요.",
} as const;

export async function createPointChargeOrder(
  input: unknown,
): Promise<PointChargeResult> {
  if (!isPointChargeEnabled()) {
    return { status: "blocked", message: "포인트 충전을 이용할 수 없어요." };
  }

  if (!input || typeof input !== "object") {
    return { status: "rejected", message: invalidInput };
  }
  const { requestKey, amount, expectedBonusPoints, depositorName } =
    input as Record<string, unknown>;
  if (
    typeof requestKey !== "string" ||
    requestKey.length !== 36 ||
    !uuid.test(requestKey) ||
    !isPointChargeAmount(amount) ||
    typeof expectedBonusPoints !== "number" ||
    !Number.isInteger(expectedBonusPoints) ||
    expectedBonusPoints < 0 ||
    expectedBonusPoints > 2_147_483_647
  ) {
    return { status: "rejected", message: invalidInput };
  }
  const name = parseSajuDepositorName(depositorName);
  if (!name.ok) return { status: "rejected", message: name.message };

  try {
    const member = await getConfirmedUser();
    if (member.status !== "ok") {
      return {
        status: "blocked",
        message: "로그인한 회원만 충전할 수 있어요.",
      };
    }

    const account = readBankTransferAccount();
    if (account.status !== "confirmed") {
      return {
        status: "blocked",
        message: "입금 계좌를 준비하고 있어요. 잠시 후 다시 시도해 주세요.",
      };
    }

    const { data, error } = await createAdminClient()
      .rpc("create_point_charge_order", {
        p_request_key: requestKey.toLowerCase(),
        p_user_id: member.id,
        p_amount: amount,
        p_expected_bonus_points: expectedBonusPoints,
        p_depositor_name: name.value,
      })
      .single();
    if (error) {
      switch (error.message) {
        case "POINT_CHARGE_BONUS_CHANGED":
          return {
            status: "bonus_changed",
            message:
              "보너스가 바뀌었어요. 새 포인트를 확인하고 다시 주문해 주세요.",
          };
        case "POINT_REQUEST_CONFLICT":
          return {
            status: "rejected",
            message:
              "이미 사용한 요청 번호예요. 최근 충전 주문을 확인해 주세요.",
          };
        case "POINT_INVALID_INPUT":
          return { status: "rejected", message: invalidInput };
        case "POINT_MEMBER_NOT_FOUND":
          return {
            status: "rejected",
            message: "회원 정보를 확인할 수 없어요.",
          };
        default:
          return unknownResult;
      }
    }
    const row = data as Record<string, unknown> | null;
    if (
      !row ||
      typeof row.order_no !== "string" ||
      !row.order_no ||
      row.amount !== amount ||
      row.bonus_points !== expectedBonusPoints ||
      typeof row.deposit_due_at !== "string"
    ) {
      return unknownResult;
    }
    const dueAtLabel = formatPointChargeTime(row.deposit_due_at);
    if (row.replayed === false) {
      // DB는 접수 시각에 정확히 24시간을 더해 입금 기한을 반환한다.
      const receivedAt = new Date(
        Date.parse(row.deposit_due_at) - 24 * 60 * 60 * 1000,
      ).toISOString();
      scheduleAdminNotice({
        kind: "point-charge",
        number: row.order_no,
        amount,
        receivedAt,
      });
    }
    return {
      status: "created",
      receipt: {
        orderNo: row.order_no,
        amount,
        depositorName: name.value,
        dueAtLabel,
      },
      account,
    };
  } catch {
    return unknownResult;
  }
}
