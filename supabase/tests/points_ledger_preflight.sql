-- 마이그레이션 적용 전 격리 PostgreSQL에서 실행한다. 기존 구조만 읽는다.
with checks as (
  select
    pg_catalog.to_regnamespace('private') is not null
      and pg_catalog.to_regclass('auth.users') is not null
      and pg_catalog.to_regclass('public.profiles') is not null
      and pg_catalog.to_regprocedure('private.delete_own_account()') is not null
      and exists (
        select 1 from pg_catalog.pg_attribute
        where attrelid = pg_catalog.to_regclass('auth.users')
          and attname = 'email' and attnum > 0 and not attisdropped
      ) as schema_ready,
    pg_catalog.to_regrole('anon') is not null
      and pg_catalog.to_regrole('authenticated') is not null
      and pg_catalog.to_regrole('service_role') is not null as roles_ready,
    not exists (
      select 1 from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname in (
        'point_accounts', 'point_lots', 'point_transactions', 'point_transaction_lots'
      )
    ) and not exists (
      select 1 from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where (n.nspname = 'public' and p.proname in (
        'grant_points', 'spend_points', 'restore_points', 'revoke_points',
        'get_point_summary', 'expire_points', 'find_point_member'
      )) or (n.nspname = 'private' and p.proname in (
        'lock_point_account', 'point_existing_request', 'check_point_credit', 'take_points'
      ))
    ) as points_objects_absent
)
select pg_catalog.to_jsonb(checks) || pg_catalog.jsonb_build_object(
  'code', case
    when not schema_ready or not roles_ready then 'POINTS_LEDGER_PREREQUISITE_FAILED'
    when not points_objects_absent then 'POINTS_LEDGER_OBJECT_ALREADY_EXISTS'
    else 'POINTS_LEDGER_PREFLIGHT_OK'
  end
) as result
from checks;
