import type { OrderStatus } from "../types";

export type OrderPaymentMethod = "bank_transfer" | "card";

export function parseOrderPaymentMethod(
  value: unknown,
): OrderPaymentMethod | null {
  if (value === "bank_transfer") return value;
  if (value === "kcp_test" || value === "kcp_live") return "card";
  return null;
}

export type OrderLookupValues = {
  orderNo: string;
  email: string;
};

export type OrderLookupErrors = Partial<
  Record<keyof OrderLookupValues, string>
>;

export type OrderLookupItem = {
  name: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
};

export type OrderLookupResult = {
  orderNo: string;
  status: OrderStatus;
  paymentMethod: OrderPaymentMethod;
  items: OrderLookupItem[];
  subtotal: number;
  shippingFee: number;
  requiresShipping: boolean;
  total: number;
  postalCode: string | null;
  addressLine1: string | null;
  addressLine2?: string;
  trackingNumber?: string;
};

export type OrderLookupState = {
  errors?: OrderLookupErrors;
  message?: string;
  result?: OrderLookupResult;
};
