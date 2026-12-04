-- SAJU_CHAT_FREE_LIMIT_PREFLIGHT_OK(P0001)를 확인한 경우에만 별도로 전체 실행한다.
-- 전제: 20261204150000의 대화 테이블과 purge_saju_chat_retention은 적용된 채 남아 있다.
-- 사전 검사 트랜잭션만 롤백되므로 무료 질문 기록 테이블과 테스트 행은 없어야 한다.
-- 파기 함수는 키 3개의 원래 본문이고, 본문에 saju_chat_free_attempts가 없다.
-- 첫 ROLLBACK은 사전 검사의 의도된 예외로 중단된 트랜잭션을 종료한다.
-- 이 파일은 COMMIT하지 않는다.
rollback;

do $rollback_check$
declare
  leftover text[] := '{}';
  body text;
  args text;
begin
  if to_regclass('public.saju_chat_threads') is null
    or to_regclass('public.saju_chat_passes') is null
    or to_regprocedure('public.purge_saju_chat_retention(timestamptz)') is null
    or to_regprocedure('private.is_admin()') is null
    or to_regprocedure('private.set_updated_at()') is null
    or to_regrole('anon') is null
    or to_regrole('authenticated') is null
    or to_regrole('service_role') is null
  then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_CHAT_FREE_LIMIT_ROLLBACK_FAILED: 기존 테이블, 함수 또는 역할이 없습니다.';
  end if;

  if to_regclass('public.saju_chat_free_attempts') is not null then
    leftover := array_append(leftover, 'public.saju_chat_free_attempts');
  end if;
  if to_regclass('public.saju_chat_free_attempts_pkey') is not null then
    leftover := array_append(leftover, 'public.saju_chat_free_attempts_pkey');
  end if;
  if to_regclass(
    'public.saju_chat_free_attempts_client_key_created_idx'
  ) is not null then
    leftover := array_append(
      leftover,
      'public.saju_chat_free_attempts_client_key_created_idx'
    );
  end if;
  if to_regclass('public.saju_chat_free_attempts_created_at_idx') is not null
  then
    leftover := array_append(
      leftover,
      'public.saju_chat_free_attempts_created_at_idx'
    );
  end if;

  if exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'saju_chat_free_attempts'
  ) then
    leftover := array_append(leftover, 'policy');
  end if;

  select proc.prosrc, pg_get_function_arguments(proc.oid)
  into body, args
  from pg_proc as proc
  where proc.oid = 'public.purge_saju_chat_retention(timestamptz)'::regprocedure;

  if body ilike '%saju_chat_free_attempts%'
    or body ilike '%free_attempts_deleted%'
    or body ilike '%24 hours%'
    or body not ilike '%interval ''1 year''%'
    or body not ilike '%interval ''30 days''%'
    or body not ilike '%interval ''5 years''%'
    or body not ilike '%chat_threads_deleted%'
    or body not ilike '%unpaid_passes_deleted%'
    or body not ilike '%old_passes_deleted%'
    or body not ilike '%payment_status in (''pending'', ''cancelled'')%'
    or body not ilike '%paid_at is null%'
    or args not ilike '%DEFAULT now()%'
    or exists (
      select 1
      from pg_proc as proc
      where proc.oid
        = 'public.purge_saju_chat_retention(timestamptz)'::regprocedure
        and (
          proc.prosecdef is not true
          or proc.proconfig::text not ilike '%search_path=%'
          or pg_get_function_result(proc.oid) <> 'jsonb'
        )
    )
  then
    leftover := array_append(leftover, 'purge_saju_chat_retention');
  end if;

  if exists (
    select 1
    from public.saju_chat_threads
    where birth_input::text like '%[테스트]%'
      or guest_key_hash in (repeat('e', 64), repeat('f', 64))
  ) then
    leftover := array_append(leftover, 'test_thread');
  end if;

  if exists (
    select 1
    from public.saju_chat_passes
    where payment_id like '[테스트]%'
  ) then
    leftover := array_append(leftover, 'test_pass');
  end if;

  if cardinality(leftover) > 0 then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_CHAT_FREE_LIMIT_ROLLBACK_FAILED: '
        || array_to_string(leftover, ', ');
  end if;

  raise notice
    'SAJU_CHAT_FREE_LIMIT_ROLLBACK_OK: 무료 질문 기록 테이블 없음, 파기 함수는 키 3개 원래 본문, 테스트 행 없음.';
end;
$rollback_check$;

select 'SAJU_CHAT_FREE_LIMIT_ROLLBACK_OK' as result;
