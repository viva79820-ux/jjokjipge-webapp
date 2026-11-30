export const orderConfig = {
  maxLines: 30,
  maxQuantity: 99,
  // 저장되는 배송비는 create_shop_order가 상품 배송비의 최댓값으로 계산한다.
  shippingFee: 0,
} as const;
