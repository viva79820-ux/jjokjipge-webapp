-- 격리 PostgreSQL 전용. 사전 검사 통과 후, 적용 전 DB에서 실행한다.
-- psql -X -v ON_ERROR_STOP=1 -f supabase/tests/points_grants_rollback_check.sql
begin;
set local lock_timeout = '2s';
set local statement_timeout = '15s';
select pg_catalog.set_config(
  'points_grants.before_review_protection',
  pg_catalog.pg_get_functiondef('private.protect_review_row()'::regprocedure),
  true
);
select pg_catalog.set_config(
  'points_grants.before_settings', pg_catalog.to_jsonb(s)::text, true
) from public.get_point_settings() s;

savepoint before_points_grants;
\ir ../migrations/20261229170000_points_grants.sql

do $checks$
declare
  v_role text;
  v_rpc regprocedure;
begin
  if (select pg_catalog.to_jsonb(s) from public.get_point_settings() s)
    is distinct from current_setting('points_grants.before_settings')::jsonb
  then
    raise exception 'POINT_GRANTS_SETTINGS_CHANGED';
  end if;

  foreach v_role in array array['anon', 'authenticated', 'service_role']
  loop
    if not pg_catalog.has_column_privilege(v_role, 'public.reviews', 'point_rewarded', 'SELECT')
      or pg_catalog.has_column_privilege(
        v_role, 'public.reviews', 'point_rewarded', 'INSERT, UPDATE, REFERENCES'
      )
      or pg_catalog.has_function_privilege(v_role, 'private.reward_review_points()', 'EXECUTE')
    then
      raise exception 'POINT_GRANTS_REVIEW_ACL_UNSAFE: %', v_role;
    end if;

    foreach v_rpc in array array[
      'public.grant_signup_points(uuid)'::regprocedure,
      'public.grant_missing_signup_points(integer)'::regprocedure
    ]
    loop
      if pg_catalog.has_function_privilege(v_role, v_rpc, 'EXECUTE') <> (v_role = 'service_role')
        or not exists (
          select 1 from pg_catalog.pg_proc p
          where p.oid = v_rpc and p.prosecdef and p.proconfig = array['search_path=""']
        )
      then
        raise exception 'POINT_GRANTS_RPC_ACL_UNSAFE: % %', v_role, v_rpc;
      end if;
    end loop;
  end loop;
end;
$checks$;

rollback to savepoint before_points_grants;

do $verify$
begin
  if pg_catalog.to_regprocedure('public.grant_signup_points(uuid)') is not null
    or pg_catalog.to_regprocedure('public.grant_missing_signup_points(integer)') is not null
    or pg_catalog.to_regprocedure('private.reward_review_points()') is not null
    or exists (
      select 1 from pg_catalog.pg_attribute
      where attrelid = 'public.reviews'::regclass and attname = 'point_rewarded' and not attisdropped
    )
    or pg_catalog.pg_get_functiondef('private.protect_review_row()'::regprocedure)
      is distinct from current_setting('points_grants.before_review_protection')
  then
    raise exception 'POINT_GRANTS_ROLLBACK_OBJECT_REMAINS';
  end if;
end;
$verify$;
rollback;

select 'POINT_GRANTS_ROLLBACK_OK' as result;
