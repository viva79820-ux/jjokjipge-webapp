-- 마이그레이션 전에 한 행의 code가 SHOP_BOOKING_KCP_PREFLIGHT_OK인지 확인한다.
-- 예약의 card 건수는 확인용이다. 0이 아니어도 마이그레이션은 기존 행을 유지한다.
with checks as (
  select
    to_regprocedure('private.create_shop_order(uuid,uuid,text,text,text,text,text,text,numeric,jsonb)') is not null
    and to_regprocedure('private.create_shop_consult_order(uuid,uuid,text,text,text,text,text,text,numeric,jsonb,text,text,time,text,text)') is not null
    and exists (
      select 1 from pg_catalog.pg_trigger
      where tgrelid = 'public.orders'::regclass
        and tgfoid = to_regprocedure('private.enforce_order_transition()')
        and tgenabled in ('O', 'A')
    )
    and exists (
      select 1 from pg_catalog.pg_constraint
      where conrelid = 'public.reservations'::regclass and contype = 'x' and convalidated
    )
    and exists (
      select 1 from pg_catalog.pg_policy p
      join pg_catalog.pg_class c on c.oid = p.polrelid
      where p.polrelid = 'public.orders'::regclass and p.polname = 'orders_update_status_admin'
        and p.polcmd = 'w' and c.relrowsecurity
    )
    and (
      select count(*) = 1
      from pg_catalog.pg_constraint c
      join pg_catalog.pg_attribute a on a.attrelid = c.conrelid
      where c.conrelid = 'public.reservations'::regclass
        and c.contype = 'c' and c.convalidated
        and a.attname = 'payment_method' and not a.attisdropped
        and c.conkey = array[a.attnum]
    )
    and not has_any_column_privilege('service_role', 'public.orders', 'INSERT, UPDATE')
    as prerequisites_ok,
    not exists (
      select 1 from pg_catalog.pg_attribute
      where not attisdropped and (
        (attrelid in ('public.orders'::regclass, 'public.reservations'::regclass)
          and attname in (
            'kcp_order_no', 'kcp_tno', 'kcp_approval_started_at',
            'kcp_refunded_amount', 'kcp_cancel_receipt', 'kcp_hold_until'
          ))
        or (attrelid = 'public.orders'::regclass and attname = 'payment_method')
      )
    )
    and to_regprocedure('public.create_shop_kcp_order(uuid,uuid,text,text,text,text,text,text,numeric,jsonb,text)') is null
    and to_regprocedure('public.create_shop_kcp_consult_order(uuid,uuid,text,text,text,text,text,text,numeric,jsonb,text,text,time,text,text,text)') is null
    and to_regprocedure('public.claim_shop_kcp_approval(text,text)') is null
    and to_regprocedure('public.confirm_shop_kcp_payment(text,text,text,numeric)') is null
    and to_regprocedure('public.abandon_shop_kcp_order(text,text)') is null
    and to_regprocedure('public.record_shop_kcp_refund(text,text,text,numeric,numeric,text)') is null
    as kcp_objects_absent
), reservation_counts as (
  select jsonb_build_object(
    'bank_transfer', count(*) filter (where payment_method = 'bank_transfer'),
    'card', count(*) filter (where payment_method = 'card'),
    'kcp_test', count(*) filter (where payment_method = 'kcp_test'),
    'kcp_live', count(*) filter (where payment_method = 'kcp_live'),
    'other', count(*) filter (where payment_method not in ('bank_transfer', 'card', 'kcp_test', 'kcp_live'))
  ) as by_method
  from public.reservations
), order_counts as (
  select jsonb_build_object(
    'pending_payment', count(*) filter (where status = 'pending_payment'),
    'payment_confirmed', count(*) filter (where status = 'payment_confirmed'),
    'shipping', count(*) filter (where status = 'shipping'),
    'completed', count(*) filter (where status = 'completed'),
    'cancelled', count(*) filter (where status = 'cancelled')
  ) as by_status
  from public.orders
)
select jsonb_build_object(
  'code', case when prerequisites_ok and kcp_objects_absent then 'SHOP_BOOKING_KCP_PREFLIGHT_OK'
    else 'SHOP_BOOKING_KCP_PREFLIGHT_FAILED' end,
  'prerequisites_ok', prerequisites_ok,
  'kcp_objects_absent', kcp_objects_absent,
  'reservations_by_payment_method', reservation_counts.by_method,
  'orders_by_status', order_counts.by_status
) as result
from checks cross join reservation_counts cross join order_counts;
