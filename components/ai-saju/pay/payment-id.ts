const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function orderIdFromPaymentId(paymentId: string): string | null {
  if (typeof paymentId !== "string" || !paymentId.startsWith("saju-")) {
    return null;
  }
  const orderId = paymentId.slice("saju-".length).toLowerCase();
  if (!uuidPattern.test(orderId)) return null;
  return orderId;
}
