-- AI_SAJU_LOGS_PREFLIGHT_OK(P0001)를 확인한 경우에만 별도로 전체 실행한다.
-- 전제: saju_products와 saju_orders는 적용된 채 남아 있다.
-- 이번 사전 검사 트랜잭션만 롤백되므로 ai_usage_log·saju_lookup_attempts와 그 행은 없어야 한다.
-- 첫 ROLLBACK은 사전 검사의 의도된 예외로 중단된 트랜잭션을 종료한다.
-- 이 파일은 COMMIT하지 않는다.
rollback;

do $rollback_check$
declare
  name text;
  leftover text[] := '{}';
begin
  if to_regclass('public.saju_orders') is null
    or to_regrole('anon') is null
    or to_regrole('authenticated') is null
    or to_regrole('service_role') is null
  then
    raise exception using
      errcode = 'P0001',
      message = 'AI_SAJU_LOGS_ROLLBACK_FAILED: saju_orders 또는 역할이 없습니다.';
  end if;

  if not (
    select relrowsecurity
    from pg_class
    where oid = 'public.saju_orders'::regclass
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'AI_SAJU_LOGS_ROLLBACK_FAILED: public.saju_orders RLS 비활성';
  end if;

  foreach name in array array[
    'public.ai_usage_log',
    'public.saju_lookup_attempts',
    'public.ai_usage_log_id_seq',
    'public.saju_lookup_attempts_id_seq',
    'public.ai_usage_log_created_at_idx',
    'public.ai_usage_log_order_id_idx',
    'public.saju_lookup_attempts_client_key_created_idx',
    'public.ai_usage_log_pkey',
    'public.saju_lookup_attempts_pkey'
  ]
  loop
    if to_regclass(name) is not null then
      leftover := array_append(leftover, name);
    end if;
  end loop;

  if exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename in ('ai_usage_log', 'saju_lookup_attempts')
  ) then
    leftover := array_append(leftover, 'policy');
  end if;

  if cardinality(leftover) > 0 then
    raise exception using
      errcode = 'P0001',
      message = 'AI_SAJU_LOGS_ROLLBACK_FAILED: ' || array_to_string(leftover, ', ');
  end if;

  raise notice
    'AI_SAJU_LOGS_ROLLBACK_OK: 새 테이블·시퀀스·인덱스·정책·행 없음. saju_orders는 그대로다.';
end;
$rollback_check$;

select 'AI_SAJU_LOGS_ROLLBACK_OK' as result;
