-- 사전 검사 통과 후, 적용 전 DB에서 psql -X -v ON_ERROR_STOP=1 로 실행한다.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '15s';
create temporary table points_saju_orders_before as
select
  (select pg_catalog.pg_get_constraintdef(oid) from pg_catalog.pg_constraint
   where conrelid = 'public.saju_orders'::regclass
     and conname = 'saju_orders_payment_method_check') as payment_check,
  (select pg_catalog.pg_get_expr(polwithcheck, polrelid) from pg_catalog.pg_policy
   where polrelid = 'public.saju_orders'::regclass
     and polname = 'saju_orders_update_status_admin') as admin_check;
savepoint before_points_saju_orders;

\ir ../migrations/20261229150000_points_saju_orders.sql

do $checks$
declare
  v_rpc regprocedure;
begin
  foreach v_rpc in array array[
    'public.create_point_saju_order(uuid,uuid,uuid,integer,smallint,text,text,text,jsonb,jsonb,text,text)'::regprocedure,
    'public.refund_point_saju_order(uuid,uuid)'::regprocedure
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
      raise exception 'POINTS_SAJU_ORDERS_RPC_PERMISSIONS: %', v_rpc;
    end if;
  end loop;
  if not exists (
    select 1 from pg_catalog.pg_constraint where conrelid = 'public.saju_orders'::regclass
      and conname = 'saju_orders_points_check' and convalidated
  ) or not exists (
    select 1 from pg_catalog.pg_policy p where p.polrelid = 'public.saju_orders'::regclass
      and p.polname = 'saju_orders_update_status_admin'
      and pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid) like '%saju_order_payment_status_unchanged%'
  ) then
    raise exception 'POINTS_SAJU_ORDERS_CHECK_MISSING';
  end if;
end;
$checks$;

rollback to savepoint before_points_saju_orders;

do $verify$
begin
  if pg_catalog.to_regprocedure(
      'public.create_point_saju_order(uuid,uuid,uuid,integer,smallint,text,text,text,jsonb,jsonb,text,text)'
    ) is not null
    or pg_catalog.to_regprocedure('public.refund_point_saju_order(uuid,uuid)') is not null
    or pg_catalog.to_regprocedure('private.saju_order_payment_status_unchanged(uuid,text)') is not null
    or exists (
      select 1 from pg_catalog.pg_constraint where conrelid = 'public.saju_orders'::regclass
        and conname = 'saju_orders_points_check'
    )
    or not exists (
      select 1
      from pg_temp.points_saju_orders_before b
      join pg_catalog.pg_constraint c on c.conrelid = 'public.saju_orders'::regclass
        and c.conname = 'saju_orders_payment_method_check'
      join pg_catalog.pg_policy p on p.polrelid = c.conrelid
        and p.polname = 'saju_orders_update_status_admin'
      where pg_catalog.pg_get_constraintdef(c.oid) = b.payment_check
        and pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid) = b.admin_check
    )
    or pg_catalog.to_regprocedure('public.restore_points(uuid,integer,text,text,uuid)') is null
  then
    raise exception 'POINTS_SAJU_ORDERS_ROLLBACK_MISMATCH';
  end if;
end;
$verify$;

rollback;
select 'POINTS_SAJU_ORDERS_ROLLBACK_OK' as result;
