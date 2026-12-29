-- 주문·회원 데이터는 읽지 않고, 적용에 필요한 스키마만 확인한다.
with checks as (
  select
    not exists (
      select 1 from (values
        ('auth.users'), ('public.profiles'), ('public.saju_products'),
        ('public.saju_orders'), ('public.point_accounts'), ('public.point_transactions')
      ) as required(name)
      where pg_catalog.to_regclass(name) is null
    ) and not exists (
      select 1 from (values
        ('private.lock_point_account(uuid,boolean)'),
        ('public.spend_points(uuid,integer,text,uuid,text)'),
        ('public.restore_points(uuid,integer,text,text,uuid)'),
        ('public.confirm_saju_order_deposit(uuid,uuid)'),
        ('public.purge_saju_retention(timestamptz)')
      ) as required(signature)
      where pg_catalog.to_regprocedure(signature) is null
    ) as schema_ready,
    not exists (
      select 1 from (values
        ('saju_orders_payment_method_check', 'c'),
        ('saju_orders_deposit_payment_check', 'c'),
        ('saju_orders_kcp_tno_check', 'c'),
        ('saju_orders_request_key_key', 'u')
      ) as required(name, kind)
      where not exists (
        select 1 from pg_catalog.pg_constraint c
        where c.conrelid = pg_catalog.to_regclass('public.saju_orders')
          and c.conname = required.name and c.contype::text = required.kind and c.convalidated
      )
    ) and exists (
      select 1 from pg_catalog.pg_index
      where indexrelid = pg_catalog.to_regclass('public.point_transactions_spend_uidx')
        and indisvalid and indisunique
    ) as constraints_ready,
    exists (
      select 1 from pg_catalog.pg_policy p
      where p.polrelid = pg_catalog.to_regclass('public.saju_orders')
        and p.polname = 'saju_orders_update_status_admin' and p.polcmd = 'w'
        and p.polwithcheck is not null
    ) as policy_ready,
    pg_catalog.to_regrole('anon') is not null
      and pg_catalog.to_regrole('authenticated') is not null
      and pg_catalog.to_regrole('service_role') is not null as roles_ready,
    pg_catalog.to_regprocedure(
      'public.create_point_saju_order(uuid,uuid,uuid,integer,smallint,text,text,text,jsonb,jsonb,text,text)'
    ) is null
      and pg_catalog.to_regprocedure('public.refund_point_saju_order(uuid,uuid)') is null
      and pg_catalog.to_regprocedure('private.saju_order_payment_status_unchanged(uuid,text)') is null
      and not exists (
        select 1 from pg_catalog.pg_constraint
        where conrelid = pg_catalog.to_regclass('public.saju_orders')
          and conname = 'saju_orders_points_check'
      ) as point_objects_absent
)
select pg_catalog.to_jsonb(checks) || pg_catalog.jsonb_build_object(
  'code', case
    when not schema_ready or not constraints_ready or not policy_ready or not roles_ready
      then 'POINTS_SAJU_ORDERS_PREREQUISITE_FAILED'
    when not point_objects_absent then 'POINTS_SAJU_ORDERS_OBJECT_ALREADY_EXISTS'
    else 'POINTS_SAJU_ORDERS_PREFLIGHT_OK'
  end
) as result
from checks;
