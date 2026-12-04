-- SAJU_CHAT_PREFLIGHT_OK(P0001)를 확인한 경우에만 별도로 전체 실행한다.
-- 전제: auth.users, public.profiles, private.is_admin(), private.set_updated_at()은 그대로다.
-- 사전 검사 트랜잭션만 롤백되므로 대화 테이블, 파기 함수, 테스트 회원은 없어야 한다.
-- 첫 ROLLBACK은 사전 검사의 의도된 예외로 중단된 트랜잭션을 종료한다.
-- 이 파일은 COMMIT하지 않는다.
rollback;

do $rollback_check$
declare
  name text;
  leftover text[] := '{}';
begin
  if to_regclass('auth.users') is null
    or to_regclass('public.profiles') is null
    or to_regprocedure('private.is_admin()') is null
    or to_regprocedure('private.set_updated_at()') is null
    or to_regrole('anon') is null
    or to_regrole('authenticated') is null
    or to_regrole('service_role') is null
  then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_CHAT_ROLLBACK_FAILED: 기존 테이블, 함수 또는 역할이 없습니다.';
  end if;

  foreach name in array array[
    'public.saju_chat_threads',
    'public.saju_chat_messages',
    'public.saju_chat_passes',
    'public.saju_chat_threads_pkey',
    'public.saju_chat_messages_pkey',
    'public.saju_chat_passes_pkey',
    'public.saju_chat_passes_payment_id_key',
    'public.saju_chat_threads_user_last_used_idx',
    'public.saju_chat_threads_guest_last_used_idx',
    'public.saju_chat_threads_last_used_at_idx',
    'public.saju_chat_messages_thread_created_idx',
    'public.saju_chat_passes_user_created_idx'
  ]
  loop
    if to_regclass(name) is not null then
      leftover := array_append(leftover, name);
    end if;
  end loop;

  if to_regprocedure('public.purge_saju_chat_retention(timestamptz)') is not null
  then
    leftover := array_append(leftover, 'public.purge_saju_chat_retention');
  end if;

  if to_regprocedure('public.consume_saju_chat_pass(uuid, timestamptz)') is not null
  then
    leftover := array_append(leftover, 'public.consume_saju_chat_pass');
  end if;

  if to_regprocedure('public.release_saju_chat_pass(uuid)') is not null
  then
    leftover := array_append(leftover, 'public.release_saju_chat_pass');
  end if;

  if exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename in (
        'saju_chat_threads',
        'saju_chat_messages',
        'saju_chat_passes'
      )
  ) then
    leftover := array_append(leftover, 'policy');
  end if;

  if exists (
    select 1
    from pg_trigger
    where tgname = 'saju_chat_passes_set_updated_at'
      and not tgisinternal
  ) then
    leftover := array_append(leftover, 'saju_chat_passes_set_updated_at');
  end if;

  if exists (
    select 1
    from auth.users
    where id in (
      'c4100000-0000-4000-8000-0000000000a1'::uuid,
      'c4100000-0000-4000-8000-0000000000a2'::uuid,
      'c4100000-0000-4000-8000-0000000000a3'::uuid
    )
      or email in (
        'saju-chat-preflight-member@example.invalid',
        'saju-chat-preflight-admin@example.invalid',
        'saju-chat-preflight-withdraw@example.invalid'
      )
  ) then
    leftover := array_append(leftover, 'test_user');
  end if;

  if exists (
    select 1
    from public.profiles
    where id in (
      'c4100000-0000-4000-8000-0000000000a1'::uuid,
      'c4100000-0000-4000-8000-0000000000a2'::uuid,
      'c4100000-0000-4000-8000-0000000000a3'::uuid
    )
  ) then
    leftover := array_append(leftover, 'test_profile');
  end if;

  if cardinality(leftover) > 0 then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_CHAT_ROLLBACK_FAILED: '
        || array_to_string(leftover, ', ');
  end if;

  raise notice
    'SAJU_CHAT_ROLLBACK_OK: 대화 테이블·함수·정책·테스트 회원 없음.';
end;
$rollback_check$;

select 'SAJU_CHAT_ROLLBACK_OK' as result;
