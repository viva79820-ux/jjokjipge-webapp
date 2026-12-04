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
