-- 1단계 스키마(teachers, lectures, lecture_upload_consents), 차시 스키마, 관리자 숨김,
-- 차시 저장 권한(20261130125523_lecture_service_role_grants.sql)은 이미 운영에 적용되어 있다.
-- 그 권한 마이그레이션은 고치지 않고 이 파일에 다시 넣지 않는다.
-- 아래 EXACT MIGRATION이 provider 제한에 railway를 더하는 본문이다. 아직 railway가 없는 DB에서 전체 실행한다.
-- 마지막 SQLSTATE P0001과 LECTURE_PROVIDER_RAILWAY_PREFLIGHT_OK 예외만 성공이다.
-- 성공 예외 DETAIL의 baseline JSON을 별도로 보관한 뒤 롤백 확인 SQL에 입력한다.
-- 관리자는 기존 관리자 profile을 쓴다. 선생님은 같은 트랜잭션의 임시 auth.users다.
-- 임시 계정은 고정 UUID와 example.invalid 메일이며, profile은 가입 트리거가 만들면 그대로 쓰고 없으면 role=user로 넣는다.
-- 원본 보존 검사 전에 임시 사용자·profile을 지운다. 성공 예외로 트랜잭션 전체를 롤백한다.
-- 실제 계정·profile·기존 업무 행은 바꾸지 않는다.
-- 실행 역할은 anon, authenticated, service_role로 set role 할 수 있어야 한다.
-- service_role은 RLS를 우회하는 Supabase 역할이다. 실제 로그인·Auth 세션·Data API·Railway 호출 검증이 아니다.
rollback;
begin;

do $prerequisite$
declare
  missing text[] := '{}';
  definition text;
begin
  if to_regclass('public.teachers') is null
    or to_regclass('public.lectures') is null
    or to_regclass('public.lecture_upload_consents') is null
    or to_regclass('public.lecture_lessons') is null
    or to_regclass('public.profiles') is null
  then
    missing := array_append(missing, 'lectures, lecture_lessons, profiles');
  end if;
  if to_regprocedure('private.guard_lecture_lesson_insert()') is null
    or to_regprocedure('private.guard_lecture_lesson_update()') is null
    or to_regprocedure('private.is_admin()') is null
  then
    missing := array_append(missing, 'private.guard_lecture_lesson_insert, update, is_admin');
  end if;
  if to_regrole('anon') is null
    or to_regrole('authenticated') is null
    or to_regrole('service_role') is null
  then
    missing := array_append(missing, 'anon, authenticated, service_role');
  end if;
  if has_table_privilege('service_role', 'public.teachers', 'SELECT') is not true
    or has_table_privilege('service_role', 'public.lecture_upload_consents', 'SELECT') is not true
    or has_table_privilege('service_role', 'public.lecture_lessons', 'INSERT') is not true
  then
    missing := array_append(missing, '20261130125523 service_role 선생님·동의 조회와 차시 저장');
  end if;

  select pg_get_constraintdef(oid)
  into definition
  from pg_constraint
  where conrelid = 'public.lecture_lessons'::regclass
    and conname = 'lecture_lessons_provider_check';

  if definition is null then
    missing := array_append(missing, 'lecture_lessons_provider_check');
  elsif position('railway' in definition) > 0 then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_PROVIDER_RAILWAY_PREFLIGHT_ALREADY_APPLIED: lecture_lessons_provider_check';
  elsif position('mock' in definition) = 0
    or position('bunny' in definition) = 0
  then
    missing := array_append(missing, 'provider 제한 mock, bunny');
  end if;

  if cardinality(missing) > 0 then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_PROVIDER_RAILWAY_PREFLIGHT_PREREQUISITE_FAILED: ' || array_to_string(missing, ', ');
  end if;

  if not exists (select 1 from public.profiles where role = 'admin') then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_PROVIDER_RAILWAY_PREFLIGHT_PREREQUISITE_FAILED: 기존 관리자 profile 필요';
  end if;
end;
$prerequisite$;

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

create temporary table lecture_provider_railway_baseline as
select jsonb_build_object(
  'format', 'lecture-provider-railway-preflight-v1',
  'eligible', true,
  'state', pg_temp.lecture_provider_railway_snapshot()
) as snapshot;

-- BEGIN EXACT MIGRATION
-- 강의 영상 provider에 railway를 허용한다.
-- 차시 저장 권한(20261130125523_lecture_service_role_grants.sql)은 이미 적용된 전제다.
-- lecture_lessons_provider_check만 바꾼다. 권한, 정책, 트리거, 다른 칸은 그대로 둔다.

do $prerequisite$
declare
  definition text;
begin
  if to_regclass('public.lecture_lessons') is null then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_PROVIDER_RAILWAY_PREREQUISITE_FAILED: public.lecture_lessons';
  end if;

  if to_regrole('service_role') is null
    or has_table_privilege('service_role', 'public.teachers', 'SELECT') is not true
    or has_table_privilege('service_role', 'public.lecture_upload_consents', 'SELECT') is not true
    or has_table_privilege('service_role', 'public.lecture_lessons', 'INSERT') is not true
  then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_PROVIDER_RAILWAY_PREREQUISITE_FAILED: 20261130125523 service_role 선생님·동의 조회와 차시 저장 권한이 먼저 필요하다';
  end if;

  select pg_get_constraintdef(oid)
  into definition
  from pg_constraint
  where conrelid = 'public.lecture_lessons'::regclass
    and conname = 'lecture_lessons_provider_check';

  if definition is null then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_PROVIDER_RAILWAY_PREREQUISITE_FAILED: lecture_lessons_provider_check';
  end if;

  if position('railway' in definition) > 0 then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_PROVIDER_RAILWAY_ALREADY_APPLIED: lecture_lessons_provider_check';
  end if;

  if position('mock' in definition) = 0
    or position('bunny' in definition) = 0
  then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_PROVIDER_RAILWAY_PREREQUISITE_FAILED: provider 제한이 mock, bunny가 아니다';
  end if;
end;
$prerequisite$;

alter table public.lecture_lessons
  drop constraint lecture_lessons_provider_check;

alter table public.lecture_lessons
  add constraint lecture_lessons_provider_check
  check (provider in ('mock', 'bunny', 'railway'));
-- END EXACT MIGRATION

create temporary table lecture_provider_railway_admin (
  id uuid primary key
);
insert into lecture_provider_railway_admin (id)
select id
from public.profiles
where role = 'admin'
order by id
limit 1;

do $temp_user$
begin
  if (select count(*) from lecture_provider_railway_admin) <> 1
    or exists (
      select 1
      from auth.users
      where id = 'c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4'::uuid
        or email = 'lecture-provider-railway@example.invalid'
    )
    or exists (
      select 1
      from public.profiles
      where id = 'c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4'::uuid
    )
  then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_PROVIDER_RAILWAY_PREFLIGHT_PREREQUISITE_FAILED: 임시 검사 계정을 만들 수 없습니다';
  end if;
end;
$temp_user$;

insert into auth.users (id, email)
values (
  'c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4',
  'lecture-provider-railway@example.invalid'
);

insert into public.profiles (id, role)
select 'c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4'::uuid, 'user'
where not exists (
  select 1
  from public.profiles
  where id = 'c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4'::uuid
);

create function pg_temp.lecture_provider_railway_assert(ok boolean, label text)
returns void
language plpgsql
security invoker
as $$
begin
  if ok is distinct from true then
    raise exception 'LECTURE_PROVIDER_RAILWAY_ASSERT_FAILED: %', label;
  end if;
end;
$$;

create function pg_temp.lecture_provider_railway_expected_error(
  command text,
  expected_state text,
  label text
)
returns void
language plpgsql
security invoker
as $$
begin
  begin
    execute command;
  exception when others then
    if sqlstate <> expected_state then
      raise;
    end if;
    return;
  end;
  raise exception 'LECTURE_PROVIDER_RAILWAY_EXPECTED_ERROR_MISSING: %', label;
end;
$$;

grant select on lecture_provider_railway_admin to anon, authenticated, service_role;

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  (select id::text from lecture_provider_railway_admin),
  true
);
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', (select id::text from lecture_provider_railway_admin),
    'role', 'authenticated'
  )::text,
  true
);
insert into public.teachers (user_id)
values ('c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  'c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4',
  true
);
select set_config(
  'request.jwt.claims',
  '{"sub":"c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4","role":"authenticated"}',
  true
);
insert into public.lecture_upload_consents (user_id, statement)
values (
  'c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4',
  '본인이 권리를 가진 영상만 올린다'
);
insert into public.lectures (
  id,
  teacher_id,
  title,
  description,
  field,
  is_published
)
values (
  'd5d5d5d5-d5d5-45d5-85d5-d5d5d5d5d5d5',
  'c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4',
  '사전검사 강의',
  '롤백되는 소개',
  'saju',
  false
);
reset role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);

set local role service_role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
insert into public.lecture_lessons (
  id,
  lecture_id,
  teacher_id,
  title,
  sort_order,
  provider,
  provider_video_id,
  status
)
values (
  'e6e6e6e6-e6e6-46e6-86e6-e6e6e6e6e6e6',
  'd5d5d5d5-d5d5-45d5-85d5-d5d5d5d5d5d5',
  'c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4',
  '1강',
  0,
  'railway',
  'lectures/c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4.mp4',
  'created'
);
select pg_temp.lecture_provider_railway_assert(
  (
    select provider = 'railway'
      and provider_video_id = 'lectures/c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4.mp4'
      and status = 'created'
    from public.lecture_lessons
    where id = 'e6e6e6e6-e6e6-46e6-86e6-e6e6e6e6e6e6'::uuid
  ),
  'service_role provider=railway 차시 저장'
);
insert into public.lecture_lessons (
  lecture_id,
  teacher_id,
  title,
  sort_order,
  provider,
  provider_video_id,
  status
)
values (
  'd5d5d5d5-d5d5-45d5-85d5-d5d5d5d5d5d5',
  'c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4',
  '2강',
  1,
  'bunny',
  'video-bunny',
  'created'
);
select pg_temp.lecture_provider_railway_assert(
  exists (
    select 1
    from public.lecture_lessons
    where provider = 'bunny'
      and provider_video_id = 'video-bunny'
      and lecture_id = 'd5d5d5d5-d5d5-45d5-85d5-d5d5d5d5d5d5'::uuid
  ),
  'service_role 기존 bunny 차시 저장'
);
select pg_temp.lecture_provider_railway_expected_error(
  $$insert into public.lecture_lessons (
    lecture_id, teacher_id, title, sort_order, provider, provider_video_id, status
  ) values (
    'd5d5d5d5-d5d5-45d5-85d5-d5d5d5d5d5d5',
    'c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4',
    '거절',
    2,
    'nope',
    'lectures/nope.mp4',
    'created'
  )$$,
  '23514',
  'provider nope 거부'
);
reset role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  'c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4',
  true
);
select set_config(
  'request.jwt.claims',
  '{"sub":"c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4","role":"authenticated"}',
  true
);
select pg_temp.lecture_provider_railway_expected_error(
  $$insert into public.lecture_lessons (
    lecture_id, teacher_id, title, sort_order, provider, status
  ) values (
    'd5d5d5d5-d5d5-45d5-85d5-d5d5d5d5d5d5',
    'c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4',
    '클라이언트',
    3,
    'railway',
    'created'
  )$$,
  '42501',
  'authenticated provider 칸 저장 거부'
);
reset role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);

delete from public.lectures
where id = 'd5d5d5d5-d5d5-45d5-85d5-d5d5d5d5d5d5'::uuid;
delete from auth.users
where id = 'c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4'::uuid;

select pg_temp.lecture_provider_railway_assert(
  (
    select count(*) = 0
    from auth.users
    where id = 'c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4'::uuid
      or email = 'lecture-provider-railway@example.invalid'
  )
  and (
    select count(*) = 0
    from public.profiles
    where id = 'c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4'::uuid
  )
  and (
    select count(*) = 0
    from public.lecture_lessons
    where id = 'e6e6e6e6-e6e6-46e6-86e6-e6e6e6e6e6e6'::uuid
      or provider = 'railway'
  ),
  '임시 사용자·profile·railway 차시 제거'
);
select pg_temp.lecture_provider_railway_assert(
  (pg_temp.lecture_provider_railway_snapshot() - 'provider_check') = (
    select (snapshot->'state') - 'provider_check'
    from lecture_provider_railway_baseline
  ),
  '권한·정책·트리거·기존 행 보존'
);
select pg_temp.lecture_provider_railway_assert(
  position(
    'railway' in (
      select pg_get_constraintdef(oid)
      from pg_constraint
      where conrelid = 'public.lecture_lessons'::regclass
        and conname = 'lecture_lessons_provider_check'
    )
  ) > 0
  and position(
    'mock' in (
      select pg_get_constraintdef(oid)
      from pg_constraint
      where conrelid = 'public.lecture_lessons'::regclass
        and conname = 'lecture_lessons_provider_check'
    )
  ) > 0
  and position(
    'bunny' in (
      select pg_get_constraintdef(oid)
      from pg_constraint
      where conrelid = 'public.lecture_lessons'::regclass
        and conname = 'lecture_lessons_provider_check'
    )
  ) > 0,
  'provider 제한에 railway가 있다'
);

do $success$
declare
  baseline jsonb;
begin
  select snapshot into baseline from lecture_provider_railway_baseline;
  raise exception using
    errcode = 'P0001',
    message = 'LECTURE_PROVIDER_RAILWAY_PREFLIGHT_OK: service_role railway 차시 저장, bunny 유지, nope 거부, authenticated provider 칸 거부를 통과. 테스트 행은 의도된 전체 롤백으로 제거됨. 실제 Data API·브라우저 세션·Railway 호출은 미검증. 선생님은 임시 auth.users·profile의 DB 역할 검사(실제 로그인 검증 아님).',
    detail = baseline::text;
end;
$success$;
