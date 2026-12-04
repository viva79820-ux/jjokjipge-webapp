-- SAJU_RETENTION_PREFLIGHT_OK(P0001)를 확인한 경우에만 별도로 전체 실행한다.
-- 전제: saju_orders, saju_reports, saju_lookup_attempts는 적용된 채 남아 있다.
-- 사전 검사 트랜잭션만 롤백되므로 personal_purged_at, 파기 함수, 새 제약, 테스트 행은 없어야 한다.
-- gender, birth_input, chart, chart_version은 여전히 not null이다.
-- 첫 ROLLBACK은 사전 검사의 의도된 예외로 중단된 트랜잭션을 종료한다.
-- 이 파일은 COMMIT하지 않는다.
rollback;

do $rollback_check$
declare
  leftover text[] := '{}';
begin
  if to_regclass('public.saju_orders') is null
    or to_regclass('public.saju_reports') is null
    or to_regclass('public.saju_lookup_attempts') is null
    or to_regrole('anon') is null
    or to_regrole('authenticated') is null
    or to_regrole('service_role') is null
  then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_RETENTION_ROLLBACK_FAILED: 기존 테이블 또는 역할이 없습니다.';
  end if;

  if not (
    select relrowsecurity
    from pg_class
    where oid = 'public.saju_orders'::regclass
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_RETENTION_ROLLBACK_FAILED: public.saju_orders RLS 비활성';
  end if;

  if to_regprocedure('public.purge_saju_retention(timestamptz)') is not null then
    leftover := array_append(leftover, 'public.purge_saju_retention');
  end if;

  if exists (
    select 1
    from pg_attribute
    where attrelid = 'public.saju_orders'::regclass
      and attname = 'personal_purged_at'
      and not attisdropped
  ) then
    leftover := array_append(leftover, 'personal_purged_at');
  end if;

  if exists (
    select 1
    from pg_constraint
    where conname = 'saju_orders_personal_present_check'
  ) then
    leftover := array_append(leftover, 'saju_orders_personal_present_check');
  end if;

  if (
    select count(*)
    from pg_attribute
    where attrelid = 'public.saju_orders'::regclass
      and attname in ('gender', 'birth_input', 'chart', 'chart_version')
      and not attisdropped
      and attnotnull
  ) <> 4 then
    leftover := array_append(leftover, 'not_null');
  end if;

  if exists (
    select 1
    from public.saju_orders
    where request_key in (
      'c3100000-0000-4000-8000-000000000031'::uuid,
      'c3100000-0000-4000-8000-000000000029'::uuid,
      'c3100000-0000-4000-8000-0000000000e1'::uuid,
      'c3100000-0000-4000-8000-0000000000a1'::uuid,
      'c3100000-0000-4000-8000-000000000051'::uuid
    )
    or customer_name in (
      '[테스트]미결제31',
      '[테스트]미결제29',
      '[테스트]만료',
      '[테스트]유지',
      '[테스트]오년'
    )
  ) then
    leftover := array_append(leftover, 'test_order');
  end if;

  if exists (
    select 1
    from public.saju_lookup_attempts
    where client_key_hash in (repeat('1', 64), repeat('2', 64))
  ) then
    leftover := array_append(leftover, 'test_lookup');
  end if;

  if exists (
    select 1
    from public.ai_usage_log
    where prompt_version = 'retention-preflight'
  ) then
    leftover := array_append(leftover, 'test_usage');
  end if;

  if cardinality(leftover) > 0 then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_RETENTION_ROLLBACK_FAILED: '
        || array_to_string(leftover, ', ');
  end if;

  raise notice
    'SAJU_RETENTION_ROLLBACK_OK: 파기 칸·함수·새 제약·테스트 행 없음. gender·birth_input·chart·chart_version은 not null이다.';
end;
$rollback_check$;

select 'SAJU_RETENTION_ROLLBACK_OK' as result;
