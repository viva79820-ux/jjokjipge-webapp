-- LECTURE_SERVICE_ROLE_GRANTS_PREFLIGHT_OK(P0001)를 확인한 경우에만 별도로 전체 실행한다.
-- 1단계 스키마(teachers, lectures, lecture_upload_consents)와 차시 스키마는 이미 운영에 적용되어 있다.
-- 전제: 그 스키마는 적용된 채 남아 있다. 이번 권한만 롤백되므로 service_role SELECT는 다시 없어야 한다.
-- 사전 검사의 임시 사용자(고정 UUID, example.invalid)와 profile, 그 폴더의 Storage 객체가 남아 있으면 실패한다.
-- 성공 예외 DETAIL의 JSON을 아래 null 대신 $baseline$...$baseline$::jsonb로 붙여 넣는다.
-- 저장소 원본의 baseline은 null로 유지하고 실행 결과 JSON을 커밋하지 않는다.
-- 첫 ROLLBACK은 사전 검사의 의도된 예외로 중단된 트랜잭션을 종료한다.
rollback;

-- BEGIN EXACT SNAPSHOT
create or replace function pg_temp.lecture_service_role_grants_snapshot()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $snapshot$
declare
  state jsonb := '{}'::jsonb;
  table_name text;
  component jsonb;
  policy_hash text;
  column_hash text;
begin
  foreach table_name in array array['profiles', 'classes', 'contents']
  loop
    execute
      'select jsonb_build_object('
      || quote_literal('count') || ', count(*), '
      || quote_literal('hash') || ', md5(coalesce(string_agg(md5(to_jsonb(t)::text), '
      || quote_literal('') || ' order by t.id::text), ' || quote_literal('') || '))) '
      || 'from public.' || quote_ident(table_name) || ' t'
    into component;
    state := state || jsonb_build_object(table_name || '_rows', component);
  end loop;

  select jsonb_build_object(
    'count', count(*),
    'hash', md5(coalesce(string_agg(md5(to_jsonb(u)::text), '' order by u.id::text), ''))
  )
  into component
  from auth.users u;
  state := state || jsonb_build_object('auth_users', component);

  select jsonb_build_object(
    'count', count(*),
    'hash', md5(coalesce(string_agg(md5(to_jsonb(o)::text), '' order by o.id::text), ''))
  )
  into component
  from storage.objects o;
  state := state || jsonb_build_object('storage_objects', component);

  select md5(coalesce(string_agg(md5(to_jsonb(p)::text), '' order by p.tablename, p.policyname), ''))
  into policy_hash
  from pg_policies p
  where p.schemaname = 'public'
    and p.tablename in (
      'teachers',
      'lecture_upload_consents',
      'lectures',
      'lecture_lessons',
      'lecture_webhook_events',
      'lecture_storage_state',
      'lecture_progress'
    );
  state := state || jsonb_build_object('lecture_policies', to_jsonb(policy_hash));

  select md5(coalesce(string_agg(
    md5(n.nspname || '.' || c.relname || '.' || a.attnum::text || '.' || a.attname),
    '' order by n.nspname, c.relname, a.attnum
  ), ''))
  into column_hash
  from pg_attribute a
  join pg_class c on c.oid = a.attrelid
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname in (
      'teachers',
      'lecture_upload_consents',
      'lectures',
      'lecture_lessons'
    )
    and a.attnum > 0
    and not a.attisdropped;
  state := state || jsonb_build_object('lecture_columns', to_jsonb(column_hash));

  select jsonb_build_object(
    'teachers_select', has_table_privilege('service_role', 'public.teachers', 'SELECT'),
    'consents_select', has_table_privilege(
      'service_role',
      'public.lecture_upload_consents',
      'SELECT'
    )
  )
  into component;
  state := state || jsonb_build_object('service_trigger_read', component);

  return state;
end;
$snapshot$;
-- END EXACT SNAPSHOT

do $rollback_check$
declare
  baseline jsonb := null; -- 예: $baseline${"format":...}$baseline$::jsonb
  current_state jsonb;
  component text;
begin
  if baseline is null
    or baseline->>'format' is distinct from 'lecture-service-role-grants-preflight-v1'
    or baseline->'eligible' is distinct from 'true'::jsonb
    or jsonb_typeof(baseline->'state') is distinct from 'object'
  then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_SERVICE_ROLE_GRANTS_ROLLBACK_BASELINE_REQUIRED: 지정 성공 예외 DETAIL 원본이 필요합니다.';
  end if;

  if to_regclass('public.teachers') is null
    or to_regclass('public.lecture_upload_consents') is null
    or to_regclass('public.lectures') is null
    or to_regclass('public.lecture_lessons') is null
    or to_regclass('public.lecture_webhook_events') is null
    or to_regclass('public.lecture_storage_state') is null
    or to_regclass('public.lecture_progress') is null
  then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_SERVICE_ROLE_GRANTS_ROLLBACK_FAILED: 강의 스키마 없음';
  end if;

  if has_table_privilege('service_role', 'public.teachers', 'SELECT')
    or has_table_privilege('service_role', 'public.lecture_upload_consents', 'SELECT')
  then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_SERVICE_ROLE_GRANTS_ROLLBACK_FAILED: service_role SELECT가 남아 있다';
  end if;

  current_state := pg_temp.lecture_service_role_grants_snapshot();
  if (
    select jsonb_agg(key order by key)
    from jsonb_object_keys(current_state) as key
  ) is distinct from (
    select jsonb_agg(key order by key)
    from jsonb_object_keys(baseline->'state') as key
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_SERVICE_ROLE_GRANTS_ROLLBACK_FAILED: baseline 상태 키 불일치';
  end if;

  for component in select jsonb_object_keys(baseline->'state')
  loop
    if current_state->component is distinct from baseline->'state'->component then
      raise exception using
        errcode = 'P0001',
        message = 'LECTURE_SERVICE_ROLE_GRANTS_ROLLBACK_FAILED: 기존 데이터·카탈로그 불일치: ' || component;
    end if;
  end loop;

  if (
    select count(*)
    from auth.users
    where id = 'c3c3c3c3-c3c3-43c3-83c3-c3c3c3c3c3c3'::uuid
      or email = 'lecture-service-role-teacher@example.invalid'
  ) <> 0
  or (
    select count(*)
    from public.profiles
    where id = 'c3c3c3c3-c3c3-43c3-83c3-c3c3c3c3c3c3'::uuid
  ) <> 0
  or (
    select count(*)
    from storage.objects
    where strpos(name, 'lectures/c3c3c3c3-c3c3-43c3-83c3-c3c3c3c3c3c3/') = 1
  ) <> 0
  then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_SERVICE_ROLE_GRANTS_ROLLBACK_FAILED: 임시 사용자·profile·Storage 객체 잔존';
  end if;

  raise notice 'LECTURE_SERVICE_ROLE_GRANTS_ROLLBACK_OK: 추가했던 service_role SELECT 없음. 임시 사용자·profile·Storage 객체 잔존 0. 강의 스키마와 기존 profile·클래스·콘텐츠·인증·Storage 원본 일치.';
end;
$rollback_check$;

select 'LECTURE_SERVICE_ROLE_GRANTS_ROLLBACK_OK' as result;
