import type { BankTransferConfig } from "@/lib/bank-transfer-config";

export type BookingSuccess = {
  reservationNo: string;
  counselorName: string;
  productName: string;
  startsAt: string;
  endsAt: string;
  price: number;
  paymentMethod: "bank_transfer";
  bank: BankTransferConfig;
};
export type BookingState = {
  errors?: Partial<
    Record<
      | "name"
      | "phone"
      | "email"
      | "depositor"
      | "paymentMethod"
      | "refundConsent"
      | "privacyConsent"
      | "startsAt"
      | "productId"
      | "counselorSlug",
      string
    >
  >;
  message?: string;
  success?: BookingSuccess;
};
