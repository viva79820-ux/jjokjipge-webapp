-- 비회원 무료 질문 하루 제한 기록을 운영에 적용하기 전에 한 트랜잭션으로 검사한다.
-- 전제: 20261204150000이 이미 적용되어 있다. auth.users, private.is_admin(),
-- private.set_updated_at(), anon, authenticated, service_role이 있다.
-- 아래 EXACT MIGRATION이 supabase/migrations/20261204180000_saju_chat_free_limit.sql 본문이다.
-- service_role은 RLS를 우회하고 읽고 쓰고 지운다(Supabase service_role 기본).
-- anon·authenticated는 select·insert가 거부되고 파기 함수도 실행하지 못한다.
-- 조건에 맞는 기존 행도 이 트랜잭션 안에서 지운다. 성공 예외가 전체를 되돌린다.
-- COMMIT하지 않는다.
-- 테스트 행 값은 "[테스트]" 또는 반복 문자 해시다.
-- pg_get_function_arguments는 기본값 pg_catalog.now()를 "DEFAULT now()"로 보여 준다.
-- 함수 호출과 그 결과로 바뀐 행 확인은 서로 다른 문장으로 나눈다.
-- 마지막 SQLSTATE P0001과 SAJU_CHAT_FREE_LIMIT_PREFLIGHT_OK 예외만 성공이다.
-- 실행 역할은 anon, authenticated, service_role로 set role 할 수 있어야 한다.
-- 실제 로그인·Auth 세션·Data API 검증이 아니다.
rollback;
begin;

create function pg_temp.saju_chat_free_limit_assert(ok boolean, label text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if ok is distinct from true then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_CHAT_FREE_LIMIT_ASSERT_FAILED: ' || label;
  end if;
end;
$$;

create function pg_temp.saju_chat_free_limit_expected_error(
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
  raise exception using
    errcode = 'P0001',
    message = 'SAJU_CHAT_FREE_LIMIT_EXPECTED_ERROR_MISSING: ' || label;
end;
$$;

create function pg_temp.saju_chat_free_limit_expected_check(
  command text,
  constraint_name text,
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
    if sqlstate <> '23514' then
      raise;
    end if;
    if pg_catalog.strpos(sqlerrm, constraint_name) = 0 then
      raise exception using
        errcode = 'P0001',
        message = 'SAJU_CHAT_FREE_LIMIT_ASSERT_FAILED: ' || label;
    end if;
    return;
  end;
  raise exception using
    errcode = 'P0001',
    message = 'SAJU_CHAT_FREE_LIMIT_EXPECTED_ERROR_MISSING: ' || label;
end;
$$;

grant execute on function pg_temp.saju_chat_free_limit_assert(boolean, text)
to anon, authenticated, service_role;
grant execute on function pg_temp.saju_chat_free_limit_expected_error(text, text, text)
to anon, authenticated, service_role;
grant execute on function pg_temp.saju_chat_free_limit_expected_check(text, text, text)
to anon, authenticated, service_role;

-- BEGIN EXACT MIGRATION
-- 비회원 무료 질문은 대화방마다 1개다. 쿠키를 지우면 새 방을 만들어 다시 받을 수 있다.
-- 서버는 같은 접속 기준(client_key_hash)으로 24시간에 무료 질문 5개까지만 허용한다.
-- 이 테이블은 그 횟수를 세는 기록이다. 5개 제한 자체는 서버가 행 수로 판단한다.
-- client_key_hash는 64자다. 접속 원문은 저장하지 않는다.
-- 서버(service_role)만 읽고 쓰고 지운다. 관리자 조회는 없다.
-- public·anon·authenticated에는 권한을 주지 않는다.
-- 만든 지 24시간이 지난 기록은 purge_saju_chat_retention이 지운다.
-- 전제: 20261204150000_saju_chat.sql의 대화방 테이블과 파기 함수.
-- 대화방 1년, 미결제 상담권 30일, 상담권 5년 삭제는 그 함수의 원래 문장 그대로다.
-- purge_saju_retention은 바꾸지 않는다.
do $prerequisite$
declare
  missing text[] := '{}';
begin
  if to_regclass('public.saju_chat_free_attempts') is not null then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_CHAT_FREE_LIMIT_ALREADY_EXISTS';
  end if;

  if to_regclass('public.saju_chat_threads') is null then
    missing := array_append(missing, 'public.saju_chat_threads');
  end if;
  if to_regprocedure('public.purge_saju_chat_retention(timestamptz)') is null then
    missing := array_append(
      missing,
      'public.purge_saju_chat_retention(timestamptz)'
    );
  end if;

  if cardinality(missing) > 0 then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_CHAT_FREE_LIMIT_PREREQUISITE_FAILED: '
        || array_to_string(missing, ', ');
  end if;
end;
$prerequisite$;

create table public.saju_chat_free_attempts (
  id uuid primary key default gen_random_uuid(),
  client_key_hash text not null
    constraint saju_chat_free_attempts_client_key_hash_check
    check (char_length(client_key_hash) = 64),
  created_at timestamptz not null default now()
);

create index saju_chat_free_attempts_client_key_created_idx
on public.saju_chat_free_attempts (client_key_hash, created_at desc);

create index saju_chat_free_attempts_created_at_idx
on public.saju_chat_free_attempts (created_at);

alter table public.saju_chat_free_attempts enable row level security;

revoke all on public.saju_chat_free_attempts
from public, anon, authenticated, service_role;

grant select, insert, delete on public.saju_chat_free_attempts
to service_role;

-- 매일 한 번 서버가 호출한다. 본문은 남기지 않고 건수만 돌려준다.
-- 대화방·미결제 상담권·5년 지난 상담권 삭제는 20261204150000과 글자가 같다.
-- 그 다음에 24시간이 지난 무료 질문 기록을 지운다.
-- create or replace는 기존 실행 권한을 바꾸지 않는다.
-- 아래 revoke·grant로 service_role만 실행할 수 있게 다시 맞춘다.
create or replace function public.purge_saju_chat_retention(
  p_now timestamptz default pg_catalog.now()
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  chat_threads_deleted integer := 0;
  unpaid_passes_deleted integer := 0;
  old_passes_deleted integer := 0;
  free_attempts_deleted integer := 0;
begin
  delete from public.saju_chat_threads
  where last_used_at < p_now - interval '1 year';
  get diagnostics chat_threads_deleted = row_count;

  delete from public.saju_chat_passes
  where payment_status in ('pending', 'cancelled')
    and paid_at is null
    and created_at < p_now - interval '30 days';
  get diagnostics unpaid_passes_deleted = row_count;

  delete from public.saju_chat_passes
  where paid_at < p_now - interval '5 years';
  get diagnostics old_passes_deleted = row_count;

  delete from public.saju_chat_free_attempts
  where created_at < p_now - interval '24 hours';
  get diagnostics free_attempts_deleted = row_count;

  return pg_catalog.jsonb_build_object(
    'chat_threads_deleted', chat_threads_deleted,
    'unpaid_passes_deleted', unpaid_passes_deleted,
    'old_passes_deleted', old_passes_deleted,
    'free_attempts_deleted', free_attempts_deleted
  );
end;
$$;

revoke all on function public.purge_saju_chat_retention(timestamptz)
from public, anon, authenticated;

grant execute on function public.purge_saju_chat_retention(timestamptz)
to service_role;

-- 되돌리기. 아래를 이 순서대로 실행한다.
-- 1. drop table if exists public.saju_chat_free_attempts;
-- 2. 아래 create or replace로 purge_saju_chat_retention을
--    20261204150000의 원래 본문(키 3개)으로 되돌린다.
--
-- create or replace function public.purge_saju_chat_retention(
--   p_now timestamptz default pg_catalog.now()
-- )
-- returns jsonb
-- language plpgsql
-- security definer
-- set search_path = ''
-- as $$
-- declare
--   chat_threads_deleted integer := 0;
--   unpaid_passes_deleted integer := 0;
--   old_passes_deleted integer := 0;
-- begin
--   delete from public.saju_chat_threads
--   where last_used_at < p_now - interval '1 year';
--   get diagnostics chat_threads_deleted = row_count;
--
--   delete from public.saju_chat_passes
--   where payment_status in ('pending', 'cancelled')
--     and paid_at is null
--     and created_at < p_now - interval '30 days';
--   get diagnostics unpaid_passes_deleted = row_count;
--
--   delete from public.saju_chat_passes
--   where paid_at < p_now - interval '5 years';
--   get diagnostics old_passes_deleted = row_count;
--
--   return pg_catalog.jsonb_build_object(
--     'chat_threads_deleted', chat_threads_deleted,
--     'unpaid_passes_deleted', unpaid_passes_deleted,
--     'old_passes_deleted', old_passes_deleted
--   );
-- end;
-- $$;
--
-- revoke all on function public.purge_saju_chat_retention(timestamptz)
-- from public, anon, authenticated;
--
-- grant execute on function public.purge_saju_chat_retention(timestamptz)
-- to service_role;
-- END EXACT MIGRATION

select pg_temp.saju_chat_free_limit_assert(
  (
    select count(*) = 3
    from pg_attribute as attribute
    where attribute.attrelid = 'public.saju_chat_free_attempts'::regclass
      and attribute.attnum > 0
      and not attribute.attisdropped
  )
  and (
    select count(*) = 3
    from (
      values
        ('id', 'uuid', true),
        ('client_key_hash', 'text', true),
        ('created_at', 'timestamp with time zone', true)
    ) as expected(name, type_name, required)
    join pg_attribute as attribute
      on attribute.attrelid = 'public.saju_chat_free_attempts'::regclass
      and attribute.attname = expected.name
      and not attribute.attisdropped
      and pg_catalog.format_type(attribute.atttypid, attribute.atttypmod)
        = expected.type_name
      and attribute.attnotnull = expected.required
  )
  and (
    select pg_get_expr(definition.adbin, definition.adrelid)
      ilike '%gen_random_uuid%'
    from pg_attrdef as definition
    join pg_attribute as attribute
      on attribute.attrelid = definition.adrelid
      and attribute.attnum = definition.adnum
    where attribute.attrelid = 'public.saju_chat_free_attempts'::regclass
      and attribute.attname = 'id'
  )
  and (
    select pg_get_expr(definition.adbin, definition.adrelid) ilike '%now()%'
    from pg_attrdef as definition
    join pg_attribute as attribute
      on attribute.attrelid = definition.adrelid
      and attribute.attnum = definition.adnum
    where attribute.attrelid = 'public.saju_chat_free_attempts'::regclass
      and attribute.attname = 'created_at'
  ),
  '칸'
);
select pg_temp.saju_chat_free_limit_assert(
  (
    select pg_get_constraintdef(oid)
      ilike '%char_length(client_key_hash) = 64%'
    from pg_constraint
    where conname = 'saju_chat_free_attempts_client_key_hash_check'
  )
  and (
    select indexdef ilike '%(client_key_hash, created_at desc)%'
    from pg_indexes
    where schemaname = 'public'
      and indexname = 'saju_chat_free_attempts_client_key_created_idx'
  )
  and (
    select indexdef ilike '%(created_at)'
      and indexdef not ilike '%desc%'
    from pg_indexes
    where schemaname = 'public'
      and indexname = 'saju_chat_free_attempts_created_at_idx'
  )
  and to_regclass('public.saju_chat_free_attempts_pkey') is not null,
  'check·인덱스'
);
select pg_temp.saju_chat_free_limit_assert(
  (
    select relation.relrowsecurity
    from pg_class as relation
    where relation.oid = 'public.saju_chat_free_attempts'::regclass
  )
  and not exists (
    select 1
    from pg_policy as policy
    join pg_class as relation
      on relation.oid = policy.polrelid
    where relation.relname = 'saju_chat_free_attempts'
  )
  and not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'saju_chat_free_attempts'
  ),
  'RLS·정책 없음'
);
select pg_temp.saju_chat_free_limit_assert(
  (
    select relation.relacl is not null
      and not exists (
        select 1
        from aclexplode(relation.relacl) as acl
        where acl.grantee = 0
      )
    from pg_class as relation
    where relation.oid = 'public.saju_chat_free_attempts'::regclass
  )
  and has_table_privilege(
    'anon', 'public.saju_chat_free_attempts', 'SELECT'
  ) is not true
  and has_table_privilege(
    'anon', 'public.saju_chat_free_attempts', 'INSERT'
  ) is not true
  and has_table_privilege(
    'anon', 'public.saju_chat_free_attempts', 'UPDATE'
  ) is not true
  and has_table_privilege(
    'anon', 'public.saju_chat_free_attempts', 'DELETE'
  ) is not true
  and has_table_privilege(
    'authenticated', 'public.saju_chat_free_attempts', 'SELECT'
  ) is not true
  and has_table_privilege(
    'authenticated', 'public.saju_chat_free_attempts', 'INSERT'
  ) is not true
  and has_table_privilege(
    'authenticated', 'public.saju_chat_free_attempts', 'UPDATE'
  ) is not true
  and has_table_privilege(
    'authenticated', 'public.saju_chat_free_attempts', 'DELETE'
  ) is not true
  and has_table_privilege(
    'service_role', 'public.saju_chat_free_attempts', 'SELECT'
  )
  and has_table_privilege(
    'service_role', 'public.saju_chat_free_attempts', 'INSERT'
  )
  and has_table_privilege(
    'service_role', 'public.saju_chat_free_attempts', 'DELETE'
  )
  and has_table_privilege(
    'service_role', 'public.saju_chat_free_attempts', 'UPDATE'
  ) is not true
  and (
    select proc.proacl is not null
      and not exists (
        select 1
        from aclexplode(proc.proacl) as acl
        where acl.grantee = 0
          and acl.privilege_type = 'EXECUTE'
      )
    from pg_proc as proc
    where proc.oid = 'public.purge_saju_chat_retention(timestamptz)'::regprocedure
  )
  and has_function_privilege(
    'anon', 'public.purge_saju_chat_retention(timestamptz)', 'EXECUTE'
  ) is not true
  and has_function_privilege(
    'authenticated', 'public.purge_saju_chat_retention(timestamptz)', 'EXECUTE'
  ) is not true
  and has_function_privilege(
    'service_role', 'public.purge_saju_chat_retention(timestamptz)', 'EXECUTE'
  )
  and (
    select prosecdef
      and proconfig::text ilike '%search_path=%'
      and pg_get_function_result(oid) = 'jsonb'
      and pg_get_function_arguments(oid) ilike '%DEFAULT now()%'
      and prosrc ilike '%interval ''1 year''%'
      and prosrc ilike '%interval ''30 days''%'
      and prosrc ilike '%interval ''5 years''%'
      and prosrc ilike '%interval ''24 hours''%'
      and prosrc ilike '%saju_chat_free_attempts%'
      and prosrc ilike '%free_attempts_deleted%'
      and prosrc ilike '%chat_threads_deleted%'
      and prosrc ilike '%unpaid_passes_deleted%'
      and prosrc ilike '%old_passes_deleted%'
      and prosrc ilike '%payment_status in (''pending'', ''cancelled'')%'
      and prosrc ilike '%paid_at is null%'
      and prosrc not ilike '%purge_saju_retention%'
      and prosrc not ilike '%saju_orders%'
    from pg_proc
    where oid = 'public.purge_saju_chat_retention(timestamptz)'::regprocedure
  )
  and (
    select rolbypassrls
    from pg_roles
    where rolname = 'service_role'
  ),
  '권한·파기 함수'
);

create temporary table saju_chat_free_limit_clock (
  at timestamptz not null
);
insert into saju_chat_free_limit_clock (at)
values (timestamptz '2026-12-04 12:00:00+09');

create temporary table saju_chat_free_limit_result (
  pass integer primary key,
  body jsonb not null
);

grant select on table saju_chat_free_limit_clock to service_role;
grant select, insert on table saju_chat_free_limit_result to service_role;

set local role service_role;
select pg_temp.saju_chat_free_limit_expected_check(
  $cmd$
    insert into public.saju_chat_free_attempts (client_key_hash)
    values ('[테스트]')
  $cmd$,
  'saju_chat_free_attempts_client_key_hash_check',
  '64자 아닌 해시'
);
select pg_temp.saju_chat_free_limit_expected_check(
  $cmd$
    insert into public.saju_chat_free_attempts (client_key_hash)
    values (repeat('b', 63))
  $cmd$,
  'saju_chat_free_attempts_client_key_hash_check',
  '63자 해시'
);
insert into public.saju_chat_threads (
  guest_key_hash,
  character_key,
  gender,
  birth_input,
  chart,
  chart_version,
  created_at,
  last_used_at
) values (
  repeat('e', 64),
  'mago',
  'female',
  '{"calendar":"solar","label":"[테스트]"}'::jsonb,
  '{"pillar":"[테스트]"}'::jsonb,
  'chart-v1',
  (select at from saju_chat_free_limit_clock) - interval '400 days',
  (select at from saju_chat_free_limit_clock)
    - interval '1 year'
    - interval '1 day'
);
insert into public.saju_chat_threads (
  guest_key_hash,
  character_key,
  gender,
  birth_input,
  chart,
  chart_version,
  created_at,
  last_used_at
) values (
  repeat('f', 64),
  'seonnyeo',
  'male',
  '{"calendar":"solar","label":"[테스트]"}'::jsonb,
  '{"pillar":"[테스트]"}'::jsonb,
  'chart-v1',
  (select at from saju_chat_free_limit_clock) - interval '364 days',
  (select at from saju_chat_free_limit_clock) - interval '364 days'
);
insert into public.saju_chat_passes (
  amount,
  payment_status,
  payment_id,
  created_at
) values
  (
    9900,
    'pending',
    '[테스트]pending-31',
    (select at from saju_chat_free_limit_clock) - interval '31 days'
  ),
  (
    9900,
    'cancelled',
    '[테스트]cancelled-31',
    (select at from saju_chat_free_limit_clock) - interval '31 days'
  ),
  (
    9900,
    'pending',
    '[테스트]pending-29',
    (select at from saju_chat_free_limit_clock) - interval '29 days'
  );
insert into public.saju_chat_passes (
  amount,
  payment_status,
  payment_id,
  paid_at,
  expires_at,
  created_at
) values (
  9900,
  'paid',
  '[테스트]paid-5y',
  (select at from saju_chat_free_limit_clock)
    - interval '5 years'
    - interval '1 day',
  (select at from saju_chat_free_limit_clock)
    - interval '5 years'
    - interval '1 day'
    + interval '14 days',
  (select at from saju_chat_free_limit_clock)
    - interval '5 years'
    - interval '1 day'
);
insert into public.saju_chat_passes (
  amount,
  questions_used,
  payment_status,
  payment_id,
  paid_at,
  expires_at,
  created_at
) values (
  9900,
  1,
  'paid',
  '[테스트]paid-new',
  (select at from saju_chat_free_limit_clock) - interval '1 day',
  (select at from saju_chat_free_limit_clock) + interval '13 days',
  (select at from saju_chat_free_limit_clock) - interval '1 day'
);
insert into public.saju_chat_free_attempts (client_key_hash, created_at)
values
  (
    repeat('a', 64),
    (select at from saju_chat_free_limit_clock) - interval '25 hours'
  ),
  (
    rpad('[테스트]', 64, 'a'),
    (select at from saju_chat_free_limit_clock) - interval '23 hours'
  );
select pg_temp.saju_chat_free_limit_assert(
  (
    select count(*) = 2
    from public.saju_chat_threads
    where birth_input ->> 'label' = '[테스트]'
  )
  and (
    select count(*) = 5
    from public.saju_chat_passes
    where payment_id like '[테스트]%'
  )
  and (
    select count(*) = 2
    from public.saju_chat_free_attempts
    where client_key_hash in (repeat('a', 64), rpad('[테스트]', 64, 'a'))
  )
  and (
    select char_length(client_key_hash) = 64
    from public.saju_chat_free_attempts
    where client_key_hash = rpad('[테스트]', 64, 'a')
  ),
  'service_role 읽기·쓰기'
);
select pg_temp.saju_chat_free_limit_expected_error(
  $cmd$
    update public.saju_chat_free_attempts
    set client_key_hash = repeat('d', 64)
  $cmd$,
  '42501',
  'service_role update'
);
reset role;

set local role anon;
select pg_temp.saju_chat_free_limit_expected_error(
  $cmd$select id from public.saju_chat_free_attempts$cmd$,
  '42501',
  'anon select'
);
select pg_temp.saju_chat_free_limit_expected_error(
  $cmd$
    insert into public.saju_chat_free_attempts (client_key_hash)
    values (repeat('a', 64))
  $cmd$,
  '42501',
  'anon insert'
);
select pg_temp.saju_chat_free_limit_expected_error(
  $cmd$
    select public.purge_saju_chat_retention(
      timestamptz '2026-12-04 12:00:00+09'
    )
  $cmd$,
  '42501',
  'anon 함수 실행'
);
reset role;

set local role authenticated;
select pg_temp.saju_chat_free_limit_expected_error(
  $cmd$select id from public.saju_chat_free_attempts$cmd$,
  '42501',
  'authenticated select'
);
select pg_temp.saju_chat_free_limit_expected_error(
  $cmd$
    insert into public.saju_chat_free_attempts (client_key_hash)
    values (repeat('a', 64))
  $cmd$,
  '42501',
  'authenticated insert'
);
select pg_temp.saju_chat_free_limit_expected_error(
  $cmd$
    select public.purge_saju_chat_retention(
      timestamptz '2026-12-04 12:00:00+09'
    )
  $cmd$,
  '42501',
  'authenticated 함수 실행'
);
reset role;

set local role service_role;
select pg_temp.saju_chat_free_limit_assert(
  (
    select count(*) = 2
    from public.saju_chat_threads
    where birth_input ->> 'label' = '[테스트]'
  )
  and (
    select count(*) = 5
    from public.saju_chat_passes
    where payment_id like '[테스트]%'
  )
  and (
    select count(*) = 2
    from public.saju_chat_free_attempts
    where client_key_hash in (repeat('a', 64), rpad('[테스트]', 64, 'a'))
  ),
  '실행 거부 뒤 테스트 행 유지'
);
insert into saju_chat_free_limit_result (pass, body)
select 1, public.purge_saju_chat_retention(
  (select at from saju_chat_free_limit_clock)
);
select pg_temp.saju_chat_free_limit_assert(
  (
    select body = pg_catalog.jsonb_build_object(
      'chat_threads_deleted', 1,
      'unpaid_passes_deleted', 2,
      'old_passes_deleted', 1,
      'free_attempts_deleted', 1
    )
      and (select count(*) from pg_catalog.jsonb_object_keys(body)) = 4
      and jsonb_typeof(body -> 'chat_threads_deleted') = 'number'
      and jsonb_typeof(body -> 'unpaid_passes_deleted') = 'number'
      and jsonb_typeof(body -> 'old_passes_deleted') = 'number'
      and jsonb_typeof(body -> 'free_attempts_deleted') = 'number'
    from saju_chat_free_limit_result
    where pass = 1
  ),
  '첫 호출 건수'
);
select pg_temp.saju_chat_free_limit_assert(
  (
    select count(*) = 0
    from public.saju_chat_threads
    where guest_key_hash = repeat('e', 64)
  )
  and (
    select character_key = 'seonnyeo'
      and gender = 'male'
      and user_id is null
      and guest_key_hash = repeat('f', 64)
      and not free_question_used
      and birth_input ->> 'label' = '[테스트]'
      and chart ->> 'pillar' = '[테스트]'
      and chart_version = 'chart-v1'
      and last_used_at = (select at from saju_chat_free_limit_clock)
        - interval '364 days'
    from public.saju_chat_threads
    where guest_key_hash = repeat('f', 64)
  ),
  '1년 지난 방 삭제, 안 지난 방 유지'
);
select pg_temp.saju_chat_free_limit_assert(
  (
    select count(*) = 0
    from public.saju_chat_passes
    where payment_id in (
      '[테스트]pending-31',
      '[테스트]cancelled-31',
      '[테스트]paid-5y'
    )
  )
  and (
    select payment_status = 'pending'
      and paid_at is null
      and user_id is null
      and amount = 9900
      and created_at = (select at from saju_chat_free_limit_clock)
        - interval '29 days'
    from public.saju_chat_passes
    where payment_id = '[테스트]pending-29'
  )
  and (
    select payment_status = 'paid'
      and amount = 9900
      and questions_used = 1
      and user_id is null
      and paid_at = (select at from saju_chat_free_limit_clock)
        - interval '1 day'
      and expires_at = (select at from saju_chat_free_limit_clock)
        + interval '13 days'
    from public.saju_chat_passes
    where payment_id = '[테스트]paid-new'
  ),
  '30일 지난 미결제 상담권 삭제, 5년 지난 상담권 삭제'
);
select pg_temp.saju_chat_free_limit_assert(
  (
    select count(*) = 0
    from public.saju_chat_free_attempts
    where client_key_hash = repeat('a', 64)
  )
  and (
    select count(*) = 1
      and bool_and(
        created_at = (select at from saju_chat_free_limit_clock)
          - interval '23 hours'
      )
    from public.saju_chat_free_attempts
    where client_key_hash = rpad('[테스트]', 64, 'a')
  ),
  '25시간 지난 기록 삭제, 23시간 기록 유지'
);
insert into saju_chat_free_limit_result (pass, body)
select 2, public.purge_saju_chat_retention(
  (select at from saju_chat_free_limit_clock)
);
select pg_temp.saju_chat_free_limit_assert(
  (
    select body = pg_catalog.jsonb_build_object(
      'chat_threads_deleted', 0,
      'unpaid_passes_deleted', 0,
      'old_passes_deleted', 0,
      'free_attempts_deleted', 0
    )
    from saju_chat_free_limit_result
    where pass = 2
  )
  and (
    select count(*) = 1
    from public.saju_chat_threads
    where guest_key_hash = repeat('f', 64)
  )
  and (
    select count(*) = 1
    from public.saju_chat_passes
    where payment_id = '[테스트]pending-29'
  )
  and (
    select count(*) = 1
    from public.saju_chat_free_attempts
    where client_key_hash = rpad('[테스트]', 64, 'a')
  ),
  '두 번째 호출 모두 0'
);
delete from public.saju_chat_free_attempts
where client_key_hash = rpad('[테스트]', 64, 'a');
select pg_temp.saju_chat_free_limit_assert(
  (
    select count(*) = 0
    from public.saju_chat_free_attempts
    where client_key_hash = rpad('[테스트]', 64, 'a')
  ),
  'service_role delete'
);
reset role;

do $preflight_ok$
begin
  raise exception using
    errcode = 'P0001',
    message = 'SAJU_CHAT_FREE_LIMIT_PREFLIGHT_OK: 테이블·칸·check·인덱스, RLS, anon·authenticated select·insert 불가, service_role select·insert·delete 가능, 64자 아닌 해시 거부, 25시간 지난 기록 삭제·23시간 기록 유지, 1년 지난 방 삭제·안 지난 방 유지, 30일 지난 미결제 상담권 삭제, 5년 지난 상담권 삭제, 반환 키 4개 정수, 두 번째 호출 모두 0, anon·authenticated 함수 실행 불가. 테스트 행은 의도된 전체 롤백으로 제거됨. 실제 로그인·Auth 세션·Data API 검증이 아니다.';
end;
$preflight_ok$;
