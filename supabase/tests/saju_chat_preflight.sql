-- AI 사주 대화방·메시지·상담권을 운영에 적용하기 전에 한 트랜잭션으로 검사한다.
-- 전제: auth.users, public.profiles, private.is_admin(), private.set_updated_at()이 있다.
-- saju_orders와 saju_retention은 전제가 아니다. 그 마이그레이션은 이 파일에 넣지 않는다.
-- 아래 EXACT MIGRATION이 supabase/migrations/20261204150000_saju_chat.sql 본문이다.
-- 관리자 조회는 saju_orders와 같이 authenticated select와 private.is_admin() 정책이다.
-- 그래서 anon의 select는 거부되고, 비관리자 authenticated는 대화방·상담권 행이 보이지 않는다.
-- 메시지 select와 세 테이블의 쓰기는 anon·authenticated 모두 거부된다.
-- service_role은 RLS를 우회하고 읽고 쓴다(Supabase service_role 기본).
-- 상담권 user_id null, 회원 삭제 후 행 유지, refunded의 paid_at, 차감·되돌리기도 검사한다.
-- 조건에 맞는 기존 행도 이 트랜잭션 안에서 지운다. 성공 예외가 전체를 되돌린다.
-- COMMIT하지 않는다.
-- 테스트 행 이름·값은 "[테스트]"를 넣는다.
-- 마지막 SQLSTATE P0001과 SAJU_CHAT_PREFLIGHT_OK 예외만 성공이다.
-- 실행 역할은 anon, authenticated, service_role로 set role 할 수 있어야 한다.
-- 실제 로그인·Auth 세션·Data API 검증이 아니다.
rollback;
begin;

create function pg_temp.saju_chat_assert(ok boolean, label text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if ok is distinct from true then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_CHAT_ASSERT_FAILED: ' || label;
  end if;
end;
$$;

create function pg_temp.saju_chat_expected_error(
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
    message = 'SAJU_CHAT_EXPECTED_ERROR_MISSING: ' || label;
end;
$$;

create function pg_temp.saju_chat_expected_check(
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
        message = 'SAJU_CHAT_ASSERT_FAILED: ' || label;
    end if;
    return;
  end;
  raise exception using
    errcode = 'P0001',
    message = 'SAJU_CHAT_EXPECTED_ERROR_MISSING: ' || label;
end;
$$;

grant execute on function pg_temp.saju_chat_assert(boolean, text)
to anon, authenticated, service_role;
grant execute on function pg_temp.saju_chat_expected_error(text, text, text)
to anon, authenticated, service_role;
grant execute on function pg_temp.saju_chat_expected_check(text, text, text)
to anon, authenticated, service_role;

-- BEGIN EXACT MIGRATION
-- AI 사주 대화 탭(2027-01-31).
-- 대화방 하나에는 캐릭터 하나와 사주 명식 하나가 있다.
-- 무료 질문은 대화방마다 첫 1개다. free_question_used로 표시한다.
-- 상담권은 9,900원, 질문 10개, 결제 후 14일이다. 금액과 만료 시각은 결제 때 넣는다.
-- 대화방과 메시지는 마지막 이용 후 1년이 지나면 지운다. 메시지는 대화방을 지우면 따라 지워진다.
-- 결제되지 않은 상담권(pending·cancelled이고 paid_at이 null)은 만든 지 30일이 지나면 지운다.
-- paid_at이 있는 상담권은 그 시각 후 5년이 지나면 지운다.
-- 이 마이그레이션은 saju_orders와 saju_retention에 의존하지 않는다.
-- purge_saju_retention은 바꾸지 않는다.
-- 서버(service_role)가 읽고 쓴다. anon에는 테이블 권한을 주지 않는다.
-- 관리자 조회는 saju_orders와 같이 authenticated의 select와 private.is_admin() 정책이다.
-- 상담권과 대화방만 조회한다. 관리자 쓰기와 메시지 직접 조회는 없다.
-- 상담권 user_id는 null을 허용하고 auth.users를 on delete set null로 참조한다.
-- 회원을 지우면 결제 기록의 회원 연결만 끊긴다. 상담권 행은 paid_at 기준 5년 보관 규칙을 따른다.
-- private.delete_own_account()는 바꾸지 않는다.
-- paid와 refunded는 paid_at이 있어야 한다. paid는 기존처럼 expires_at도 있어야 한다.
do $prerequisite$
declare
  missing text[] := '{}';
begin
  if to_regclass('public.saju_chat_threads') is not null
    or to_regclass('public.saju_chat_messages') is not null
    or to_regclass('public.saju_chat_passes') is not null
    or to_regprocedure('public.purge_saju_chat_retention(timestamptz)') is not null
    or to_regprocedure('public.consume_saju_chat_pass(uuid, timestamptz)') is not null
    or to_regprocedure('public.release_saju_chat_pass(uuid)') is not null
  then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_CHAT_ALREADY_EXISTS';
  end if;

  if to_regclass('auth.users') is null then
    missing := array_append(missing, 'auth.users');
  end if;
  if to_regprocedure('private.is_admin()') is null then
    missing := array_append(missing, 'private.is_admin()');
  end if;
  if to_regprocedure('private.set_updated_at()') is null then
    missing := array_append(missing, 'private.set_updated_at()');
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
      message = 'SAJU_CHAT_PREREQUISITE_FAILED: '
        || array_to_string(missing, ', ');
  end if;
end;
$prerequisite$;

create table public.saju_chat_threads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid
    constraint saju_chat_threads_user_id_fkey
    references auth.users (id)
    on delete cascade,
  guest_key_hash text
    constraint saju_chat_threads_guest_key_hash_check
    check (
      guest_key_hash is null
      or char_length(guest_key_hash) = 64
    ),
  character_key text not null
    constraint saju_chat_threads_character_key_check
    check (character_key in ('mago', 'seonnyeo', 'todak')),
  gender text not null
    constraint saju_chat_threads_gender_check
    check (gender in ('female', 'male')),
  birth_input jsonb not null
    constraint saju_chat_threads_birth_input_check
    check (jsonb_typeof(birth_input) = 'object'),
  chart jsonb not null
    constraint saju_chat_threads_chart_check
    check (jsonb_typeof(chart) = 'object'),
  chart_version text not null
    constraint saju_chat_threads_chart_version_check
    check (char_length(chart_version) between 1 and 40),
  free_question_used boolean not null default false,
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  constraint saju_chat_threads_owner_check
    check (user_id is not null or guest_key_hash is not null)
);

create table public.saju_chat_passes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid
    constraint saju_chat_passes_user_id_fkey
    references auth.users (id)
    on delete set null,
  amount integer not null
    constraint saju_chat_passes_amount_check
    check (amount > 0),
  questions_total integer not null default 10
    constraint saju_chat_passes_questions_total_check
    check (questions_total > 0),
  questions_used integer not null default 0,
  payment_status text not null default 'pending'
    constraint saju_chat_passes_payment_status_check
    check (payment_status in ('pending', 'paid', 'cancelled', 'refunded')),
  payment_id text
    constraint saju_chat_passes_payment_id_key unique,
  paid_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint saju_chat_passes_questions_used_check
    check (questions_used between 0 and questions_total),
  constraint saju_chat_passes_paid_check
    check (
      payment_status <> 'paid'
      or (paid_at is not null and expires_at is not null)
    ),
  constraint saju_chat_passes_settled_paid_at_check
    check (
      payment_status not in ('paid', 'refunded')
      or paid_at is not null
    )
);

create table public.saju_chat_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null
    constraint saju_chat_messages_thread_id_fkey
    references public.saju_chat_threads (id)
    on delete cascade,
  role text not null
    constraint saju_chat_messages_role_check
    check (role in ('user', 'assistant')),
  content jsonb not null
    constraint saju_chat_messages_content_check
    check (jsonb_typeof(content) = 'object'),
  locked boolean not null default false,
  pass_id uuid
    constraint saju_chat_messages_pass_id_fkey
    references public.saju_chat_passes (id)
    on delete set null,
  prompt_version text,
  created_at timestamptz not null default now()
);

create index saju_chat_threads_user_last_used_idx
on public.saju_chat_threads (user_id, last_used_at desc);

create index saju_chat_threads_guest_last_used_idx
on public.saju_chat_threads (guest_key_hash, last_used_at desc);

create index saju_chat_threads_last_used_at_idx
on public.saju_chat_threads (last_used_at);

create index saju_chat_messages_thread_created_idx
on public.saju_chat_messages (thread_id, created_at);

create index saju_chat_passes_user_created_idx
on public.saju_chat_passes (user_id, created_at desc);

create trigger saju_chat_passes_set_updated_at
before update on public.saju_chat_passes
for each row execute function private.set_updated_at();

alter table public.saju_chat_threads enable row level security;
alter table public.saju_chat_messages enable row level security;
alter table public.saju_chat_passes enable row level security;

create policy saju_chat_threads_select_admin
on public.saju_chat_threads
for select
to authenticated
using ((select private.is_admin()));

create policy saju_chat_passes_select_admin
on public.saju_chat_passes
for select
to authenticated
using ((select private.is_admin()));

revoke all on public.saju_chat_threads,
  public.saju_chat_messages,
  public.saju_chat_passes
from public, anon, authenticated, service_role;

grant select on public.saju_chat_threads, public.saju_chat_passes
to authenticated;

grant select, insert, update, delete
on public.saju_chat_threads,
  public.saju_chat_messages,
  public.saju_chat_passes
to service_role;

-- 매일 한 번 서버가 호출한다. 본문은 남기지 않고 건수만 돌려준다.
-- 소유자 권한으로 지운다. 메시지는 대화방 삭제의 cascade로 지워진다.
create function public.purge_saju_chat_retention(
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

  return pg_catalog.jsonb_build_object(
    'chat_threads_deleted', chat_threads_deleted,
    'unpaid_passes_deleted', unpaid_passes_deleted,
    'old_passes_deleted', old_passes_deleted
  );
end;
$$;

revoke all on function public.purge_saju_chat_retention(timestamptz)
from public, anon, authenticated;

grant execute on function public.purge_saju_chat_retention(timestamptz)
to service_role;

-- 서버가 질문 하나를 차감할 때 이 이름과 형태로 부른다.
-- 결제됐고 만료 전이며 남은 질문이 있는 상담권 중 만료가 빠른 것을 잠그고 사용 수를 1 올린다.
-- 없으면 0행이다.
create function public.consume_saju_chat_pass(
  p_user_id uuid,
  p_now timestamptz default pg_catalog.now()
)
returns table (pass_id uuid, remaining integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  chosen_id uuid;
begin
  select candidate.id
  into chosen_id
  from public.saju_chat_passes as candidate
  where candidate.user_id = p_user_id
    and candidate.payment_status = 'paid'
    and candidate.expires_at > p_now
    and candidate.questions_used < candidate.questions_total
  order by candidate.expires_at asc
  for update skip locked
  limit 1;

  if chosen_id is null then
    return;
  end if;

  return query
  update public.saju_chat_passes as pass
  set questions_used = pass.questions_used + 1
  where pass.id = chosen_id
  returning pass.id, pass.questions_total - pass.questions_used;
end;
$$;

revoke all on function public.consume_saju_chat_pass(uuid, timestamptz)
from public, anon, authenticated;

grant execute on function public.consume_saju_chat_pass(uuid, timestamptz)
to service_role;

-- 답을 만들지 못했을 때 방금 차감한 질문을 되돌린다.
-- 사용 수가 0보다 클 때만 1 내리고 남은 수를 돌려준다. 행이 없거나 0이면 null이다.
create function public.release_saju_chat_pass(p_pass_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  next_remaining integer;
begin
  update public.saju_chat_passes as pass
  set questions_used = pass.questions_used - 1
  where pass.id = p_pass_id
    and pass.questions_used > 0
  returning pass.questions_total - pass.questions_used
  into next_remaining;

  if not found then
    return null;
  end if;

  return next_remaining;
end;
$$;

revoke all on function public.release_saju_chat_pass(uuid)
from public, anon, authenticated;

grant execute on function public.release_saju_chat_pass(uuid)
to service_role;

-- 되돌리기. 아래를 이 순서대로 실행한다.
-- 1. drop function if exists public.purge_saju_chat_retention(timestamptz);
-- 2. drop function if exists public.consume_saju_chat_pass(uuid, timestamptz);
-- 3. drop function if exists public.release_saju_chat_pass(uuid);
-- 4. drop table if exists public.saju_chat_messages;
-- 5. drop table if exists public.saju_chat_passes;
-- 6. drop table if exists public.saju_chat_threads;
-- END EXACT MIGRATION

select pg_temp.saju_chat_assert(
  (
    select count(*) = 11
    from (
      values
        ('id', 'uuid', true),
        ('user_id', 'uuid', false),
        ('guest_key_hash', 'text', false),
        ('character_key', 'text', true),
        ('gender', 'text', true),
        ('birth_input', 'jsonb', true),
        ('chart', 'jsonb', true),
        ('chart_version', 'text', true),
        ('free_question_used', 'boolean', true),
        ('created_at', 'timestamp with time zone', true),
        ('last_used_at', 'timestamp with time zone', true)
    ) as expected(name, type_name, required)
    join pg_attribute as attribute
      on attribute.attrelid = 'public.saju_chat_threads'::regclass
      and attribute.attname = expected.name
      and not attribute.attisdropped
      and pg_catalog.format_type(attribute.atttypid, attribute.atttypmod)
        = expected.type_name
      and attribute.attnotnull = expected.required
  )
  and (
    select count(*) = 8
    from (
      values
        ('id', 'uuid', true),
        ('thread_id', 'uuid', true),
        ('role', 'text', true),
        ('content', 'jsonb', true),
        ('locked', 'boolean', true),
        ('pass_id', 'uuid', false),
        ('prompt_version', 'text', false),
        ('created_at', 'timestamp with time zone', true)
    ) as expected(name, type_name, required)
    join pg_attribute as attribute
      on attribute.attrelid = 'public.saju_chat_messages'::regclass
      and attribute.attname = expected.name
      and not attribute.attisdropped
      and pg_catalog.format_type(attribute.atttypid, attribute.atttypmod)
        = expected.type_name
      and attribute.attnotnull = expected.required
  )
  and (
    select count(*) = 11
    from (
      values
        ('id', 'uuid', true),
        ('user_id', 'uuid', false),
        ('amount', 'integer', true),
        ('questions_total', 'integer', true),
        ('questions_used', 'integer', true),
        ('payment_status', 'text', true),
        ('payment_id', 'text', false),
        ('paid_at', 'timestamp with time zone', false),
        ('expires_at', 'timestamp with time zone', false),
        ('created_at', 'timestamp with time zone', true),
        ('updated_at', 'timestamp with time zone', true)
    ) as expected(name, type_name, required)
    join pg_attribute as attribute
      on attribute.attrelid = 'public.saju_chat_passes'::regclass
      and attribute.attname = expected.name
      and not attribute.attisdropped
      and pg_catalog.format_type(attribute.atttypid, attribute.atttypmod)
        = expected.type_name
      and attribute.attnotnull = expected.required
  ),
  '칸'
);
select pg_temp.saju_chat_assert(
  (
    select pg_get_expr(definition.adbin, definition.adrelid) ilike '%gen_random_uuid%'
    from pg_attrdef as definition
    join pg_attribute as attribute
      on attribute.attrelid = definition.adrelid
      and attribute.attnum = definition.adnum
    where attribute.attrelid = 'public.saju_chat_threads'::regclass
      and attribute.attname = 'id'
  )
  and (
    select pg_get_expr(definition.adbin, definition.adrelid) ~* '^false($|::)'
    from pg_attrdef as definition
    join pg_attribute as attribute
      on attribute.attrelid = definition.adrelid
      and attribute.attnum = definition.adnum
    where attribute.attrelid = 'public.saju_chat_threads'::regclass
      and attribute.attname = 'free_question_used'
  )
  and (
    select pg_get_expr(definition.adbin, definition.adrelid) ~* '^false($|::)'
    from pg_attrdef as definition
    join pg_attribute as attribute
      on attribute.attrelid = definition.adrelid
      and attribute.attnum = definition.adnum
    where attribute.attrelid = 'public.saju_chat_messages'::regclass
      and attribute.attname = 'locked'
  )
  and (
    select pg_get_expr(definition.adbin, definition.adrelid) ~ '^10($|::)'
    from pg_attrdef as definition
    join pg_attribute as attribute
      on attribute.attrelid = definition.adrelid
      and attribute.attnum = definition.adnum
    where attribute.attrelid = 'public.saju_chat_passes'::regclass
      and attribute.attname = 'questions_total'
  )
  and (
    select pg_get_expr(definition.adbin, definition.adrelid) ~ '^0($|::)'
    from pg_attrdef as definition
    join pg_attribute as attribute
      on attribute.attrelid = definition.adrelid
      and attribute.attnum = definition.adnum
    where attribute.attrelid = 'public.saju_chat_passes'::regclass
      and attribute.attname = 'questions_used'
  )
  and (
    select pg_get_expr(definition.adbin, definition.adrelid) ilike '%pending%'
    from pg_attrdef as definition
    join pg_attribute as attribute
      on attribute.attrelid = definition.adrelid
      and attribute.attnum = definition.adnum
    where attribute.attrelid = 'public.saju_chat_passes'::regclass
      and attribute.attname = 'payment_status'
  ),
  '기본값'
);
select pg_temp.saju_chat_assert(
  (
    select pg_get_constraintdef(oid) ilike '%char_length(guest_key_hash) = 64%'
    from pg_constraint
    where conname = 'saju_chat_threads_guest_key_hash_check'
  )
  and (
    select pg_get_constraintdef(oid) ilike '%mago%'
      and pg_get_constraintdef(oid) ilike '%seonnyeo%'
      and pg_get_constraintdef(oid) ilike '%todak%'
    from pg_constraint
    where conname = 'saju_chat_threads_character_key_check'
  )
  and (
    select pg_get_constraintdef(oid) ilike '%female%'
      and pg_get_constraintdef(oid) ilike '%male%'
    from pg_constraint
    where conname = 'saju_chat_threads_gender_check'
  )
  and (
    select pg_get_constraintdef(oid) ilike '%jsonb_typeof(birth_input)%'
      and pg_get_constraintdef(oid) ilike '%object%'
    from pg_constraint
    where conname = 'saju_chat_threads_birth_input_check'
  )
  and (
    select pg_get_constraintdef(oid) ilike '%jsonb_typeof(chart)%'
      and pg_get_constraintdef(oid) ilike '%object%'
    from pg_constraint
    where conname = 'saju_chat_threads_chart_check'
  )
  and (
    select pg_get_constraintdef(oid) ilike '%char_length(chart_version)%'
      and pg_get_constraintdef(oid) ilike '%40%'
    from pg_constraint
    where conname = 'saju_chat_threads_chart_version_check'
  )
  and (
    select pg_get_constraintdef(oid) ilike '%user_id IS NOT NULL%'
      and pg_get_constraintdef(oid) ilike '%guest_key_hash IS NOT NULL%'
    from pg_constraint
    where conname = 'saju_chat_threads_owner_check'
  )
  and (
    select pg_get_constraintdef(oid) ilike '%amount > 0%'
    from pg_constraint
    where conname = 'saju_chat_passes_amount_check'
  )
  and (
    select pg_get_constraintdef(oid) ilike '%questions_total > 0%'
    from pg_constraint
    where conname = 'saju_chat_passes_questions_total_check'
  )
  and (
    select pg_get_constraintdef(oid) ilike '%questions_used%'
      and pg_get_constraintdef(oid) ilike '%questions_total%'
    from pg_constraint
    where conname = 'saju_chat_passes_questions_used_check'
  )
  and (
    select pg_get_constraintdef(oid) ilike '%pending%'
      and pg_get_constraintdef(oid) ilike '%paid%'
      and pg_get_constraintdef(oid) ilike '%cancelled%'
      and pg_get_constraintdef(oid) ilike '%refunded%'
    from pg_constraint
    where conname = 'saju_chat_passes_payment_status_check'
  )
  and (
    select pg_get_constraintdef(oid) ilike '%paid_at IS NOT NULL%'
      and pg_get_constraintdef(oid) ilike '%expires_at IS NOT NULL%'
    from pg_constraint
    where conname = 'saju_chat_passes_paid_check'
  )
  and (
    select pg_get_constraintdef(oid) ilike '%refunded%'
      and pg_get_constraintdef(oid) ilike '%paid_at IS NOT NULL%'
    from pg_constraint
    where conname = 'saju_chat_passes_settled_paid_at_check'
  )
  and (
    select pg_get_constraintdef(oid) ilike '%user%'
      and pg_get_constraintdef(oid) ilike '%assistant%'
    from pg_constraint
    where conname = 'saju_chat_messages_role_check'
  )
  and (
    select pg_get_constraintdef(oid) ilike '%jsonb_typeof(content)%'
      and pg_get_constraintdef(oid) ilike '%object%'
    from pg_constraint
    where conname = 'saju_chat_messages_content_check'
  ),
  'check'
);
select pg_temp.saju_chat_assert(
  (
    select pg_get_constraintdef(oid) ilike '%auth.users%'
      and pg_get_constraintdef(oid) ilike '%ON DELETE CASCADE%'
    from pg_constraint
    where conname = 'saju_chat_threads_user_id_fkey'
  )
  and (
    select pg_get_constraintdef(oid) ilike '%auth.users%'
      and pg_get_constraintdef(oid) ilike '%ON DELETE SET NULL%'
    from pg_constraint
    where conname = 'saju_chat_passes_user_id_fkey'
  )
  and (
    select pg_get_constraintdef(oid) ilike '%saju_chat_threads%'
      and pg_get_constraintdef(oid) ilike '%ON DELETE CASCADE%'
    from pg_constraint
    where conname = 'saju_chat_messages_thread_id_fkey'
  )
  and (
    select pg_get_constraintdef(oid) ilike '%saju_chat_passes%'
      and pg_get_constraintdef(oid) ilike '%ON DELETE SET NULL%'
    from pg_constraint
    where conname = 'saju_chat_messages_pass_id_fkey'
  )
  and (
    select indexdef ilike '%(user_id, last_used_at desc)%'
    from pg_indexes
    where schemaname = 'public'
      and indexname = 'saju_chat_threads_user_last_used_idx'
  )
  and (
    select indexdef ilike '%(guest_key_hash, last_used_at desc)%'
    from pg_indexes
    where schemaname = 'public'
      and indexname = 'saju_chat_threads_guest_last_used_idx'
  )
  and (
    select indexdef ilike '%(last_used_at)'
      and indexdef not ilike '%desc%'
    from pg_indexes
    where schemaname = 'public'
      and indexname = 'saju_chat_threads_last_used_at_idx'
  )
  and (
    select indexdef ilike '%(thread_id, created_at)'
      and indexdef not ilike '%desc%'
    from pg_indexes
    where schemaname = 'public'
      and indexname = 'saju_chat_messages_thread_created_idx'
  )
  and (
    select indexdef ilike '%(user_id, created_at desc)%'
    from pg_indexes
    where schemaname = 'public'
      and indexname = 'saju_chat_passes_user_created_idx'
  ),
  '외래 키·인덱스'
);
select pg_temp.saju_chat_assert(
  (
    select count(*) = 3
    from pg_class
    where oid in (
      'public.saju_chat_threads'::regclass,
      'public.saju_chat_messages'::regclass,
      'public.saju_chat_passes'::regclass
    )
      and relrowsecurity
  )
  and (
    select count(*) = 2
    from pg_policy as policy
    join pg_class as relation
      on relation.oid = policy.polrelid
    where relation.relname in ('saju_chat_threads', 'saju_chat_passes')
      and policy.polname in (
        'saju_chat_threads_select_admin',
        'saju_chat_passes_select_admin'
      )
      and policy.polcmd = 'r'
      and policy.polroles = array[
        (select oid from pg_roles where rolname = 'authenticated')
      ]::oid[]
      and pg_get_expr(policy.polqual, policy.polrelid) ilike '%is_admin%'
      and pg_get_expr(policy.polqual, policy.polrelid) not ilike '%uid%'
  )
  and not exists (
    select 1
    from pg_policy as policy
    join pg_class as relation
      on relation.oid = policy.polrelid
    where relation.relname = 'saju_chat_messages'
  )
  and (
    select count(*) = 0
    from pg_policy as policy
    join pg_class as relation
      on relation.oid = policy.polrelid
    where relation.relname in (
      'saju_chat_threads',
      'saju_chat_messages',
      'saju_chat_passes'
    )
      and policy.polcmd <> 'r'
  ),
  'RLS·관리자 조회 정책'
);
select pg_temp.saju_chat_assert(
  has_table_privilege('anon', 'public.saju_chat_threads', 'SELECT') is not true
  and has_table_privilege('anon', 'public.saju_chat_threads', 'INSERT') is not true
  and has_table_privilege('anon', 'public.saju_chat_messages', 'SELECT') is not true
  and has_table_privilege('anon', 'public.saju_chat_passes', 'SELECT') is not true
  and has_table_privilege('authenticated', 'public.saju_chat_threads', 'SELECT')
  and has_table_privilege('authenticated', 'public.saju_chat_passes', 'SELECT')
  and has_table_privilege(
    'authenticated', 'public.saju_chat_threads', 'INSERT'
  ) is not true
  and has_table_privilege(
    'authenticated', 'public.saju_chat_threads', 'UPDATE'
  ) is not true
  and has_table_privilege(
    'authenticated', 'public.saju_chat_threads', 'DELETE'
  ) is not true
  and has_table_privilege(
    'authenticated', 'public.saju_chat_passes', 'INSERT'
  ) is not true
  and has_table_privilege(
    'authenticated', 'public.saju_chat_passes', 'UPDATE'
  ) is not true
  and has_table_privilege(
    'authenticated', 'public.saju_chat_passes', 'DELETE'
  ) is not true
  and has_table_privilege(
    'authenticated', 'public.saju_chat_messages', 'SELECT'
  ) is not true
  and has_table_privilege(
    'authenticated', 'public.saju_chat_messages', 'INSERT'
  ) is not true
  and has_table_privilege('service_role', 'public.saju_chat_threads', 'SELECT')
  and has_table_privilege('service_role', 'public.saju_chat_threads', 'INSERT')
  and has_table_privilege('service_role', 'public.saju_chat_threads', 'UPDATE')
  and has_table_privilege('service_role', 'public.saju_chat_threads', 'DELETE')
  and has_table_privilege('service_role', 'public.saju_chat_messages', 'SELECT')
  and has_table_privilege('service_role', 'public.saju_chat_messages', 'INSERT')
  and has_table_privilege('service_role', 'public.saju_chat_messages', 'UPDATE')
  and has_table_privilege('service_role', 'public.saju_chat_messages', 'DELETE')
  and has_table_privilege('service_role', 'public.saju_chat_passes', 'SELECT')
  and has_table_privilege('service_role', 'public.saju_chat_passes', 'INSERT')
  and has_table_privilege('service_role', 'public.saju_chat_passes', 'UPDATE')
  and has_table_privilege('service_role', 'public.saju_chat_passes', 'DELETE')
  and has_function_privilege(
    'anon', 'public.purge_saju_chat_retention(timestamptz)', 'EXECUTE'
  ) is not true
  and has_function_privilege(
    'authenticated', 'public.purge_saju_chat_retention(timestamptz)', 'EXECUTE'
  ) is not true
  and has_function_privilege(
    'service_role', 'public.purge_saju_chat_retention(timestamptz)', 'EXECUTE'
  )
  and has_function_privilege(
    'anon', 'public.consume_saju_chat_pass(uuid, timestamptz)', 'EXECUTE'
  ) is not true
  and has_function_privilege(
    'authenticated',
    'public.consume_saju_chat_pass(uuid, timestamptz)',
    'EXECUTE'
  ) is not true
  and has_function_privilege(
    'service_role',
    'public.consume_saju_chat_pass(uuid, timestamptz)',
    'EXECUTE'
  )
  and has_function_privilege(
    'anon', 'public.release_saju_chat_pass(uuid)', 'EXECUTE'
  ) is not true
  and has_function_privilege(
    'authenticated', 'public.release_saju_chat_pass(uuid)', 'EXECUTE'
  ) is not true
  and has_function_privilege(
    'service_role', 'public.release_saju_chat_pass(uuid)', 'EXECUTE'
  )
  and (
    select prosecdef
      and proconfig::text ilike '%search_path=%'
      and pg_get_function_result(oid) = 'jsonb'
      and pg_get_function_arguments(oid) ilike '%DEFAULT now()%'
      and prosrc ilike '%interval ''1 year''%'
      and prosrc ilike '%interval ''30 days''%'
      and prosrc ilike '%interval ''5 years''%'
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
select pg_temp.saju_chat_assert(
  (
    select prosecdef
      and proconfig::text ilike '%search_path=%'
      and pg_get_function_result(oid)
        ilike 'table(pass_id uuid, remaining integer)'
      and pg_get_function_arguments(oid) ilike '%p_user_id uuid%'
      and pg_get_function_arguments(oid) ilike '%p_now timestamp with time zone%'
      and pg_get_function_arguments(oid) ilike '%DEFAULT now()%'
      and prosrc ilike '%for update skip locked%'
      and prosrc ilike '%payment_status = ''paid''%'
      and prosrc ilike '%expires_at > p_now%'
      and prosrc ilike '%questions_used < candidate.questions_total%'
      and prosrc ilike '%order by candidate.expires_at asc%'
    from pg_proc
    where oid = 'public.consume_saju_chat_pass(uuid, timestamptz)'::regprocedure
  )
  and (
    select prosecdef
      and proconfig::text ilike '%search_path=%'
      and pg_get_function_result(oid) = 'integer'
      and pg_get_function_arguments(oid) = 'p_pass_id uuid'
      and prosrc ilike '%questions_used > 0%'
    from pg_proc
    where oid = 'public.release_saju_chat_pass(uuid)'::regprocedure
  ),
  '차감·되돌리기 함수'
);

create temporary table saju_chat_clock (
  at timestamptz not null
);
insert into saju_chat_clock (at)
values (timestamptz '2026-12-04 12:00:00+09');

create temporary table saju_chat_result (
  pass integer primary key,
  body jsonb not null
);

create temporary table saju_chat_guest (
  key_hash text not null
);
insert into saju_chat_guest (key_hash)
values (rpad('[테스트]', 64, 'a'));

create temporary table saju_chat_ids (
  kind text primary key,
  id uuid not null
);
insert into saju_chat_ids (kind, id)
values
  ('member', 'c4100000-0000-4000-8000-0000000000a1'),
  ('admin', 'c4100000-0000-4000-8000-0000000000a2'),
  ('thread_old', 'c4100000-0000-4000-8000-0000000000b1'),
  ('thread_keep', 'c4100000-0000-4000-8000-0000000000b2'),
  ('thread_drop', 'c4100000-0000-4000-8000-0000000000b3'),
  ('message_old', 'c4100000-0000-4000-8000-0000000000c1'),
  ('message_keep', 'c4100000-0000-4000-8000-0000000000c2'),
  ('message_drop', 'c4100000-0000-4000-8000-0000000000c3'),
  ('pass_pending_31', 'c4100000-0000-4000-8000-0000000000d1'),
  ('pass_pending_29', 'c4100000-0000-4000-8000-0000000000d2'),
  ('pass_paid_5y', 'c4100000-0000-4000-8000-0000000000d3'),
  ('pass_paid_new', 'c4100000-0000-4000-8000-0000000000d4'),
  ('pass_cancelled_31', 'c4100000-0000-4000-8000-0000000000d5'),
  ('pass_null_user', 'c4100000-0000-4000-8000-0000000000d6'),
  ('pass_full', 'c4100000-0000-4000-8000-0000000000d7'),
  ('pass_expired', 'c4100000-0000-4000-8000-0000000000d8'),
  ('pass_unpaid', 'c4100000-0000-4000-8000-0000000000d9'),
  ('pass_other', 'c4100000-0000-4000-8000-0000000000da'),
  ('pass_soon', 'c4100000-0000-4000-8000-0000000000db'),
  ('pass_later', 'c4100000-0000-4000-8000-0000000000dc'),
  ('pass_refunded', 'c4100000-0000-4000-8000-0000000000dd'),
  ('withdraw_member', 'c4100000-0000-4000-8000-0000000000a3'),
  ('pass_withdraw', 'c4100000-0000-4000-8000-0000000000de');

grant select on saju_chat_clock, saju_chat_guest, saju_chat_ids
to anon, authenticated, service_role;
grant select, insert on saju_chat_result to service_role;

select pg_temp.saju_chat_assert(
  (select char_length(key_hash) = 64 and left(key_hash, 5) = '[테스트]'
    from saju_chat_guest),
  '테스트 해시 길이 64'
);

insert into auth.users (id, email, raw_user_meta_data)
values
  (
    'c4100000-0000-4000-8000-0000000000a1',
    'saju-chat-preflight-member@example.invalid',
    '{"name":"[테스트]회원"}'::jsonb
  ),
  (
    'c4100000-0000-4000-8000-0000000000a2',
    'saju-chat-preflight-admin@example.invalid',
    '{"name":"[테스트]관리자"}'::jsonb
  );

insert into public.profiles (id, role, name)
select actor.id, 'user', '[테스트]회원'
from saju_chat_ids as actor
where actor.kind in ('member', 'admin')
  and not exists (
    select 1
    from public.profiles as profile
    where profile.id = actor.id
  );

update public.profiles
set role = 'admin', name = '[테스트]관리자'
where id = 'c4100000-0000-4000-8000-0000000000a2'::uuid;

update public.profiles
set name = '[테스트]회원'
where id = 'c4100000-0000-4000-8000-0000000000a1'::uuid;

do $temp_profiles$
begin
  if (
    select role
    from public.profiles
    where id = 'c4100000-0000-4000-8000-0000000000a1'::uuid
  ) is distinct from 'user'
  or (
    select name
    from public.profiles
    where id = 'c4100000-0000-4000-8000-0000000000a1'::uuid
  ) is distinct from '[테스트]회원'
  or (
    select role
    from public.profiles
    where id = 'c4100000-0000-4000-8000-0000000000a2'::uuid
  ) is distinct from 'admin'
  or (
    select name
    from public.profiles
    where id = 'c4100000-0000-4000-8000-0000000000a2'::uuid
  ) is distinct from '[테스트]관리자'
  then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_CHAT_PREFLIGHT_PREREQUISITE_FAILED: 임시 profile 역할 불일치';
  end if;
end;
$temp_profiles$;

set local role service_role;
select pg_temp.saju_chat_expected_check(
  $cmd$
    insert into public.saju_chat_threads (
      character_key,
      gender,
      birth_input,
      chart,
      chart_version
    ) values (
      'mago',
      'female',
      '{"calendar":"solar"}'::jsonb,
      '{"pillar":"[테스트]"}'::jsonb,
      'chart-v1'
    )
  $cmd$,
  'saju_chat_threads_owner_check',
  'user_id와 guest_key_hash가 둘 다 null'
);
select pg_temp.saju_chat_expected_check(
  $cmd$
    insert into public.saju_chat_threads (
      guest_key_hash,
      character_key,
      gender,
      birth_input,
      chart,
      chart_version
    ) values (
      (select key_hash from saju_chat_guest),
      'wizard',
      'female',
      '{"calendar":"solar"}'::jsonb,
      '{"pillar":"[테스트]"}'::jsonb,
      'chart-v1'
    )
  $cmd$,
  'saju_chat_threads_character_key_check',
  '잘못된 character_key'
);
select pg_temp.saju_chat_expected_check(
  $cmd$
    insert into public.saju_chat_threads (
      guest_key_hash,
      character_key,
      gender,
      birth_input,
      chart,
      chart_version
    ) values (
      repeat('a', 63),
      'mago',
      'female',
      '{"calendar":"solar"}'::jsonb,
      '{"pillar":"[테스트]"}'::jsonb,
      'chart-v1'
    )
  $cmd$,
  'saju_chat_threads_guest_key_hash_check',
  'guest_key_hash 길이 63'
);
select pg_temp.saju_chat_expected_check(
  $cmd$
    insert into public.saju_chat_passes (
      user_id,
      amount,
      questions_total,
      questions_used
    ) values (
      (select id from saju_chat_ids where kind = 'member'),
      9900,
      10,
      11
    )
  $cmd$,
  'saju_chat_passes_questions_used_check',
  'questions_used가 questions_total보다 큼'
);
select pg_temp.saju_chat_expected_check(
  $cmd$
    insert into public.saju_chat_passes (
      user_id,
      amount,
      payment_status,
      paid_at,
      expires_at
    ) values (
      (select id from saju_chat_ids where kind = 'member'),
      9900,
      'paid',
      null,
      null
    )
  $cmd$,
  'saju_chat_passes_paid_check',
  'paid인데 paid_at이 null'
);
select pg_temp.saju_chat_expected_check(
  $cmd$
    insert into public.saju_chat_passes (
      user_id,
      amount,
      payment_status,
      paid_at
    ) values (
      (select id from saju_chat_ids where kind = 'member'),
      9900,
      'refunded',
      null
    )
  $cmd$,
  'saju_chat_passes_settled_paid_at_check',
  'refunded인데 paid_at이 null'
);

insert into public.saju_chat_threads (
  id,
  user_id,
  guest_key_hash,
  character_key,
  gender,
  birth_input,
  chart,
  chart_version,
  created_at,
  last_used_at
) values (
  (select id from saju_chat_ids where kind = 'thread_old'),
  null,
  (select key_hash from saju_chat_guest),
  'mago',
  'female',
  '{"calendar":"solar","label":"[테스트]"}'::jsonb,
  '{"pillar":"[테스트]"}'::jsonb,
  'chart-v1',
  (select at from saju_chat_clock) - interval '400 days',
  (select at from saju_chat_clock) - interval '1 year' - interval '1 day'
);
insert into public.saju_chat_threads (
  id,
  user_id,
  character_key,
  gender,
  birth_input,
  chart,
  chart_version,
  created_at,
  last_used_at
) values (
  (select id from saju_chat_ids where kind = 'thread_keep'),
  (select id from saju_chat_ids where kind = 'member'),
  'seonnyeo',
  'male',
  '{"calendar":"solar","label":"[테스트]"}'::jsonb,
  '{"pillar":"[테스트]"}'::jsonb,
  'chart-v1',
  (select at from saju_chat_clock) - interval '364 days',
  (select at from saju_chat_clock) - interval '364 days'
);
insert into public.saju_chat_threads (
  id,
  user_id,
  character_key,
  gender,
  birth_input,
  chart,
  chart_version,
  created_at,
  last_used_at
) values (
  (select id from saju_chat_ids where kind = 'thread_drop'),
  (select id from saju_chat_ids where kind = 'member'),
  'todak',
  'female',
  '{"calendar":"solar","label":"[테스트]"}'::jsonb,
  '{"pillar":"[테스트]"}'::jsonb,
  'chart-v1',
  (select at from saju_chat_clock),
  (select at from saju_chat_clock)
);
insert into public.saju_chat_passes (
  id,
  user_id,
  amount,
  payment_status,
  payment_id,
  created_at
) values
  (
    (select id from saju_chat_ids where kind = 'pass_pending_31'),
    (select id from saju_chat_ids where kind = 'member'),
    9900,
    'pending',
    '[테스트]pending-31',
    (select at from saju_chat_clock) - interval '31 days'
  ),
  (
    (select id from saju_chat_ids where kind = 'pass_pending_29'),
    (select id from saju_chat_ids where kind = 'member'),
    9900,
    'pending',
    '[테스트]pending-29',
    (select at from saju_chat_clock) - interval '29 days'
  ),
  (
    (select id from saju_chat_ids where kind = 'pass_cancelled_31'),
    (select id from saju_chat_ids where kind = 'member'),
    9900,
    'cancelled',
    '[테스트]cancelled-31',
    (select at from saju_chat_clock) - interval '31 days'
  );
insert into public.saju_chat_passes (
  id,
  user_id,
  amount,
  questions_total,
  questions_used,
  payment_status,
  payment_id,
  paid_at,
  expires_at,
  created_at
) values (
  (select id from saju_chat_ids where kind = 'pass_paid_5y'),
  (select id from saju_chat_ids where kind = 'member'),
  9900,
  10,
  10,
  'paid',
  '[테스트]paid-5y',
  (select at from saju_chat_clock) - interval '5 years' - interval '1 day',
  (select at from saju_chat_clock) - interval '5 years' - interval '1 day'
    + interval '7 days',
  (select at from saju_chat_clock) - interval '5 years' - interval '1 day'
);
insert into public.saju_chat_passes (
  id,
  user_id,
  amount,
  questions_used,
  payment_status,
  payment_id,
  paid_at,
  expires_at,
  created_at
) values (
  (select id from saju_chat_ids where kind = 'pass_paid_new'),
  (select id from saju_chat_ids where kind = 'member'),
  9900,
  1,
  'paid',
  '[테스트]paid-new',
  (select at from saju_chat_clock) - interval '1 day',
  (select at from saju_chat_clock) + interval '6 days',
  (select at from saju_chat_clock) - interval '1 day'
);
insert into public.saju_chat_messages (
  id,
  thread_id,
  role,
  content,
  created_at
) values (
  (select id from saju_chat_ids where kind = 'message_old'),
  (select id from saju_chat_ids where kind = 'thread_old'),
  'user',
  '{"text":"[테스트]질문"}'::jsonb,
  (select at from saju_chat_clock) - interval '1 year' - interval '1 day'
);
insert into public.saju_chat_messages (
  id,
  thread_id,
  role,
  content,
  locked,
  pass_id,
  prompt_version,
  created_at
) values (
  (select id from saju_chat_ids where kind = 'message_keep'),
  (select id from saju_chat_ids where kind = 'thread_keep'),
  'assistant',
  '{"conclusion":"[테스트]결론","reason":"[테스트]이유","timing":"[테스트]시기","advice":"[테스트]조언","suggested_questions":["[테스트]다음"]}'::jsonb,
  true,
  (select id from saju_chat_ids where kind = 'pass_paid_5y'),
  'chat-v1',
  (select at from saju_chat_clock) - interval '364 days'
);
insert into public.saju_chat_messages (
  id,
  thread_id,
  role,
  content,
  created_at
) values (
  (select id from saju_chat_ids where kind = 'message_drop'),
  (select id from saju_chat_ids where kind = 'thread_drop'),
  'user',
  '{"text":"[테스트]삭제"}'::jsonb,
  (select at from saju_chat_clock)
);
select pg_temp.saju_chat_assert(
  (
    select count(*) = 3
    from public.saju_chat_threads
    where birth_input ->> 'label' = '[테스트]'
  )
  and (
    select not free_question_used
    from public.saju_chat_threads
    where id = (select id from saju_chat_ids where kind = 'thread_keep')
  )
  and (
    select count(*) = 5
    from public.saju_chat_passes
    where payment_id like '[테스트]%'
      and amount = 9900
  )
  and (
    select questions_total = 10
      and questions_used = 0
      and payment_status = 'pending'
    from public.saju_chat_passes
    where id = (select id from saju_chat_ids where kind = 'pass_pending_29')
  )
  and (
    select count(*) = 3
    from public.saju_chat_messages
    where content::text like '%[테스트]%'
  ),
  'service_role 읽기·쓰기'
);
reset role;

set local role anon;
select pg_temp.saju_chat_expected_error(
  $cmd$select id from public.saju_chat_threads$cmd$,
  '42501',
  'anon 대화방 select'
);
select pg_temp.saju_chat_expected_error(
  $cmd$select id from public.saju_chat_messages$cmd$,
  '42501',
  'anon 메시지 select'
);
select pg_temp.saju_chat_expected_error(
  $cmd$select id from public.saju_chat_passes$cmd$,
  '42501',
  'anon 상담권 select'
);
select pg_temp.saju_chat_expected_error(
  $cmd$select public.purge_saju_chat_retention(timestamptz '2026-12-04 12:00:00+09')$cmd$,
  '42501',
  'anon 함수 실행'
);
select pg_temp.saju_chat_expected_error(
  $cmd$
    select * from public.consume_saju_chat_pass(
      'c4100000-0000-4000-8000-0000000000a1'::uuid,
      timestamptz '2026-12-04 12:00:00+09'
    )
  $cmd$,
  '42501',
  'anon 상담권 차감'
);
select pg_temp.saju_chat_expected_error(
  $cmd$
    select public.release_saju_chat_pass(
      'c4100000-0000-4000-8000-0000000000d4'::uuid
    )
  $cmd$,
  '42501',
  'anon 상담권 되돌리기'
);
reset role;

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  (select id::text from saju_chat_ids where kind = 'member'),
  true
);
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', (select id::text from saju_chat_ids where kind = 'member'),
    'role', 'authenticated'
  )::text,
  true
);
select pg_temp.saju_chat_assert(
  (select count(*) = 0 from public.saju_chat_threads)
  and (select count(*) = 0 from public.saju_chat_passes),
  '비관리자는 대화방·상담권을 보지 못한다'
);
select pg_temp.saju_chat_expected_error(
  $cmd$select id from public.saju_chat_messages$cmd$,
  '42501',
  'authenticated 메시지 select'
);
select pg_temp.saju_chat_expected_error(
  $cmd$
    insert into public.saju_chat_threads (
      user_id,
      character_key,
      gender,
      birth_input,
      chart,
      chart_version
    ) values (
      (select id from saju_chat_ids where kind = 'member'),
      'mago',
      'female',
      '{"calendar":"solar"}'::jsonb,
      '{"pillar":"[테스트]"}'::jsonb,
      'chart-v1'
    )
  $cmd$,
  '42501',
  'authenticated 대화방 insert'
);
select pg_temp.saju_chat_expected_error(
  $cmd$select public.purge_saju_chat_retention(timestamptz '2026-12-04 12:00:00+09')$cmd$,
  '42501',
  'authenticated 함수 실행'
);
select pg_temp.saju_chat_expected_error(
  $cmd$
    select * from public.consume_saju_chat_pass(
      'c4100000-0000-4000-8000-0000000000a1'::uuid,
      timestamptz '2026-12-04 12:00:00+09'
    )
  $cmd$,
  '42501',
  'authenticated 상담권 차감'
);
select pg_temp.saju_chat_expected_error(
  $cmd$
    select public.release_saju_chat_pass(
      'c4100000-0000-4000-8000-0000000000d4'::uuid
    )
  $cmd$,
  '42501',
  'authenticated 상담권 되돌리기'
);
reset role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  (select id::text from saju_chat_ids where kind = 'admin'),
  true
);
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', (select id::text from saju_chat_ids where kind = 'admin'),
    'role', 'authenticated'
  )::text,
  true
);
select pg_temp.saju_chat_assert(
  (
    select count(*) = 3
    from public.saju_chat_threads
    where birth_input ->> 'label' = '[테스트]'
  )
  and (
    select count(*) = 5
    from public.saju_chat_passes
    where payment_id like '[테스트]%'
  ),
  '관리자는 대화방과 상담권을 본다'
);
select pg_temp.saju_chat_expected_error(
  $cmd$select id from public.saju_chat_messages$cmd$,
  '42501',
  '관리자 메시지 select'
);
select pg_temp.saju_chat_expected_error(
  $cmd$
    update public.saju_chat_threads
    set free_question_used = true
  $cmd$,
  '42501',
  '관리자 대화방 update'
);
select pg_temp.saju_chat_expected_error(
  $cmd$delete from public.saju_chat_passes$cmd$,
  '42501',
  '관리자 상담권 delete'
);
select pg_temp.saju_chat_expected_error(
  $cmd$select public.purge_saju_chat_retention(timestamptz '2026-12-04 12:00:00+09')$cmd$,
  '42501',
  '관리자 함수 실행'
);
select pg_temp.saju_chat_expected_error(
  $cmd$
    select * from public.consume_saju_chat_pass(
      'c4100000-0000-4000-8000-0000000000a1'::uuid,
      timestamptz '2026-12-04 12:00:00+09'
    )
  $cmd$,
  '42501',
  '관리자 상담권 차감'
);
select pg_temp.saju_chat_expected_error(
  $cmd$
    select public.release_saju_chat_pass(
      'c4100000-0000-4000-8000-0000000000d4'::uuid
    )
  $cmd$,
  '42501',
  '관리자 상담권 되돌리기'
);
reset role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);

set local role service_role;
select pg_temp.saju_chat_assert(
  (select count(*) = 3 from public.saju_chat_threads)
  and (select count(*) = 5 from public.saju_chat_passes)
  and (select count(*) = 3 from public.saju_chat_messages),
  '실행 거부 뒤 테스트 행 유지'
);
delete from public.saju_chat_threads
where id = (select id from saju_chat_ids where kind = 'thread_drop');
select pg_temp.saju_chat_assert(
  (
    select count(*) = 0
    from public.saju_chat_threads
    where id = (select id from saju_chat_ids where kind = 'thread_drop')
  )
  and (
    select count(*) = 0
    from public.saju_chat_messages
    where id = (select id from saju_chat_ids where kind = 'message_drop')
  )
  and (
    select count(*) = 1
    from public.saju_chat_messages
    where id = (select id from saju_chat_ids where kind = 'message_old')
  )
  and (
    select pass_id = (select id from saju_chat_ids where kind = 'pass_paid_5y')
      and content ->> 'conclusion' = '[테스트]결론'
    from public.saju_chat_messages
    where id = (select id from saju_chat_ids where kind = 'message_keep')
  )
  and (select count(*) = 5 from public.saju_chat_passes),
  '대화방 삭제 시 메시지 cascade'
);
insert into saju_chat_result (pass, body)
select 1, public.purge_saju_chat_retention((select at from saju_chat_clock));
select pg_temp.saju_chat_assert(
  (
    select body = pg_catalog.jsonb_build_object(
      'chat_threads_deleted', 1,
      'unpaid_passes_deleted', 2,
      'old_passes_deleted', 1
    )
    from saju_chat_result
    where pass = 1
  ),
  '첫 호출 건수'
);
select pg_temp.saju_chat_assert(
  (
    select count(*) = 0
    from public.saju_chat_threads
    where id = (select id from saju_chat_ids where kind = 'thread_old')
  )
  and (
    select count(*) = 0
    from public.saju_chat_messages
    where id = (select id from saju_chat_ids where kind = 'message_old')
  )
  and (
    select character_key = 'seonnyeo'
      and gender = 'male'
      and user_id = (select id from saju_chat_ids where kind = 'member')
      and guest_key_hash is null
      and not free_question_used
      and birth_input ->> 'label' = '[테스트]'
      and chart ->> 'pillar' = '[테스트]'
      and chart_version = 'chart-v1'
      and last_used_at = (select at from saju_chat_clock) - interval '364 days'
    from public.saju_chat_threads
    where id = (select id from saju_chat_ids where kind = 'thread_keep')
  ),
  '1년 지난 방 삭제, 안 지난 방 유지'
);
select pg_temp.saju_chat_assert(
  (
    select count(*) = 0
    from public.saju_chat_passes
    where id in (
      (select id from saju_chat_ids where kind = 'pass_pending_31'),
      (select id from saju_chat_ids where kind = 'pass_cancelled_31'),
      (select id from saju_chat_ids where kind = 'pass_paid_5y')
    )
  )
  and (
    select payment_status = 'pending'
      and paid_at is null
      and amount = 9900
      and payment_id = '[테스트]pending-29'
      and created_at = (select at from saju_chat_clock) - interval '29 days'
    from public.saju_chat_passes
    where id = (select id from saju_chat_ids where kind = 'pass_pending_29')
  )
  and (
    select payment_status = 'paid'
      and amount = 9900
      and questions_used = 1
      and payment_id = '[테스트]paid-new'
      and paid_at = (select at from saju_chat_clock) - interval '1 day'
      and expires_at = (select at from saju_chat_clock) + interval '6 days'
    from public.saju_chat_passes
    where id = (select id from saju_chat_ids where kind = 'pass_paid_new')
  ),
  '30일 지난 미결제 상담권 삭제, 5년 지난 상담권 삭제'
);
select pg_temp.saju_chat_assert(
  (
    select pass_id is null
      and locked
      and prompt_version = 'chat-v1'
      and content ->> 'conclusion' = '[테스트]결론'
      and content ->> 'reason' = '[테스트]이유'
    from public.saju_chat_messages
    where id = (select id from saju_chat_ids where kind = 'message_keep')
  ),
  '상담권 삭제 시 메시지 pass_id는 비운다'
);
insert into saju_chat_result (pass, body)
select 2, public.purge_saju_chat_retention((select at from saju_chat_clock));
select pg_temp.saju_chat_assert(
  (
    select body = pg_catalog.jsonb_build_object(
      'chat_threads_deleted', 0,
      'unpaid_passes_deleted', 0,
      'old_passes_deleted', 0
    )
    from saju_chat_result
    where pass = 2
  )
  and (
    select count(*) = 1
    from public.saju_chat_threads
    where id = (select id from saju_chat_ids where kind = 'thread_keep')
  )
  and (
    select count(*) = 1
    from public.saju_chat_passes
    where id = (select id from saju_chat_ids where kind = 'pass_pending_29')
  ),
  '두 번째 호출 0'
);

insert into public.saju_chat_passes (
  id,
  user_id,
  amount,
  questions_total,
  questions_used,
  payment_status,
  payment_id,
  paid_at,
  expires_at
) values
  (
    (select id from saju_chat_ids where kind = 'pass_null_user'),
    null,
    9900,
    10,
    0,
    'paid',
    '[테스트]null-user',
    (select at from saju_chat_clock),
    (select at from saju_chat_clock) + interval '1 hour'
  ),
  (
    (select id from saju_chat_ids where kind = 'pass_full'),
    (select id from saju_chat_ids where kind = 'member'),
    9900,
    10,
    10,
    'paid',
    '[테스트]full',
    (select at from saju_chat_clock),
    (select at from saju_chat_clock) + interval '1 hour'
  ),
  (
    (select id from saju_chat_ids where kind = 'pass_expired'),
    (select id from saju_chat_ids where kind = 'member'),
    9900,
    10,
    0,
    'paid',
    '[테스트]expired',
    (select at from saju_chat_clock) - interval '7 days',
    (select at from saju_chat_clock)
  ),
  (
    (select id from saju_chat_ids where kind = 'pass_unpaid'),
    (select id from saju_chat_ids where kind = 'member'),
    9900,
    10,
    0,
    'pending',
    '[테스트]unpaid-future',
    null,
    (select at from saju_chat_clock) + interval '1 hour'
  ),
  (
    (select id from saju_chat_ids where kind = 'pass_other'),
    (select id from saju_chat_ids where kind = 'admin'),
    9900,
    10,
    0,
    'paid',
    '[테스트]other',
    (select at from saju_chat_clock),
    (select at from saju_chat_clock) + interval '1 hour'
  ),
  (
    (select id from saju_chat_ids where kind = 'pass_soon'),
    (select id from saju_chat_ids where kind = 'member'),
    9900,
    10,
    0,
    'paid',
    '[테스트]soon',
    (select at from saju_chat_clock),
    (select at from saju_chat_clock) + interval '1 day'
  ),
  (
    (select id from saju_chat_ids where kind = 'pass_later'),
    (select id from saju_chat_ids where kind = 'member'),
    9900,
    10,
    0,
    'paid',
    '[테스트]later',
    (select at from saju_chat_clock),
    (select at from saju_chat_clock) + interval '10 days'
  ),
  (
    (select id from saju_chat_ids where kind = 'pass_refunded'),
    (select id from saju_chat_ids where kind = 'member'),
    9900,
    10,
    0,
    'refunded',
    '[테스트]refunded-live',
    (select at from saju_chat_clock),
    (select at from saju_chat_clock) + interval '1 hour'
  );
select pg_temp.saju_chat_assert(
  (
    select user_id is null
      and payment_status = 'paid'
      and paid_at is not null
    from public.saju_chat_passes
    where id = (select id from saju_chat_ids where kind = 'pass_null_user')
  ),
  '상담권 user_id null 허용'
);
select pg_temp.saju_chat_assert(
  (
    select count(*) = 0
    from public.consume_saju_chat_pass(
      'c4100000-0000-4000-8000-0000000000ee'::uuid,
      (select at from saju_chat_clock)
    )
  ),
  '상담권이 없으면 0행'
);
select pg_temp.saju_chat_assert(
  (
    select picked.pass_id = (select id from saju_chat_ids where kind = 'pass_soon')
      and picked.remaining = 9
    from public.consume_saju_chat_pass(
      (select id from saju_chat_ids where kind = 'member'),
      (select at from saju_chat_clock)
    ) as picked
  ),
  '만료가 빠른 상담권의 남은 질문을 1 줄인다'
);
select pg_temp.saju_chat_assert(
  (
    select questions_used = 1
    from public.saju_chat_passes
    where id = (select id from saju_chat_ids where kind = 'pass_soon')
  )
  and (
    select questions_used = 0
    from public.saju_chat_passes
    where id = (select id from saju_chat_ids where kind = 'pass_later')
  )
  and (
    select questions_used = 1
    from public.saju_chat_passes
    where id = (select id from saju_chat_ids where kind = 'pass_paid_new')
  )
  and (
    select questions_used = 10
    from public.saju_chat_passes
    where id = (select id from saju_chat_ids where kind = 'pass_full')
  )
  and (
    select questions_used = 0
    from public.saju_chat_passes
    where id = (select id from saju_chat_ids where kind = 'pass_expired')
  )
  and (
    select questions_used = 0
      and payment_status = 'pending'
    from public.saju_chat_passes
    where id = (select id from saju_chat_ids where kind = 'pass_unpaid')
  )
  and (
    select questions_used = 0
    from public.saju_chat_passes
    where id = (select id from saju_chat_ids where kind = 'pass_other')
  )
  and (
    select questions_used = 0
    from public.saju_chat_passes
    where id = (select id from saju_chat_ids where kind = 'pass_refunded')
  )
  and (
    select questions_used = 0
      and user_id is null
    from public.saju_chat_passes
    where id = (select id from saju_chat_ids where kind = 'pass_null_user')
  ),
  '만료·미결제·다른 회원·환불 상담권은 고르지 않는다'
);
select pg_temp.saju_chat_assert(
  public.release_saju_chat_pass(
    (select id from saju_chat_ids where kind = 'pass_soon')
  ) = 10,
  '차감을 되돌리면 남은 수가 돌아온다'
);
select pg_temp.saju_chat_assert(
  (
    select questions_used = 0
    from public.saju_chat_passes
    where id = (select id from saju_chat_ids where kind = 'pass_soon')
  ),
  '되돌린 뒤 사용 수는 0'
);
select pg_temp.saju_chat_assert(
  public.release_saju_chat_pass(
    (select id from saju_chat_ids where kind = 'pass_soon')
  ) is null,
  '사용 수가 0이면 null'
);
select pg_temp.saju_chat_assert(
  (
    select questions_used = 0
    from public.saju_chat_passes
    where id = (select id from saju_chat_ids where kind = 'pass_soon')
  ),
  '0이면 더 내리지 않는다'
);
select pg_temp.saju_chat_assert(
  public.release_saju_chat_pass(
    'c4100000-0000-4000-8000-0000000000ee'::uuid
  ) is null,
  '없는 상담권은 null'
);
update public.saju_chat_passes
set questions_used = questions_total
where id = (select id from saju_chat_ids where kind = 'pass_soon');
select pg_temp.saju_chat_assert(
  (
    select picked.pass_id = (
      select id from saju_chat_ids where kind = 'pass_paid_new'
    )
      and picked.remaining = 8
    from public.consume_saju_chat_pass(
      (select id from saju_chat_ids where kind = 'member'),
      (select at from saju_chat_clock)
    ) as picked
  ),
  '남은 질문이 없으면 그다음으로 만료가 빠른 상담권을 고른다'
);
select pg_temp.saju_chat_assert(
  (
    select questions_used = 10
    from public.saju_chat_passes
    where id = (select id from saju_chat_ids where kind = 'pass_soon')
  )
  and (
    select questions_used = 2
    from public.saju_chat_passes
    where id = (select id from saju_chat_ids where kind = 'pass_paid_new')
  )
  and (
    select questions_used = 0
    from public.saju_chat_passes
    where id = (select id from saju_chat_ids where kind = 'pass_later')
  ),
  '두 번째 차감 뒤 사용 수'
);
reset role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);

insert into auth.users (id, email, raw_user_meta_data)
values (
  (select id from saju_chat_ids where kind = 'withdraw_member'),
  'saju-chat-preflight-withdraw@example.invalid',
  '{"name":"[테스트]탈퇴"}'::jsonb
);
insert into public.saju_chat_passes (
  id,
  user_id,
  amount,
  payment_status,
  payment_id,
  paid_at,
  expires_at
) values (
  (select id from saju_chat_ids where kind = 'pass_withdraw'),
  (select id from saju_chat_ids where kind = 'withdraw_member'),
  9900,
  'paid',
  '[테스트]withdraw',
  (select at from saju_chat_clock),
  (select at from saju_chat_clock) + interval '7 days'
);
delete from auth.users
where id = (select id from saju_chat_ids where kind = 'withdraw_member');
select pg_temp.saju_chat_assert(
  (
    select count(*) = 0
    from auth.users
    where id = (select id from saju_chat_ids where kind = 'withdraw_member')
  )
  and (
    select count(*) = 1
      and bool_and(user_id is null)
      and bool_and(payment_status = 'paid')
      and bool_and(payment_id = '[테스트]withdraw')
      and bool_and(amount = 9900)
    from public.saju_chat_passes
    where id = (select id from saju_chat_ids where kind = 'pass_withdraw')
  ),
  '회원 삭제 시 상담권 행은 남고 user_id만 null'
);

do $preflight_ok$
begin
  raise exception using
    errcode = 'P0001',
    message = 'SAJU_CHAT_PREFLIGHT_OK: 테이블·칸·check·인덱스, RLS, anon select 불가, 비관리자는 대화방·상담권 0행, 메시지 select 불가, 관리자는 대화방·상담권만 조회하고 쓰기는 불가, service_role 읽기·쓰기, 소유자 없음·잘못된 캐릭터·질문 수·paid_at 없음 거부, 대화방 삭제 시 메시지 cascade, 1년 지난 방 삭제·안 지난 방 유지, 30일 지난 미결제 상담권 삭제, 5년 지난 상담권 삭제, 두 번째 호출 0, anon·authenticated 파기 함수 실행 불가, 상담권 user_id null 허용, 회원 삭제 시 상담권 user_id는 null이고 행은 남음, refunded인데 paid_at null 거부, 차감은 남은 질문을 줄이고 없으면 0행이며 만료·미결제는 고르지 않고 만료가 빠른 것부터, 되돌리기는 1 내리고 0이거나 없으면 null, 차감·되돌리기 함수는 anon·authenticated 실행 불가. 테스트 행은 의도된 전체 롤백으로 제거됨. 실제 로그인·Auth 세션·Data API 검증이 아니다.';
end;
$preflight_ok$;
