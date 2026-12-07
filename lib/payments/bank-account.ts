import "server-only";

import {
  preparingBankTransfer,
  type BankTransferConfig,
} from "@/lib/bank-transfer-config";

export const bankTransferBankNameEnv = "BANK_TRANSFER_BANK_NAME";
export const bankTransferAccountNumberEnv = "BANK_TRANSFER_ACCOUNT_NUMBER";
export const bankTransferAccountHolderEnv = "BANK_TRANSFER_ACCOUNT_HOLDER";

type EnvSource = {
  [key: string]: string | undefined;
};

function field(value: string | undefined, maximum: number) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || text.length > maximum) return null;
  if (/[\u0000-\u001F\u007F]/.test(text)) return null;
  return text;
}

function accountNumber(value: string | undefined) {
  const text = field(value, 30);
  if (!text || !/^[0-9]+(?:-[0-9]+)*$/.test(text)) return null;
  const digits = text.replace(/-/g, "");
  if (digits.length < 8 || digits.length > 20) return null;
  return text;
}

// 값은 로그에 남기지 않는다. 은행·계좌번호·예금주가 모두 있을 때만 안내한다.
export function readBankTransferAccount(
  env: EnvSource = process.env,
): BankTransferConfig {
  const bankName = field(env[bankTransferBankNameEnv], 40);
  const number = accountNumber(env[bankTransferAccountNumberEnv]);
  const holder = field(env[bankTransferAccountHolderEnv], 40);
  if (!bankName || !number || !holder) return preparingBankTransfer;
  return {
    status: "confirmed",
    bankName,
    accountNumber: number,
    holder,
  };
}
