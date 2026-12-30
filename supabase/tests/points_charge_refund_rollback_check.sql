-- 사전 검사 통과 후, 적용 전 격리 DB에서 psql -X -v ON_ERROR_STOP=1로 실행한다.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '15s';
savepoint before_point_charge_refund;

\ir ../migrations/20261229190000_points_charge_refund.sql

do $checks$
declare
  v_rpc regprocedure;
  v_role text;
  v_refunds constant regclass := 'public.point_charge_refunds'::regclass;
begin
  foreach v_rpc in array array[
    'public.get_point_charge_refund_quote(uuid)'::regprocedure,
    'public.prepare_point_charge_refund(uuid,uuid,uuid,integer,text)'::regprocedure,
    'public.complete_point_charge_refund(uuid,uuid,text,integer)'::regprocedure,
    'public.cancel_point_charge_refund(uuid,uuid)'::regprocedure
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
      raise exception 'POINT_CHARGE_REFUND_BAD_RPC_PERMISSIONS: %', v_rpc;
    end if;
  end loop;

  if not exists (select 1 from pg_catalog.pg_class where oid = v_refunds and relrowsecurity)
    or pg_catalog.has_any_column_privilege('anon', v_refunds, 'SELECT')
    or pg_catalog.has_any_column_privilege('authenticated', v_refunds, 'SELECT')
    or not pg_catalog.has_table_privilege('service_role', v_refunds, 'SELECT')
    or pg_catalog.has_table_privilege('service_role', v_refunds, 'SELECT WITH GRANT OPTION')
    or exists (
      select 1 from pg_catalog.pg_class c cross join lateral pg_catalog.aclexplode(c.relacl) acl
      where c.oid = v_refunds and acl.grantee not in (c.relowner, 'service_role'::regrole)
    )
  then
    raise exception 'POINT_CHARGE_REFUND_BAD_TABLE_READ_PERMISSIONS';
  end if;

  foreach v_role in array array['anon', 'authenticated', 'service_role'] loop
    if pg_catalog.has_any_column_privilege(v_role, v_refunds, 'INSERT,UPDATE,REFERENCES')
      or pg_catalog.has_table_privilege(v_role, v_refunds, 'DELETE,TRUNCATE,TRIGGER')
    then
      raise exception 'POINT_CHARGE_REFUND_UNEXPECTED_DIRECT_ACCESS: %', v_role;
    end if;
    foreach v_rpc in array array[
      'private.normalize_point_charge_bank_reference(text)'::regprocedure,
      'private.point_charge_refund_account(uuid)'::regprocedure,
      'private.lock_point_charge_refund_order(uuid)'::regprocedure,
      'private.calculate_point_charge_refund(uuid,timestamptz)'::regprocedure
    ] loop
      if pg_catalog.has_function_privilege(v_role, v_rpc, 'EXECUTE') then
        raise exception 'POINT_CHARGE_REFUND_BAD_PRIVATE_PERMISSIONS: % %', v_role, v_rpc;
      end if;
    end loop;
  end loop;
end;
$checks$;

rollback to savepoint before_point_charge_refund;

do $verify$
begin
  if pg_catalog.to_regclass('public.point_charge_refunds') is not null
    or pg_catalog.to_regprocedure('private.normalize_point_charge_bank_reference(text)') is not null
    or pg_catalog.to_regprocedure('private.point_charge_refund_account(uuid)') is not null
    or pg_catalog.to_regprocedure('private.lock_point_charge_refund_order(uuid)') is not null
    or pg_catalog.to_regprocedure('private.calculate_point_charge_refund(uuid,timestamptz)') is not null
    or pg_catalog.to_regprocedure('public.get_point_charge_refund_quote(uuid)') is not null
    or pg_catalog.to_regprocedure('public.prepare_point_charge_refund(uuid,uuid,uuid,integer,text)') is not null
    or pg_catalog.to_regprocedure('public.complete_point_charge_refund(uuid,uuid,text,integer)') is not null
    or pg_catalog.to_regprocedure('public.cancel_point_charge_refund(uuid,uuid)') is not null
    or exists (
      select 1 from pg_catalog.pg_constraint c
      where c.conrelid = 'public.point_transactions'::regclass
        and c.conname = 'point_transactions_charge_refund_ref_check'
    )
    or not exists (
      select 1 from pg_catalog.pg_constraint c
      where c.conrelid = 'public.point_transactions'::regclass
        and c.conname = 'point_transactions_type_check' and c.convalidated
        and pg_catalog.pg_get_constraintdef(c.oid)
          = 'CHECK ((type = ANY (ARRAY[''grant''::text, ''spend''::text, ''restore''::text, ''revoke''::text, ''expire''::text])))'
    )
  then
    raise exception 'POINT_CHARGE_REFUND_ROLLBACK_LEFT_OBJECTS';
  end if;
end;
$verify$;

rollback;
select 'POINT_CHARGE_REFUND_ROLLBACK_OK' as result;
