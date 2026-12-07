import {
  preparingBankTransfer,
  type BankTransferConfig,
} from "@/lib/bank-transfer-config";

export function BankTransferAccount({
  account = preparingBankTransfer,
}: {
  account?: BankTransferConfig;
}) {
  if (account.status === "preparing") {
    return <p className="mt-2 font-bold text-foreground">{account.notice}</p>;
  }

  return (
    <div className="mt-2">
      <p className="break-words">
        {account.bankName} {account.accountNumber}
      </p>
      <p className="break-words">예금주: {account.holder}</p>
    </div>
  );
}
