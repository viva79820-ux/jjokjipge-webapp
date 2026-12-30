-- 마이그레이션 적용 전 격리 PostgreSQL에서 실행한다. 기존 구조만 읽는다.
with checks as (
  select
    pg_catalog.to_regclass('auth.users') is not null
      and pg_catalog.to_regclass('public.profiles') is not null
      and pg_catalog.to_regclass('public.counselors') is not null
      and pg_catalog.to_regclass('public.consult_products') is not null
      and pg_catalog.to_regclass('public.reservations') is not null
      and pg_catalog.to_regprocedure('private.is_admin()') is not null
      and pg_catalog.to_regprocedure('private.delete_own_account()') is not null as schema_ready,
    pg_catalog.to_regclass('public.point_accounts') is not null
      and pg_catalog.to_regclass('public.point_transactions') is not null
      and pg_catalog.to_regprocedure('private.lock_point_account(uuid,boolean)') is not null
      and pg_catalog.to_regprocedure('public.spend_points(uuid,integer,text,uuid,text)') is not null
      and pg_catalog.to_regprocedure('public.restore_points(uuid,integer,text,text,uuid)') is not null as ledger_ready,
    pg_catalog.to_regrole('anon') is not null
      and pg_catalog.to_regrole('authenticated') is not null
      and pg_catalog.to_regrole('service_role') is not null as roles_ready,
    (
      select count(*) = 5
      from pg_catalog.pg_constraint c
      where c.conrelid = pg_catalog.to_regclass('public.reservations') and c.contype = 'c'
        and c.convalidated and c.conname in (
          'reservations_payment_method_check', 'reservations_kcp_fields_check',
          'reservations_kcp_tno_check', 'reservations_kcp_hold_check', 'reservations_kcp_refund_check'
        )
    ) and exists (
      select 1 from pg_catalog.pg_constraint c
      where c.conrelid = pg_catalog.to_regclass('public.reservations') and c.contype = 'x' and c.convalidated
    ) and exists (
      select 1 from pg_catalog.pg_attribute a
      where a.attrelid = pg_catalog.to_regclass('public.reservations')
        and a.attname = 'user_id' and not a.attisdropped and not a.attnotnull
        and exists (
          select 1 from pg_catalog.pg_constraint c
          where c.conrelid = a.attrelid and c.conkey = array[a.attnum] and c.contype = 'f'
            and c.confrelid = pg_catalog.to_regclass('auth.users') and c.confdeltype = 'n' and c.convalidated
        )
    ) as reservation_constraints_ready,
    exists (
      select 1 from pg_catalog.pg_policy p join pg_catalog.pg_class c on c.oid = p.polrelid
      where p.polrelid = pg_catalog.to_regclass('public.reservations') and c.relrowsecurity
        and p.polname = 'reservations_update_admin' and p.polcmd = 'w'
        and pg_catalog.pg_get_expr(p.polqual, p.polrelid) = pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid)
    ) as admin_policy_ready,
    pg_catalog.to_regprocedure('public.create_point_reservation(uuid,uuid,uuid,uuid,integer,timestamptz,text,text,text)') is null
      and pg_catalog.to_regprocedure('public.cancel_point_reservation(uuid,uuid,text)') is null
      and pg_catalog.to_regprocedure('private.guard_point_reservation_admin_update()') is null
      and not exists (
        select 1 from pg_catalog.pg_constraint c
        where c.conrelid = pg_catalog.to_regclass('public.reservations') and c.conname = 'reservations_points_check'
      )
      and not exists (
        select 1 from pg_catalog.pg_trigger t
        where t.tgrelid = pg_catalog.to_regclass('public.reservations')
          and t.tgname = 'reservations_guard_points_admin_update'
      ) as point_reservation_objects_absent
)
select pg_catalog.to_jsonb(checks) || pg_catalog.jsonb_build_object(
  'code', case
    when not point_reservation_objects_absent then 'POINTS_RESERVATIONS_OBJECT_ALREADY_EXISTS'
    when not (schema_ready and ledger_ready and roles_ready and reservation_constraints_ready and admin_policy_ready)
      then 'POINTS_RESERVATIONS_PREREQUISITE_FAILED'
    else 'POINTS_RESERVATIONS_PREFLIGHT_OK'
  end
) as result
from checks;
