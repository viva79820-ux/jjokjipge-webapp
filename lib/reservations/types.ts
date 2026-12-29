import type { BankTransferConfig } from "@/lib/bank-transfer-config";

export type BookingSuccess = {
  reservationNo: string;
  counselorName: string;
  productName: string;
  startsAt: string;
  endsAt: string;
  price: number;
} & (
  | { paymentMethod: "bank_transfer"; bank: BankTransferConfig }
  | { paymentMethod: "points" }
);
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
  // 화면 금액과 상품 가격이 다를 때, 저장하지 않고 확인받을 현재 가격.
  priceReview?: {
    productId: string;
    price: number;
  };
};
