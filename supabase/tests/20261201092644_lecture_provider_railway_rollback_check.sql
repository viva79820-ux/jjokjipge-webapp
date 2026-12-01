-- LECTURE_PROVIDER_RAILWAY_PREFLIGHT_OK(P0001)를 확인한 경우에만 별도로 전체 실행한다.
-- 1단계 스키마, 차시 스키마, 관리자 숨김, 차시 저장 권한(20261130125523)은 이미 운영에 적용되어 있다.
-- 전제: 그 스키마는 적용된 채 남아 있고, provider 제한은 railway 추가 전으로 돌아와 있다.
-- 이번 사전 검사 트랜잭션만 롤백되므로 lecture_lessons_provider_check에 railway가 없어야 한다.
-- 사전 검사의 임시 사용자(고정 UUID, example.invalid)와 profile이 남아 있으면 실패한다.
-- 성공 예외 DETAIL의 JSON을 아래 null 대신 $baseline$...$baseline$::jsonb로 붙여 넣는다.
-- 저장소 원본의 baseline은 null로 유지하고 실행 결과 JSON을 커밋하지 않는다.
-- 첫 ROLLBACK은 사전 검사의 의도된 예외로 중단된 트랜잭션을 종료한다.
rollback;

-- BEGIN EXACT SNAPSHOT
create or replace function pg_temp.lecture_provider_railway_snapshot()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $snapshot$
declare
  state jsonb := '{}'::jsonb;
  component jsonb;
  definition text;
begin
  select pg_get_constraintdef(oid)
  into definition
  from pg_constraint
  where conrelid = 'public.lecture_lessons'::regclass
    and conname = 'lecture_lessons_provider_check';
  state := state || jsonb_build_object('provider_check', coalesce(definition, ''));

  select jsonb_build_object(
    'policies', md5(coalesce((
      select string_agg(md5(to_jsonb(p)::text), '' order by p.policyname)
      from pg_policies p
      where p.schemaname = 'public'
        and p.tablename = 'lecture_lessons'
    ), '')),
    'triggers', md5(coalesce((
      select string_agg(md5(pg_get_triggerdef(t.oid)), '' order by t.tgname)
      from pg_trigger t
      where t.tgrelid = 'public.lecture_lessons'::regclass
        and not t.tgisinternal
    ), '')),
    'guards', md5(coalesce((
      select string_agg(md5(pg_get_functiondef(fn.oid)), '' order by fn.proname)
      from pg_proc fn
      join pg_namespace ns on ns.oid = fn.pronamespace
      where ns.nspname = 'private'
        and fn.proname in (
          'guard_lecture_lesson_insert',
          'guard_lecture_lesson_update',
          'guard_lecture_progress_write'
        )
    ), '')),
    'service_lesson_insert', has_table_privilege('service_role', 'public.lecture_lessons', 'INSERT'),
    'service_teacher_select', has_table_privilege('service_role', 'public.teachers', 'SELECT'),
    'service_consent_select', has_table_privilege('service_role', 'public.lecture_upload_consents', 'SELECT'),
    'authenticated_provider_insert', has_column_privilege('authenticated', 'public.lecture_lessons', 'provider', 'INSERT'),
    'authenticated_provider_update', has_column_privilege('authenticated', 'public.lecture_lessons', 'provider', 'UPDATE')
  )
  into component;
  state := state || jsonb_build_object('lesson_catalog', component);

  select jsonb_build_object(
    'count', count(*),
    'hash', md5(coalesce(string_agg(md5(to_jsonb(t)::text), '' order by t.id::text), ''))
  )
  into component
  from public.profiles t;
  state := state || jsonb_build_object('profiles', component);

  select jsonb_build_object(
    'count', count(*),
    'hash', md5(coalesce(string_agg(md5(to_jsonb(t)::text), '' order by t.id::text), ''))
  )
  into component
  from public.lectures t;
  state := state || jsonb_build_object('lectures', component);

  select jsonb_build_object(
    'count', count(*),
    'hash', md5(coalesce(string_agg(md5(to_jsonb(t)::text), '' order by t.id::text), ''))
  )
  into component
  from public.lecture_lessons t;
  state := state || jsonb_build_object('lecture_lessons', component);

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

  return state;
end;
$snapshot$;
-- END EXACT SNAPSHOT

do $rollback_check$
declare
  baseline jsonb := null; -- 예: $baseline${"format":...}$baseline$::jsonb
  current_state jsonb;
  component text;
  definition text;
begin
  if baseline is null
    or baseline->>'format' is distinct from 'lecture-provider-railway-preflight-v1'
    or baseline->'eligible' is distinct from 'true'::jsonb
    or jsonb_typeof(baseline->'state') is distinct from 'object'
  then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_PROVIDER_RAILWAY_ROLLBACK_BASELINE_REQUIRED: 지정 성공 예외 DETAIL 원본이 필요합니다.';
  end if;

  if to_regclass('public.lecture_lessons') is null
    or to_regclass('public.teachers') is null
    or to_regclass('public.lecture_upload_consents') is null
    or to_regprocedure('private.guard_lecture_lesson_insert()') is null
  then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_PROVIDER_RAILWAY_ROLLBACK_FAILED: 차시 스키마 없음';
  end if;

  select pg_get_constraintdef(oid)
  into definition
  from pg_constraint
  where conrelid = 'public.lecture_lessons'::regclass
    and conname = 'lecture_lessons_provider_check';

  if definition is null
    or position('railway' in definition) > 0
    or position('mock' in definition) = 0
    or position('bunny' in definition) = 0
  then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_PROVIDER_RAILWAY_ROLLBACK_FAILED: provider 제한이 railway 추가 전으로 돌아오지 않음';
  end if;

  if (
    select count(*)
    from auth.users
    where id = 'c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4'::uuid
      or email = 'lecture-provider-railway@example.invalid'
  ) <> 0
  or (
    select count(*)
    from public.profiles
    where id = 'c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4'::uuid
  ) <> 0
  or exists (
    select 1
    from public.lecture_lessons
    where provider = 'railway'
      or id = 'e6e6e6e6-e6e6-46e6-86e6-e6e6e6e6e6e6'::uuid
  )
  then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_PROVIDER_RAILWAY_ROLLBACK_FAILED: 임시 사용자·profile·railway 차시 잔존';
  end if;

  current_state := pg_temp.lecture_provider_railway_snapshot();
  if (
    select jsonb_agg(key order by key)
    from jsonb_object_keys(current_state) as key
  ) is distinct from (
    select jsonb_agg(key order by key)
    from jsonb_object_keys(baseline->'state') as key
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_PROVIDER_RAILWAY_ROLLBACK_FAILED: baseline 상태 키 불일치';
  end if;

  for component in select jsonb_object_keys(baseline->'state')
  loop
    if current_state->component is distinct from baseline->'state'->component then
      raise exception using
        errcode = 'P0001',
        message = 'LECTURE_PROVIDER_RAILWAY_ROLLBACK_FAILED: 기존 데이터·카탈로그 불일치: ' || component;
    end if;
  end loop;

  raise notice 'LECTURE_PROVIDER_RAILWAY_ROLLBACK_OK: provider 제한에 railway 없음. 임시 사용자·profile·railway 차시 잔존 0. 차시 스키마와 기존 행 일치.';
end;
$rollback_check$;

select 'LECTURE_PROVIDER_RAILWAY_ROLLBACK_OK' as result;
