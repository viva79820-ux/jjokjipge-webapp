-- 강의 차시 service_role SELECT 보강을 운영에 적용하기 전에 한 트랜잭션으로 검사한다.
-- 1단계 스키마(teachers, lectures, lecture_upload_consents)와 차시 스키마는 이미 운영에 적용되어 있다.
-- 그 마이그레이션 파일은 고치지 않고 이 파일에 다시 넣지 않는다.
-- 아래 EXACT MIGRATION이 supabase/migrations/20261130125523_lecture_service_role_grants.sql 본문이다.
-- 선생님·업로드 동의·강의 행은 운영과 같이 authenticated가 만든다.
-- service_role에는 그 테이블 INSERT가 없고, 선생님 추가는 관리자 세션을 요구한다.
-- 차시 insert와 status update만 set local role service_role로 확인한다.
-- 적용 전 insert는 42501이 정상이다. 마이그레이션 뒤에 같은 insert와 processing update가 성공해야 한다.
-- 마지막 SQLSTATE P0001과 LECTURE_SERVICE_ROLE_GRANTS_PREFLIGHT_OK 예외만 성공이다.
-- 성공 예외 DETAIL의 baseline JSON을 별도로 보관한 뒤 롤백 확인 SQL에 입력한다.
-- 선생님은 고정 UUID와 example.invalid 메일이며, profile은 가입 트리거가 만들면 그대로 쓰고 없으면 role=user로 넣는다.
-- 원본 보존 검사 전에 임시 강의·사용자를 지우고, 성공 예외로 트랜잭션 전체를 롤백한다.
-- storage.objects 정리 삭제는 두지 않는다. 검사 중 만든 행은 롤백으로 되돌린다.
-- 실제 계정·profile·기존 강의 행은 바꾸지 않는다.
-- 실행 역할은 anon, authenticated, service_role로 set role 할 수 있어야 한다.
-- 실제 로그인·Auth 세션·Data API·Bunny 호출 검증이 아니다.
rollback;
begin;

do $prerequisite$
declare
  missing text[] := '{}';
  insert_def text;
begin
  if to_regclass('public.teachers') is null then
    missing := array_append(missing, 'public.teachers');
  end if;
  if to_regclass('public.lecture_upload_consents') is null then
    missing := array_append(missing, 'public.lecture_upload_consents');
  end if;
  if to_regclass('public.lectures') is null then
    missing := array_append(missing, 'public.lectures');
  end if;
  if to_regclass('public.lecture_lessons') is null then
    missing := array_append(missing, 'public.lecture_lessons');
  end if;
  if to_regclass('public.lecture_webhook_events') is null then
    missing := array_append(missing, 'public.lecture_webhook_events');
  end if;
  if to_regclass('public.lecture_storage_state') is null then
    missing := array_append(missing, 'public.lecture_storage_state');
  end if;
  if to_regclass('public.lecture_progress') is null then
    missing := array_append(missing, 'public.lecture_progress');
  end if;
  if to_regclass('public.profiles') is null then
    missing := array_append(missing, 'public.profiles');
  end if;
  if to_regprocedure('private.guard_lecture_lesson_insert()') is null then
    missing := array_append(missing, 'private.guard_lecture_lesson_insert()');
  end if;
  if to_regprocedure('private.guard_lecture_lesson_update()') is null then
    missing := array_append(missing, 'private.guard_lecture_lesson_update()');
  end if;
  if to_regrole('anon') is null then
    missing := array_append(missing, 'anon');
  end if;
  if to_regrole('authenticated') is null then
    missing := array_append(missing, 'authenticated');
  end if;
  if to_regrole('service_role') is null then
    missing := array_append(missing, 'service_role');
  end if;
  if cardinality(missing) > 0 then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_SERVICE_ROLE_GRANTS_PREFLIGHT_PREREQUISITE_FAILED: '
        || array_to_string(missing, ', ');
  end if;

  if not exists (select 1 from public.profiles where role = 'admin') then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_SERVICE_ROLE_GRANTS_PREFLIGHT_PREREQUISITE_FAILED: 기존 관리자 profile 필요';
  end if;

  if exists (
    select 1
    from pg_proc as proc
    join pg_namespace as nsp on nsp.oid = proc.pronamespace
    where nsp.nspname = 'private'
      and proc.proname = 'guard_lecture_lesson_insert'
      and proc.prosecdef
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_SERVICE_ROLE_GRANTS_PREFLIGHT_PREREQUISITE_FAILED: guard_lecture_lesson_insert가 security definer이다';
  end if;

  insert_def := pg_get_functiondef('private.guard_lecture_lesson_insert()'::regprocedure);
  if position('public.teachers' in insert_def) = 0
    or position('public.lecture_upload_consents' in insert_def) = 0
    or position('public.lectures' in insert_def) = 0
  then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_SERVICE_ROLE_GRANTS_PREFLIGHT_PREREQUISITE_FAILED: 차시 추가 트리거가 선생님·동의·강의를 읽지 않는다';
  end if;

  if has_table_privilege('service_role', 'public.teachers', 'SELECT')
    or has_table_privilege('service_role', 'public.lecture_upload_consents', 'SELECT')
  then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_SERVICE_ROLE_GRANTS_PREFLIGHT_ALREADY_APPLIED: service_role SELECT';
  end if;

  if not has_table_privilege('service_role', 'public.lecture_lessons', 'INSERT')
    or not has_table_privilege('service_role', 'public.lecture_lessons', 'UPDATE')
    or not has_table_privilege('service_role', 'public.lectures', 'SELECT')
  then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_SERVICE_ROLE_GRANTS_PREFLIGHT_PREREQUISITE_FAILED: 차시·강의 service_role 권한 필요';
  end if;

  if exists (
    select 1
    from auth.users
    where id = 'c3c3c3c3-c3c3-43c3-83c3-c3c3c3c3c3c3'::uuid
      or email = 'lecture-service-role-teacher@example.invalid'
  )
  or exists (
    select 1
    from public.profiles
    where id = 'c3c3c3c3-c3c3-43c3-83c3-c3c3c3c3c3c3'::uuid
  )
  or exists (
    select 1
    from public.lectures
    where id = 'c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4'::uuid
  )
  or exists (
    select 1
    from storage.objects
    where strpos(name, 'lectures/c3c3c3c3-c3c3-43c3-83c3-c3c3c3c3c3c3/') = 1
  )
  then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_SERVICE_ROLE_GRANTS_PREFLIGHT_PREREQUISITE_FAILED: 임시 검사 계정을 만들 수 없습니다';
  end if;
end;
$prerequisite$;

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

create temporary table lecture_service_role_grants_baseline as
select jsonb_build_object(
  'format', 'lecture-service-role-grants-preflight-v1',
  'eligible', true,
  'state', pg_temp.lecture_service_role_grants_snapshot()
) as snapshot;

create or replace function pg_temp.lecture_service_role_grants_privileges(
  actor text,
  relation regclass
)
returns text[]
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    pg_catalog.array_agg(privilege order by privilege),
    '{}'::text[]
  )
  from pg_catalog.unnest(array[
    'SELECT',
    'INSERT',
    'UPDATE',
    'DELETE',
    'TRUNCATE',
    'REFERENCES',
    'TRIGGER'
  ]::text[]) as privilege
  where pg_catalog.has_table_privilege(actor, relation, privilege);
$$;

create function pg_temp.lecture_service_role_grants_assert(ok boolean, label text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if ok is distinct from true then
    raise exception 'LECTURE_SERVICE_ROLE_GRANTS_ASSERT_FAILED: %', label;
  end if;
end;
$$;

create function pg_temp.lecture_service_role_grants_expected_error(
  command text,
  expected_state text,
  label text
)
returns void
language plpgsql
security invoker
set search_path = ''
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
  raise exception 'LECTURE_SERVICE_ROLE_GRANTS_EXPECTED_ERROR_MISSING: %', label;
end;
$$;

grant execute on function pg_temp.lecture_service_role_grants_assert(boolean, text)
to anon, authenticated, service_role;
grant execute on function pg_temp.lecture_service_role_grants_expected_error(text, text, text)
to anon, authenticated, service_role;

create temporary table lecture_service_role_actors (
  kind text primary key,
  id uuid not null unique
);
insert into lecture_service_role_actors (kind, id)
select 'admin', id
from public.profiles
where role = 'admin'
order by id
limit 1;
grant select on lecture_service_role_actors to anon, authenticated, service_role;

do $actors$
begin
  if (select count(*) from lecture_service_role_actors) <> 1 then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_SERVICE_ROLE_GRANTS_PREFLIGHT_PREREQUISITE_FAILED: 기존 관리자 1명 필요';
  end if;
end;
$actors$;

insert into auth.users (id, email)
values (
  'c3c3c3c3-c3c3-43c3-83c3-c3c3c3c3c3c3',
  'lecture-service-role-teacher@example.invalid'
);

insert into public.profiles (id, role)
select 'c3c3c3c3-c3c3-43c3-83c3-c3c3c3c3c3c3', 'user'
where not exists (
  select 1
  from public.profiles
  where id = 'c3c3c3c3-c3c3-43c3-83c3-c3c3c3c3c3c3'
);

do $profile$
begin
  if (
    select count(*)
    from public.profiles
    where id = 'c3c3c3c3-c3c3-43c3-83c3-c3c3c3c3c3c3'
      and role = 'user'
  ) <> 1 then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_SERVICE_ROLE_GRANTS_PREFLIGHT_PREREQUISITE_FAILED: 임시 선생님 profile';
  end if;
end;
$profile$;

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  (select id::text from lecture_service_role_actors where kind = 'admin'),
  true
);
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', (select id::text from lecture_service_role_actors where kind = 'admin'),
    'role', 'authenticated'
  )::text,
  true
);
insert into public.teachers (user_id)
values ('c3c3c3c3-c3c3-43c3-83c3-c3c3c3c3c3c3');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  'c3c3c3c3-c3c3-43c3-83c3-c3c3c3c3c3c3',
  true
);
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', 'c3c3c3c3-c3c3-43c3-83c3-c3c3c3c3c3c3',
    'role', 'authenticated'
  )::text,
  true
);
insert into public.lecture_upload_consents (user_id, statement)
values (
  'c3c3c3c3-c3c3-43c3-83c3-c3c3c3c3c3c3',
  '본인이 권리를 가진 영상만 올린다'
);
insert into public.lectures (
  id,
  teacher_id,
  title,
  description,
  field,
  is_published
) values (
  'c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4',
  'c3c3c3c3-c3c3-43c3-83c3-c3c3c3c3c3c3',
  '권한검사 강의',
  '롤백되는 소개',
  'saju',
  false
);
reset role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);

select pg_temp.lecture_service_role_grants_assert(
  pg_temp.lecture_service_role_grants_privileges(
    'service_role',
    'public.teachers'::regclass
  ) = '{}'::text[]
  and pg_temp.lecture_service_role_grants_privileges(
    'service_role',
    'public.lecture_upload_consents'::regclass
  ) = '{}'::text[]
  and has_table_privilege('service_role', 'public.lecture_lessons', 'INSERT'),
  '적용 전 service_role은 차시 INSERT만 있고 선생님·동의 SELECT는 없다'
);

set local role service_role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select pg_temp.lecture_service_role_grants_expected_error(
  $cmd$
    insert into public.lecture_lessons (
      lecture_id,
      teacher_id,
      title,
      sort_order,
      provider,
      provider_video_id,
      status
    ) values (
      'c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4',
      'c3c3c3c3-c3c3-43c3-83c3-c3c3c3c3c3c3',
      '권한검사 차시',
      1,
      'bunny',
      '[테스트]용 임의 값',
      'created'
    )
  $cmd$,
  '42501',
  '적용 전 service_role 차시 추가 실패'
);
reset role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);

create temporary table lecture_service_role_grants_acl_before as
select
  actor,
  relation,
  pg_temp.lecture_service_role_grants_privileges(
    actor,
    format('public.%s', relation)::regclass
  ) as privileges
from (
  values
    ('public', 'teachers'),
    ('public', 'lecture_upload_consents'),
    ('anon', 'teachers'),
    ('anon', 'lecture_upload_consents'),
    ('authenticated', 'teachers'),
    ('authenticated', 'lecture_upload_consents'),
    ('service_role', 'lectures'),
    ('service_role', 'lecture_lessons'),
    ('service_role', 'lecture_webhook_events'),
    ('service_role', 'lecture_storage_state'),
    ('service_role', 'lecture_progress')
) as listed(actor, relation);

-- BEGIN EXACT MIGRATION
-- 차시 행을 service_role로 넣을 때 트리거가 선생님과 업로드 동의 행을 읽는다.
-- 두 테이블의 service_role SELECT가 없어 차시 저장이 권한 오류로 실패한다.
-- 그 SELECT만 추가한다. 다른 역할의 권한과 정책, 트리거는 그대로 둔다.

grant select on public.teachers, public.lecture_upload_consents to service_role;
-- END EXACT MIGRATION

do $acl$
declare
  failed text[] := '{}';
begin
  if pg_temp.lecture_service_role_grants_privileges(
    'service_role',
    'public.teachers'::regclass
  ) <> array['SELECT']::text[] then
    failed := array_append(failed, 'teachers SELECT');
  end if;
  if pg_temp.lecture_service_role_grants_privileges(
    'service_role',
    'public.lecture_upload_consents'::regclass
  ) <> array['SELECT']::text[] then
    failed := array_append(failed, 'lecture_upload_consents SELECT');
  end if;
  if exists (
    select 1
    from lecture_service_role_grants_acl_before as before_grant
    where pg_temp.lecture_service_role_grants_privileges(
      before_grant.actor,
      format('public.%s', before_grant.relation)::regclass
    ) is distinct from before_grant.privileges
  ) then
    failed := array_append(failed, '다른 역할 또는 다른 테이블 권한');
  end if;
  if cardinality(failed) > 0 then
    raise exception using
      errcode = 'P0001',
      message = 'LECTURE_SERVICE_ROLE_GRANTS_PREFLIGHT_FAILED: '
        || array_to_string(failed, ', ');
  end if;
end;
$acl$;

set local role service_role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
insert into public.lecture_lessons (
  lecture_id,
  teacher_id,
  title,
  sort_order,
  provider,
  provider_video_id,
  status
) values (
  'c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4',
  'c3c3c3c3-c3c3-43c3-83c3-c3c3c3c3c3c3',
  '권한검사 차시',
  1,
  'bunny',
  '[테스트]용 임의 값',
  'created'
);
update public.lecture_lessons
set status = 'processing'
where lecture_id = 'c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4'
  and teacher_id = 'c3c3c3c3-c3c3-43c3-83c3-c3c3c3c3c3c3'
  and provider_video_id = '[테스트]용 임의 값';
select pg_temp.lecture_service_role_grants_assert(
  (
    select count(*) = 1
      and bool_and(provider = 'bunny')
      and bool_and(provider_video_id = '[테스트]용 임의 값')
      and bool_and(status = 'processing')
    from public.lecture_lessons
    where lecture_id = 'c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4'
      and teacher_id = 'c3c3c3c3-c3c3-43c3-83c3-c3c3c3c3c3c3'
  ),
  '적용 후 service_role 차시 추가와 processing 기록'
);
reset role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);

delete from public.lectures
where id = 'c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4';
delete from auth.users
where id = 'c3c3c3c3-c3c3-43c3-83c3-c3c3c3c3c3c3'
  or email = 'lecture-service-role-teacher@example.invalid';

select pg_temp.lecture_service_role_grants_assert(
  (
    select count(*) = 0
    from auth.users
    where id = 'c3c3c3c3-c3c3-43c3-83c3-c3c3c3c3c3c3'
      or email = 'lecture-service-role-teacher@example.invalid'
  )
  and (
    select count(*) = 0
    from public.profiles
    where id = 'c3c3c3c3-c3c3-43c3-83c3-c3c3c3c3c3c3'
  )
  and (
    select count(*) = 0
    from public.lectures
    where id = 'c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4'
  )
  and (
    select count(*) = 0
    from public.lecture_lessons
    where provider_video_id = '[테스트]용 임의 값'
  )
  and (
    select count(*) = 0
    from storage.objects
    where strpos(name, 'lectures/c3c3c3c3-c3c3-43c3-83c3-c3c3c3c3c3c3/') = 1
  ),
  '임시 사용자·profile·Storage 객체를 원본 보존 검사 전에 제거'
);
select pg_temp.lecture_service_role_grants_assert(
  (pg_temp.lecture_service_role_grants_snapshot() - 'service_trigger_read') = (
    select (snapshot->'state') - 'service_trigger_read'
    from lecture_service_role_grants_baseline
  ),
  '기존 profile·클래스·콘텐츠·인증·Storage·정책 원본 보존'
);

do $success$
declare
  baseline jsonb;
begin
  select snapshot into baseline from lecture_service_role_grants_baseline;
  raise exception using
    errcode = 'P0001',
    message = 'LECTURE_SERVICE_ROLE_GRANTS_PREFLIGHT_OK: 적용 전 service_role 차시 추가는 42501이고, 적용 후 bunny 차시 추가와 processing 수정이 통과했다. 테스트 행은 의도된 전체 롤백으로 제거됨. 실제 로그인·Auth 세션·Data API·Bunny 호출 검증이 아니다. 선생님은 임시 auth.users·profile의 DB 역할 검사다.',
    detail = baseline::text;
end;
$success$;
