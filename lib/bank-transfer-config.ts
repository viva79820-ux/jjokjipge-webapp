export type BankTransferConfig =
  | {
      status: "preparing";
      notice: "[입금 계좌 준비 중]";
    }
  | {
      status: "confirmed";
      bankName: string;
      accountNumber: string;
      holder: string;
    };

// 계좌번호는 이 파일에 두지 않는다. 서버가 배포 환경변수에서 읽는다.
export const preparingBankTransfer: BankTransferConfig = {
  status: "preparing",
  notice: "[입금 계좌 준비 중]",
};
