-- 격리 PostgreSQL 전용. 사전 검사 통과 후, 적용 전 DB에서 실행한다.
-- psql -X -v ON_ERROR_STOP=1 -f supabase/tests/points_reservations_rollback_check.sql
begin;
set local lock_timeout = '2s';
set local statement_timeout = '15s';
savepoint before_points_reservations;

\ir ../migrations/20261229140000_points_reservations.sql

do $checks$
declare
  v_rpc regprocedure;
begin
  foreach v_rpc in array array[
    'public.create_point_reservation(uuid,uuid,uuid,uuid,integer,timestamptz,text,text,text)'::regprocedure,
    'public.cancel_point_reservation(uuid,uuid,text)'::regprocedure
  ]
  loop
    if not pg_catalog.has_function_privilege('service_role', v_rpc, 'EXECUTE')
      or pg_catalog.has_function_privilege('service_role', v_rpc, 'EXECUTE WITH GRANT OPTION')
      or pg_catalog.has_function_privilege('anon', v_rpc, 'EXECUTE')
      or pg_catalog.has_function_privilege('authenticated', v_rpc, 'EXECUTE')
      or not exists (
        select 1 from pg_catalog.pg_proc p
        where p.oid = v_rpc and p.prosecdef and p.proconfig = array['search_path=""']
      )
      or exists (
        select 1 from pg_catalog.pg_proc p cross join lateral pg_catalog.aclexplode(p.proacl) acl
        where p.oid = v_rpc and acl.grantee = 0
      )
    then
      raise exception 'POINTS_RESERVATIONS_RPC_PERMISSIONS: %', v_rpc;
    end if;
  end loop;

  if not exists (
    select 1 from pg_catalog.pg_constraint c where c.conrelid = 'public.reservations'::regclass
      and c.conname = 'reservations_points_check' and c.contype = 'c' and c.convalidated
  ) then
    raise exception 'POINTS_RESERVATIONS_CHECK_MISSING';
  end if;
end;
$checks$;

rollback to savepoint before_points_reservations;

do $verify$
begin
  if pg_catalog.to_regprocedure('public.create_point_reservation(uuid,uuid,uuid,uuid,integer,timestamptz,text,text,text)') is not null
    or pg_catalog.to_regprocedure('public.cancel_point_reservation(uuid,uuid,text)') is not null
    or pg_catalog.to_regprocedure('private.guard_point_reservation_admin_update()') is not null
    or exists (
      select 1 from pg_catalog.pg_constraint c where c.conrelid = 'public.reservations'::regclass
        and c.conname = 'reservations_points_check'
    ) or not exists (
      select 1 from pg_catalog.pg_policy p where p.polrelid = 'public.reservations'::regclass
        and p.polname = 'reservations_update_admin'
        and pg_catalog.pg_get_expr(p.polqual, p.polrelid) = pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid)
    ) or pg_catalog.to_regprocedure('public.restore_points(uuid,integer,text,text,uuid)') is null
  then
    raise exception 'POINTS_RESERVATIONS_ROLLBACK_MISMATCH';
  end if;
end;
$verify$;

rollback;
select 'POINTS_RESERVATIONS_ROLLBACK_OK' as result;
