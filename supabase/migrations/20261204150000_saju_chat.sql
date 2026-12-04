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
