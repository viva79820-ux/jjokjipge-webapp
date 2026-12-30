-- 사전 검사 통과 후, 적용 전 격리 DB에서 psql -X -v ON_ERROR_STOP=1로 실행한다.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '15s';
savepoint before_point_charge;

\ir ../migrations/20261229180000_points_charge.sql

do $checks$
declare
  v_rpc regprocedure;
  v_role text;
  v_orders constant regclass := 'public.point_charge_orders'::regclass;
begin
  foreach v_rpc in array array[
    'public.create_point_charge_order(uuid,uuid,integer,integer,text)'::regprocedure,
    'public.confirm_point_charge_deposit(uuid,uuid)'::regprocedure,
    'public.cancel_point_charge_order(uuid,uuid)'::regprocedure,
    'public.expire_point_charge_orders(timestamptz)'::regprocedure
  ] loop
    if not exists (
      select 1 from pg_catalog.pg_proc p
      where p.oid = v_rpc and p.prosecdef and p.proconfig = array['search_path=""']
    )
      or not pg_catalog.has_function_privilege('service_role', v_rpc, 'EXECUTE')
      or pg_catalog.has_function_privilege('service_role', v_rpc, 'EXECUTE WITH GRANT OPTION')
      or pg_catalog.has_function_privilege('authenticated', v_rpc, 'EXECUTE')
      or pg_catalog.has_function_privilege('anon', v_rpc, 'EXECUTE')
      or exists (
        select 1 from pg_catalog.pg_proc p cross join lateral pg_catalog.aclexplode(p.proacl) acl
        where p.oid = v_rpc and acl.grantee not in (p.proowner, 'service_role'::regrole)
      )
    then
      raise exception 'POINT_CHARGE_BAD_RPC_PERMISSIONS: %', v_rpc;
    end if;
  end loop;

  if (select count(*) from pg_catalog.pg_class
      where oid in (v_orders, 'private.point_charge_order_counters'::regclass) and relrowsecurity) <> 2
    or pg_catalog.has_any_column_privilege('anon', v_orders, 'SELECT')
    or not pg_catalog.has_table_privilege('service_role', v_orders, 'SELECT')
    or not pg_catalog.has_column_privilege('authenticated', v_orders, 'order_no', 'SELECT')
    or pg_catalog.has_column_privilege('authenticated', v_orders, 'request_key', 'SELECT')
    or pg_catalog.has_column_privilege('authenticated', v_orders, 'deposit_confirmed_by', 'SELECT')
  then
    raise exception 'POINT_CHARGE_BAD_TABLE_READ_PERMISSIONS';
  end if;

  foreach v_role in array array['anon', 'authenticated', 'service_role'] loop
    if pg_catalog.has_any_column_privilege(v_role, v_orders, 'INSERT,UPDATE,REFERENCES')
      or pg_catalog.has_table_privilege(v_role, v_orders, 'DELETE,TRUNCATE,TRIGGER')
      or pg_catalog.has_table_privilege(
        v_role, 'private.point_charge_order_counters', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'
      )
      or pg_catalog.has_function_privilege(v_role, 'private.is_valid_point_charge_depositor_name(text)', 'EXECUTE')
    then
      raise exception 'POINT_CHARGE_UNEXPECTED_DIRECT_ACCESS: %', v_role;
    end if;
  end loop;
end;
$checks$;

rollback to savepoint before_point_charge;

do $verify$
begin
  if pg_catalog.to_regclass('public.point_charge_orders') is not null
    or pg_catalog.to_regclass('private.point_charge_order_counters') is not null
    or pg_catalog.to_regprocedure('private.is_valid_point_charge_depositor_name(text)') is not null
    or pg_catalog.to_regprocedure('public.create_point_charge_order(uuid,uuid,integer,integer,text)') is not null
    or pg_catalog.to_regprocedure('public.confirm_point_charge_deposit(uuid,uuid)') is not null
    or pg_catalog.to_regprocedure('public.cancel_point_charge_order(uuid,uuid)') is not null
    or pg_catalog.to_regprocedure('public.expire_point_charge_orders(timestamptz)') is not null
  then
    raise exception 'POINT_CHARGE_ROLLBACK_LEFT_OBJECTS';
  end if;
end;
$verify$;

rollback;
select 'POINT_CHARGE_ROLLBACK_OK' as result;
