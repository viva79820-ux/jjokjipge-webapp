-- AI 사주 결과지 주문에 포트원 실결제 수단을 허용한다.
alter table public.saju_orders
  drop constraint saju_orders_payment_method_check,
  add constraint saju_orders_payment_method_check
    check (payment_method in ('portone_test', 'bank_transfer', 'portone_live'));

-- 되돌리기. portone_live 주문이 하나라도 있으면 제약 복원이 실패한다.
-- 실결제 주문을 삭제하거나 결제 수단을 바꾸지 않는다.
-- alter table public.saju_orders
--   drop constraint saju_orders_payment_method_check,
--   add constraint saju_orders_payment_method_check
--     check (payment_method in ('portone_test', 'bank_transfer'));
