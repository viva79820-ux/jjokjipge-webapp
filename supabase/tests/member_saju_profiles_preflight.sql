-- 운영 적용 전에 새 연결에서 실행한다.
-- 이 파일은 읽기 전용이다. 테이블을 만들거나 고치지 않는다.
-- 결과 한 줄의 code가 MEMBER_SAJU_PROFILES_PREFLIGHT_OK일 때만 적용한다.
select jsonb_build_object(
  'code',
  case
    when
      table_absent
      and policy_absent
      and trigger_absent
      and constraint_absent
      and auth_users
      and set_updated_at
      and role_anon
      and role_authenticated
      and role_service_role
    then 'MEMBER_SAJU_PROFILES_PREFLIGHT_OK'
    else 'MEMBER_SAJU_PROFILES_PREFLIGHT_FAILED'
  end,
  'table_absent', table_absent,
  'policy_absent', policy_absent,
  'trigger_absent', trigger_absent,
  'constraint_absent', constraint_absent,
  'auth_users', auth_users,
  'set_updated_at', set_updated_at,
  'role_anon', role_anon,
  'role_authenticated', role_authenticated,
  'role_service_role', role_service_role
) as result
from (
  select
    to_regclass('public.member_saju_profiles') is null as table_absent,
    not exists (
      select 1
      from pg_policies
      where policyname in (
        'member_saju_profiles_select_own',
        'member_saju_profiles_insert_own',
        'member_saju_profiles_update_own',
        'member_saju_profiles_delete_own'
      )
      or tablename = 'member_saju_profiles'
    ) as policy_absent,
    not exists (
      select 1
      from pg_trigger
      where tgname = 'member_saju_profiles_set_updated_at'
        and not tgisinternal
    ) as trigger_absent,
    not exists (
      select 1
      from pg_constraint
      where conname like 'member_saju_profiles%'
    ) as constraint_absent,
    to_regclass('auth.users') is not null as auth_users,
    to_regprocedure('private.set_updated_at()') is not null as set_updated_at,
    to_regrole('anon') is not null as role_anon,
    to_regrole('authenticated') is not null as role_authenticated,
    to_regrole('service_role') is not null as role_service_role
) as checks;
