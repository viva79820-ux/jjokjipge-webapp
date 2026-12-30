-- 격리 PostgreSQL 전용. 사전 검사 통과 후, 적용 전 DB에서 실행한다.
-- psql -X -v ON_ERROR_STOP=1 -f supabase/tests/points_saju_chat_rollback_check.sql
begin;
set local lock_timeout = '2s';
set local statement_timeout = '15s';
savepoint before_points_saju_chat;

\ir ../migrations/20261229160000_points_saju_chat.sql

do $checks$
declare
  rpc regprocedure;
begin
  foreach rpc in array array[
    'public.create_point_saju_chat_pass(uuid,uuid)'::regprocedure,
    'public.apply_saju_chat_point_refund(uuid,uuid)'::regprocedure
  ]
  loop
    if not pg_catalog.has_function_privilege('service_role', rpc, 'EXECUTE')
      or pg_catalog.has_function_privilege('service_role', rpc, 'EXECUTE WITH GRANT OPTION')
      or pg_catalog.has_function_privilege('anon', rpc, 'EXECUTE')
      or pg_catalog.has_function_privilege('authenticated', rpc, 'EXECUTE')
      or not exists (
        select 1 from pg_catalog.pg_proc p
        where p.oid = rpc and p.prosecdef and p.proconfig = array['search_path=""']
      )
      or exists (
        select 1 from pg_catalog.pg_proc p
        cross join lateral pg_catalog.aclexplode(p.proacl) acl
        where p.oid = rpc and acl.grantee = 0
      )
    then
      raise exception 'POINTS_SAJU_CHAT_RPC_PERMISSIONS: %', rpc;
    end if;
  end loop;

  if not exists (
    select 1 from pg_catalog.pg_constraint c
    where c.conrelid = 'public.saju_chat_partial_refunds'::regclass
      and c.conname = 'saju_chat_partial_refunds_point_restore_id_fkey'
      and c.confrelid = 'public.point_transactions'::regclass and c.convalidated
  ) then
    raise exception 'POINTS_SAJU_CHAT_RESTORE_FK_MISSING';
  end if;
end;
$checks$;

rollback to savepoint before_points_saju_chat;
rollback;

do $verify$
begin
  if pg_catalog.to_regprocedure('public.create_point_saju_chat_pass(uuid,uuid)') is not null
    or pg_catalog.to_regprocedure('public.apply_saju_chat_point_refund(uuid,uuid)') is not null
    or exists (
      select 1 from pg_catalog.pg_attribute
      where attrelid = 'public.saju_chat_partial_refunds'::regclass
        and attname = 'point_restore_id' and attnum > 0 and not attisdropped
    )
    or pg_catalog.to_regclass('public.point_transactions') is null
    or pg_catalog.to_regprocedure('public.restore_points(uuid,integer,text,text,uuid)') is null
  then
    raise exception 'POINTS_SAJU_CHAT_ROLLBACK_MISMATCH';
  end if;
end;
$verify$;

select 'POINTS_SAJU_CHAT_ROLLBACK_OK' as result;
