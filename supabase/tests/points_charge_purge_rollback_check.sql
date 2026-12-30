-- 사전 검사 통과 후, 적용 전 격리 DB에서 psql -X -v ON_ERROR_STOP=1로 실행한다.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '15s';
savepoint before_point_charge_purge;

\ir ../migrations/20261229200000_points_charge_purge.sql

do $checks$
declare
  v_purge constant regprocedure := 'public.purge_point_charge_orders(timestamptz)'::regprocedure;
begin
  if not exists (
    select 1 from pg_catalog.pg_proc p
    where p.oid = v_purge and p.prosecdef and p.proconfig = array['search_path=""']
      and p.prorettype = 'integer'::regtype
  )
    or not pg_catalog.has_function_privilege('service_role', v_purge, 'EXECUTE')
    or pg_catalog.has_function_privilege('service_role', v_purge, 'EXECUTE WITH GRANT OPTION')
    or pg_catalog.has_function_privilege('anon', v_purge, 'EXECUTE')
    or pg_catalog.has_function_privilege('authenticated', v_purge, 'EXECUTE')
    or exists (
      select 1 from pg_catalog.pg_proc p cross join lateral pg_catalog.aclexplode(p.proacl) acl
      where p.oid = v_purge and acl.grantee not in (p.proowner, 'service_role'::regrole)
    )
    or pg_catalog.has_table_privilege('service_role', 'public.point_charge_orders', 'DELETE')
  then
    raise exception 'POINT_CHARGE_PURGE_BAD_PERMISSIONS';
  end if;
end;
$checks$;

rollback to savepoint before_point_charge_purge;

do $verify$
begin
  if pg_catalog.to_regprocedure('public.purge_point_charge_orders(timestamptz)') is not null
    or pg_catalog.to_regclass('public.point_charge_orders_cancelled_created_idx') is not null
    or pg_catalog.to_regprocedure('public.expire_point_charge_orders(timestamptz)') is null
  then
    raise exception 'POINT_CHARGE_PURGE_ROLLBACK_MISMATCH';
  end if;
end;
$verify$;

rollback;
select 'POINT_CHARGE_PURGE_ROLLBACK_OK' as result;
