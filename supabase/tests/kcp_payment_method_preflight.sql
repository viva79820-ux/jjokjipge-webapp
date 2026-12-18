-- 마이그레이션 전에 두 주문 테이블이 있는 대상에서 읽기 전용으로 실행한다.
-- 한 행의 code가 KCP_PAYMENT_METHOD_PREFLIGHT_OK인지 확인한다.
with checks as (
  select
    to_regprocedure('public.apply_saju_chat_full_refund(uuid,text,integer)') is not null
    and to_regprocedure('public.apply_saju_chat_partial_refund(uuid,text,text,integer,integer)') is not null
    and to_regprocedure('private.check_saju_chat_refund_payment_method()') is not null
    and not exists (
      select 1
      from (values
        (to_regclass('public.saju_orders'), 'saju_orders_payment_method_check'),
        (to_regclass('public.saju_orders'), 'saju_orders_deposit_payment_check'),
        (to_regclass('public.saju_chat_orders'), 'saju_chat_orders_payment_method_check'),
        (to_regclass('public.saju_chat_partial_refunds'), 'saju_chat_partial_refunds_payment_evidence_check')
      ) as required(relation_id, constraint_name)
      where not exists (
        select 1 from pg_catalog.pg_constraint
        where conrelid = required.relation_id
          and conname = required.constraint_name
          and contype = 'c' and convalidated
      )
    )
    and exists (
      select 1 from pg_catalog.pg_trigger
      where tgrelid = to_regclass('public.saju_chat_partial_refunds')
        and tgname = 'saju_chat_refund_payment_method_check'
        and tgfoid = to_regprocedure('private.check_saju_chat_refund_payment_method()')
        and tgenabled in ('O', 'A')
    ) as prerequisites_ok,
    to_regclass('public.saju_orders_kcp_tno_uidx') is null
    and to_regclass('public.saju_chat_orders_kcp_tno_uidx') is null
    and not exists (
      select 1 from pg_catalog.pg_attribute
      where attrelid in (to_regclass('public.saju_orders'), to_regclass('public.saju_chat_orders'))
        and attname in ('kcp_tno', 'kcp_approval_started_at')
        and not attisdropped
    ) as kcp_objects_absent
), counts as (
  select 'saju_orders' as table_name, payment_method, count(*) as row_count
  from public.saju_orders group by payment_method
  union all
  select 'saju_chat_orders', payment_method, count(*)
  from public.saju_chat_orders group by payment_method
), totals as (
  select table_name, jsonb_build_object(
    'portone_test', coalesce(sum(row_count) filter (where payment_method = 'portone_test'), 0),
    'portone_live', coalesce(sum(row_count) filter (where payment_method = 'portone_live'), 0),
    'bank_transfer', coalesce(sum(row_count) filter (where payment_method = 'bank_transfer'), 0),
    'kcp_test', coalesce(sum(row_count) filter (where payment_method = 'kcp_test'), 0),
    'kcp_live', coalesce(sum(row_count) filter (where payment_method = 'kcp_live'), 0),
    'other', coalesce(sum(row_count) filter (
      where payment_method not in ('portone_test', 'portone_live', 'bank_transfer', 'kcp_test', 'kcp_live')
    ), 0)
  ) as by_method
  from (values ('saju_orders'), ('saju_chat_orders')) as tables(table_name)
  left join counts using (table_name)
  group by table_name
)
select jsonb_build_object(
  'code', case when prerequisites_ok and kcp_objects_absent
    then 'KCP_PAYMENT_METHOD_PREFLIGHT_OK'
    else 'KCP_PAYMENT_METHOD_PREFLIGHT_FAILED'
  end,
  'prerequisites_ok', prerequisites_ok,
  'kcp_objects_absent', kcp_objects_absent,
  'saju_orders', (select by_method from totals where table_name = 'saju_orders'),
  'saju_chat_orders', (select by_method from totals where table_name = 'saju_chat_orders')
) as result
from checks;
