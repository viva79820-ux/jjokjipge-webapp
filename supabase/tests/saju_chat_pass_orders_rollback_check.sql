-- 사전 검사에서 SAJU_CHAT_PASS_ORDERS_PREFLIGHT_OK를 확인한 뒤 별도로 실행한다.
-- 사전 검사 세션이 아직 중단된 트랜잭션을 가진 경우 먼저 끝낸다.
rollback;

do $verify$
declare
  purge_oid regprocedure := to_regprocedure('public.purge_saju_chat_retention(timestamptz)');
  purge_definition text := pg_get_functiondef(purge_oid);
begin
  if to_regclass('public.saju_chat_passes') is null
    or to_regclass('public.saju_chat_free_attempts') is null
    or purge_oid is null
  then
    raise exception 'SAJU_CHAT_PASS_ORDERS_ROLLBACK_FAILED: 기존 대화 테이블 또는 정리 함수 누락';
  end if;

  if to_regclass('public.saju_chat_orders') is not null
    or to_regprocedure('public.issue_saju_chat_pass(uuid)') is not null
    or exists (
      select 1
      from pg_attribute
      where attrelid = 'public.saju_chat_passes'::regclass
        and attname = 'order_id' and not attisdropped
    )
  then
    raise exception 'SAJU_CHAT_PASS_ORDERS_ROLLBACK_FAILED: 신규 스키마 남음';
  end if;

  if purge_definition like '%saju_chat_orders%'
    or purge_definition not like '%interval ''1 year''%'
    or purge_definition not like '%interval ''30 days''%'
    or purge_definition not like '%interval ''5 years''%'
    or purge_definition not like '%interval ''24 hours''%'
    or purge_definition not like '%''chat_threads_deleted''%'
    or purge_definition not like '%''unpaid_passes_deleted''%'
    or purge_definition not like '%''old_passes_deleted''%'
    or purge_definition not like '%''free_attempts_deleted''%'
    or pg_get_function_result(purge_oid) <> 'jsonb'
    or not has_function_privilege('service_role', purge_oid, 'EXECUTE')
    or has_function_privilege('anon', purge_oid, 'EXECUTE')
    or has_function_privilege('authenticated', purge_oid, 'EXECUTE')
  then
    raise exception 'SAJU_CHAT_PASS_ORDERS_ROLLBACK_FAILED: 기존 정리 함수가 복원되지 않음';
  end if;

  if exists (
    select 1 from public.saju_chat_passes
    where payment_id like 'saju-chat-pass-db-preflight-%'
  ) or exists (
    select 1 from auth.users
    where email like 'saju-chat-pass-db-preflight-%@example.invalid'
  ) then
    raise exception 'SAJU_CHAT_PASS_ORDERS_ROLLBACK_FAILED: 사전 검사 행 남음';
  end if;
end;
$verify$;

select 'SAJU_CHAT_PASS_ORDERS_ROLLBACK_OK' as result;
