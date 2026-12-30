-- 마이그레이션 적용 전 격리 PostgreSQL에서 실행한다. 기존 구조만 읽는다.
with checks as (
  select
    not exists (
      select 1
      from (values
        ('auth.users'), ('public.profiles'),
        ('public.point_accounts'), ('public.point_transactions'),
        ('public.saju_chat_orders'), ('public.saju_chat_passes'),
        ('public.saju_chat_partial_refunds'), ('public.saju_chat_pass_uses')
      ) as required(name)
      where pg_catalog.to_regclass(name) is null
    ) and not exists (
      select 1
      from (values
        ('private.lock_point_account(uuid,boolean)'),
        ('public.spend_points(uuid,integer,text,uuid,text)'),
        ('public.restore_points(uuid,integer,text,text,uuid)'),
        ('public.issue_saju_chat_pass(uuid)'),
        ('private.check_saju_chat_refund_payment_method()'),
        ('private.prepare_saju_chat_refund(uuid,uuid,uuid,timestamptz,text,text)'),
        ('public.prepare_saju_chat_full_refund(uuid,uuid,uuid,timestamptz,text)'),
        ('public.prepare_saju_chat_partial_refund(uuid,uuid,uuid,timestamptz,text)'),
        ('public.purge_saju_chat_retention(timestamptz)'),
        ('public.consume_saju_chat_pass(uuid,timestamptz)'),
        ('public.release_saju_chat_pass(uuid)'),
        ('public.consume_saju_chat_pass_use(uuid,uuid,uuid,timestamptz)')
      ) as required(signature)
      where pg_catalog.to_regprocedure(signature) is null
    ) as schema_ready,
    not exists (
      select 1
      from (values
        ('public.saju_chat_orders', 'saju_chat_orders_payment_method_check', 'c', ' '),
        ('public.saju_chat_orders', 'saju_chat_orders_request_key_key', 'u', ' '),
        ('public.saju_chat_partial_refunds', 'saju_chat_partial_refunds_payment_evidence_check', 'c', ' '),
        ('public.saju_chat_partial_refunds', 'saju_chat_partial_refunds_order_id_fkey', 'f', 'c'),
        ('public.saju_chat_passes', 'saju_chat_passes_order_id_fkey', 'f', 'c'),
        ('public.point_accounts', 'point_accounts_user_id_fkey', 'f', 'n')
      ) as required(relation_name, constraint_name, kind, delete_action)
      where not exists (
        select 1 from pg_catalog.pg_constraint c
        where c.conrelid = pg_catalog.to_regclass(required.relation_name)
          and c.conname = required.constraint_name and c.convalidated
          and c.contype::text = required.kind
          and (required.kind <> 'f' or c.confdeltype::text = required.delete_action)
      )
    ) and exists (
      select 1 from pg_catalog.pg_index
      where indexrelid = pg_catalog.to_regclass('public.point_transactions_spend_uidx')
        and indisvalid and indisunique
    ) and exists (
      select 1 from pg_catalog.pg_trigger
      where tgrelid = pg_catalog.to_regclass('public.saju_chat_partial_refunds')
        and tgname = 'saju_chat_refund_payment_method_check'
        and tgfoid = pg_catalog.to_regprocedure('private.check_saju_chat_refund_payment_method()')
        and tgenabled in ('O', 'A')
    ) as constraints_ready,
    pg_catalog.to_regrole('anon') is not null
      and pg_catalog.to_regrole('authenticated') is not null
      and pg_catalog.to_regrole('service_role') is not null as roles_ready,
    pg_catalog.to_regprocedure('public.create_point_saju_chat_pass(uuid,uuid)') is null
      and pg_catalog.to_regprocedure('public.apply_saju_chat_point_refund(uuid,uuid)') is null
      and not exists (
        select 1 from pg_catalog.pg_attribute
        where attrelid = pg_catalog.to_regclass('public.saju_chat_partial_refunds')
          and attname = 'point_restore_id' and attnum > 0 and not attisdropped
      ) as points_chat_objects_absent
)
select pg_catalog.to_jsonb(checks) || pg_catalog.jsonb_build_object(
  'code', case
    when not schema_ready or not constraints_ready or not roles_ready then 'POINTS_SAJU_CHAT_PREREQUISITE_FAILED'
    when not points_chat_objects_absent then 'POINTS_SAJU_CHAT_OBJECT_ALREADY_EXISTS'
    else 'POINTS_SAJU_CHAT_PREFLIGHT_OK'
  end
) as result
from checks;
