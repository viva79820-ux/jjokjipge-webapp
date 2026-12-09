import type { BankTransferConfig } from "@/lib/bank-transfer-config";

export type OrderLineInput = {
  productId: string;
  quantity: number;
};

export type OrderStatus =
  | "pending_payment"
  | "payment_confirmed"
  | "shipping"
  | "completed"
  | "cancelled";

export type OrderSuccess = {
  orderNo: string;
  subtotal: number;
  shippingFee: number;
  requiresShipping: boolean;
  total: number;
  status: OrderStatus;
  replayed: boolean;
  bank?: BankTransferConfig;
};

export type OrderField =
  | "name"
  | "phone"
  | "email"
  | "postalCode"
  | "addressLine1"
  | "addressLine2"
  | "items"
  | "privacyConsent"
  | "birthYear"
  | "birthMonth"
  | "birthDay"
  | "calendar"
  | "birthHour"
  | "birthMinute"
  | "birthTimeUnknown"
  | "gender"
  | "question"
  | "consultConsent"
  | "withdrawalAcknowledgment";

export type OrderState = {
  errors?: Partial<Record<OrderField, string>>;
  message?: string;
  success?: OrderSuccess;
};
