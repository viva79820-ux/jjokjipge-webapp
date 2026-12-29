-- 격리 PostgreSQL 전용. 사전 검사 통과 후, 적용 전 DB에서 실행한다.
-- psql -X -v ON_ERROR_STOP=1 -f supabase/tests/points_ledger_rollback_check.sql
begin;
set local lock_timeout = '2s';
set local statement_timeout = '15s';
savepoint before_points_ledger;

\ir ../migrations/20261229120000_points_ledger.sql

do $checks$
declare
  v_member constant uuid := 'bcd4fef9-9b30-4461-a490-000000000001';
  v_table text;
  v_role text;
  v_rpc regprocedure;
  v_tx_id uuid;
begin
  foreach v_table in array array['point_accounts', 'point_lots', 'point_transactions', 'point_transaction_lots']
  loop
    v_table := 'public.' || v_table;
    if not (select relrowsecurity from pg_catalog.pg_class where oid = v_table::regclass)
      or not pg_catalog.has_table_privilege('service_role', v_table, 'SELECT')
      or exists (
        select 1 from pg_catalog.pg_class c
        cross join lateral pg_catalog.aclexplode(c.relacl) acl
        where c.oid = v_table::regclass
          and (acl.grantee = 0 or (
            acl.grantee = 'service_role'::regrole
            and (acl.privilege_type <> 'SELECT' or acl.is_grantable)
          ))
      )
    then
      raise exception 'POINTS_LEDGER_TABLE_PERMISSIONS: %', v_table;
    end if;
    foreach v_role in array array['anon', 'authenticated']
    loop
      if pg_catalog.has_table_privilege(v_role, v_table, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
        or pg_catalog.has_any_column_privilege(v_role, v_table, 'SELECT, INSERT, UPDATE, REFERENCES')
      then
        raise exception 'POINTS_LEDGER_BROWSER_TABLE_PERMISSIONS: % %', v_role, v_table;
      end if;
    end loop;
  end loop;

  foreach v_rpc in array array[
    'public.grant_points(uuid,text,integer,timestamptz,text,text,uuid,text,uuid)'::regprocedure,
    'public.spend_points(uuid,integer,text,uuid,text)'::regprocedure,
    'public.restore_points(uuid,integer,text,text,uuid)'::regprocedure,
    'public.revoke_points(uuid,integer,text,text,uuid)'::regprocedure,
    'public.get_point_summary(uuid)'::regprocedure,
    'public.expire_points(integer)'::regprocedure,
    'public.find_point_member(text)'::regprocedure
  ]
  loop
    if not pg_catalog.has_function_privilege('service_role', v_rpc, 'EXECUTE')
      or pg_catalog.has_function_privilege('anon', v_rpc, 'EXECUTE')
      or pg_catalog.has_function_privilege('authenticated', v_rpc, 'EXECUTE')
      or not exists (
        select 1 from pg_catalog.pg_proc p
        where p.oid = v_rpc and p.prosecdef and p.proconfig = array['search_path=""']
      )
    then
      raise exception 'POINTS_LEDGER_RPC_PERMISSIONS: %', v_rpc;
    end if;
  end loop;

  insert into auth.users (id, email) values (v_member, 'points-rollback@example.invalid');
  set local role service_role;
  v_tx_id := public.grant_points(v_member, 'free', 100, now() + interval '1 day', '검수', 'points-rollback', null);
  if not exists (
    select 1 from public.get_point_summary(v_member) s
    where s.paid_balance = 0 and s.free_balance = 100 and s.expiring_amount = 100
  ) then
    raise exception 'POINTS_LEDGER_GRANT_FAILED';
  end if;
  reset role;

  perform pg_catalog.set_config('request.jwt.claim.sub', v_member::text, true);
  set local role authenticated;
  perform public.delete_own_account();
  reset role;

  if exists (select 1 from auth.users where id = v_member)
    or not exists (
      select 1 from public.point_transactions t
      join public.point_accounts a on a.id = t.account_id
      join public.point_transaction_lots tl on tl.transaction_id = t.id
      join public.point_lots l on l.id = tl.lot_id and l.account_id = a.id
      where t.id = v_tx_id and a.user_id is null and t.free_amount = 100
        and tl.amount = 100 and l.remaining = 100
    )
  then
    raise exception 'POINTS_LEDGER_WITHDRAWAL_HISTORY_LOST';
  end if;
end;
$checks$;

rollback to savepoint before_points_ledger;
rollback;

do $verify$
begin
  if pg_catalog.to_regclass('public.point_accounts') is not null
    or pg_catalog.to_regclass('public.point_lots') is not null
    or pg_catalog.to_regclass('public.point_transactions') is not null
    or pg_catalog.to_regclass('public.point_transaction_lots') is not null
    or pg_catalog.to_regprocedure('public.get_point_summary(uuid)') is not null
    or pg_catalog.to_regprocedure('private.take_points(uuid,integer,text,text,text,uuid,text,uuid)') is not null
    or exists (
      select 1 from auth.users where id = 'bcd4fef9-9b30-4461-a490-000000000001'
    )
  then
    raise exception 'POINTS_LEDGER_ROLLBACK_OBJECT_REMAINS';
  end if;
end;
$verify$;

select 'POINTS_LEDGER_ROLLBACK_OK' as result;
