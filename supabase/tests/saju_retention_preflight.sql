-- AI 사주 개인정보 파기를 운영에 적용하기 전에 한 트랜잭션으로 검사한다.
-- 전제: 20261203130100_saju_orders.sql과 20261203130200_ai_saju_logs.sql이 이미 적용되어 있다.
-- 그 마이그레이션은 이 파일에 다시 넣지 않는다.
-- 아래 EXACT MIGRATION이 supabase/migrations/20261204120000_saju_retention.sql 본문이다.
-- 조건에 맞는 기존 행도 이 트랜잭션 안에서 지운다. 성공 예외가 전체를 되돌린다.
-- COMMIT하지 않는다.
-- 테스트 행 이름은 "[테스트]"로 시작한다.
-- 마지막 SQLSTATE P0001과 SAJU_RETENTION_PREFLIGHT_OK 예외만 성공이다.
-- 실행 역할은 anon, authenticated, service_role로 set role 할 수 있어야 한다.
-- service_role은 RLS를 우회한다(Supabase service_role 기본).
-- 실제 로그인·Auth 세션·Data API 검증이 아니다.
rollback;
begin;

create function pg_temp.saju_retention_assert(ok boolean, label text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if ok is distinct from true then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_RETENTION_ASSERT_FAILED: ' || label;
  end if;
end;
$$;

create function pg_temp.saju_retention_expected_error(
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
    message = 'SAJU_RETENTION_EXPECTED_ERROR_MISSING: ' || label;
end;
$$;

create function pg_temp.saju_retention_expected_check(command text, label text)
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
    if pg_catalog.strpos(sqlerrm, 'saju_orders_personal_present_check') = 0 then
      raise exception using
        errcode = 'P0001',
        message = 'SAJU_RETENTION_ASSERT_FAILED: ' || label;
    end if;
    return;
  end;
  raise exception using
    errcode = 'P0001',
    message = 'SAJU_RETENTION_EXPECTED_ERROR_MISSING: ' || label;
end;
$$;

create function pg_temp.saju_retention_insert(
  p_request_key uuid,
  p_name text,
  p_phone text,
  p_gender text,
  p_status text,
  p_paid_at timestamptz,
  p_expires_at timestamptz,
  p_created_at timestamptz,
  p_report_status text
)
returns uuid
language plpgsql
security invoker
set search_path = pg_temp, public, pg_catalog
as $$
declare
  new_id uuid;
begin
  insert into public.saju_orders (
    request_key,
    product_id,
    product_name,
    amount,
    user_id,
    customer_name,
    customer_phone,
    gender,
    birth_input,
    chart,
    chart_version,
    payment_method,
    payment_status,
    paid_at,
    report_status,
    expires_at,
    consent_at,
    consent_version,
    created_at
  )
  select
    p_request_key,
    product.id,
    '연애결혼 결과지',
    39800,
    null,
    p_name,
    p_phone,
    p_gender,
    '{"calendar":"solar"}'::jsonb,
    '{"pillar":"test"}'::jsonb,
    'chart-v1',
    'portone_test',
    p_status,
    p_paid_at,
    p_report_status,
    p_expires_at,
    timestamptz '2026-12-01 00:00:00+09',
    '2026-12-saju-v1',
    p_created_at
  from public.saju_products as product
  where product.slug = 'love-marriage'
  returning id into new_id;

  if new_id is null then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_RETENTION_PREFLIGHT_FAILED: love-marriage 상품 없음';
  end if;
  return new_id;
end;
$$;

grant execute on function pg_temp.saju_retention_assert(boolean, text)
to anon, authenticated, service_role;
grant execute on function pg_temp.saju_retention_expected_error(text, text, text)
to anon, authenticated, service_role;
grant execute on function pg_temp.saju_retention_expected_check(text, text)
to anon, authenticated, service_role;
grant execute on function pg_temp.saju_retention_insert(
  uuid, text, text, text, text, timestamptz, timestamptz, timestamptz, text
) to service_role;

-- BEGIN EXACT MIGRATION
-- AI 사주 개인정보 자동 파기.
-- 결과지·생년월일·태어난 시각·사주 명식은 expires_at이 지나면 지운다.
-- 이름, 휴대폰, 상품, 금액, 결제 시각, 동의 기록은 주문 행에 남긴다.
-- 결제가 끝나지 않은 주문(paid_at이 null)은 만든 지 30일이 지나면 행을 지운다.
-- 다시 보기 조회 실패 기록은 24시간이 지나면 지운다.
-- 결제된 주문 행은 paid_at 후 5년이 지나면 지운다.
-- 전제: 20261203130100_saju_orders.sql과 20261203130200_ai_saju_logs.sql이 적용되어 있다.
-- 기존 grant/revoke는 바꾸지 않는다.
-- personal_purged_at은 authenticated의 update 열에 넣지 않는다.
-- gender, birth_input, chart, chart_version의 기존 check는 그대로 둔다.
-- check는 결과가 null이면 통과하므로, not null만 풀어도 파기 뒤 null이 들어간다.
do $prerequisite$
declare
  missing text[] := '{}';
begin
  if to_regprocedure('public.purge_saju_retention(timestamptz)') is not null
    or exists (
      select 1
      from pg_attribute
      where attrelid = to_regclass('public.saju_orders')
        and attname = 'personal_purged_at'
        and not attisdropped
    )
  then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_RETENTION_ALREADY_EXISTS';
  end if;

  if to_regclass('public.saju_orders') is null then
    missing := array_append(missing, 'public.saju_orders');
  end if;
  if to_regclass('public.saju_reports') is null then
    missing := array_append(missing, 'public.saju_reports');
  end if;
  if to_regclass('public.saju_lookup_attempts') is null then
    missing := array_append(missing, 'public.saju_lookup_attempts');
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
      message = 'SAJU_RETENTION_PREREQUISITE_FAILED: '
        || array_to_string(missing, ', ');
  end if;

  if not (
    select relrowsecurity
    from pg_class
    where oid = 'public.saju_orders'::regclass
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_RETENTION_PREREQUISITE_FAILED: public.saju_orders RLS 비활성';
  end if;
end;
$prerequisite$;

alter table public.saju_orders
  alter column gender drop not null,
  alter column birth_input drop not null,
  alter column chart drop not null,
  alter column chart_version drop not null;

alter table public.saju_orders
  add column personal_purged_at timestamptz null;

alter table public.saju_orders
  add constraint saju_orders_personal_present_check
  check (
    personal_purged_at is not null
    or (
      gender is not null
      and birth_input is not null
      and chart is not null
      and chart_version is not null
    )
  );

-- 매일 한 번 서버가 호출한다. 개인정보 본문은 남기지 않고 건수만 돌려준다.
-- 소유자 권한으로 지운다. service_role에는 주문 delete 권한이 없다.
create function public.purge_saju_retention(
  p_now timestamptz default pg_catalog.now()
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  lookup_attempts_deleted integer := 0;
  unpaid_orders_deleted integer := 0;
  personal_purged integer := 0;
  old_orders_deleted integer := 0;
begin
  delete from public.saju_lookup_attempts
  where created_at < p_now - interval '24 hours';
  get diagnostics lookup_attempts_deleted = row_count;

  delete from public.saju_orders
  where paid_at is null
    and created_at < p_now - interval '30 days';
  get diagnostics unpaid_orders_deleted = row_count;

  delete from public.saju_reports as report
  using public.saju_orders as expired_order
  where report.order_id = expired_order.id
    and expired_order.paid_at is not null
    and expired_order.expires_at <= p_now
    and expired_order.personal_purged_at is null;

  update public.saju_orders
  set
    gender = null,
    birth_input = null,
    chart = null,
    chart_version = null,
    personal_purged_at = p_now
  where paid_at is not null
    and expires_at <= p_now
    and personal_purged_at is null;
  get diagnostics personal_purged = row_count;

  delete from public.saju_orders
  where paid_at < p_now - interval '5 years';
  get diagnostics old_orders_deleted = row_count;

  return pg_catalog.jsonb_build_object(
    'lookup_attempts_deleted', lookup_attempts_deleted,
    'unpaid_orders_deleted', unpaid_orders_deleted,
    'personal_purged', personal_purged,
    'old_orders_deleted', old_orders_deleted
  );
end;
$$;

revoke all on function public.purge_saju_retention(timestamptz)
from public, anon, authenticated;

grant execute on function public.purge_saju_retention(timestamptz)
to service_role;

-- 되돌리기. 아래를 이 순서대로 실행한다.
-- 1. drop function if exists public.purge_saju_retention(timestamptz);
-- 2. alter table public.saju_orders
--      drop constraint if exists saju_orders_personal_present_check;
-- 3. alter table public.saju_orders
--      drop column if exists personal_purged_at;
-- 4. gender, birth_input, chart, chart_version의 not null 복원.
--    파기된 주문은 이 네 칸이 null이다.
--    null인 행이 하나라도 있으면 not null 복원은 실패한다.
--    그 행이 없을 때만 아래를 실행한다.
--    alter table public.saju_orders
--      alter column gender set not null,
--      alter column birth_input set not null,
--      alter column chart set not null,
--      alter column chart_version set not null;
-- END EXACT MIGRATION

select pg_temp.saju_retention_assert(
  (
    select count(*) = 5
    from pg_attribute
    where attrelid = 'public.saju_orders'::regclass
      and attname in (
        'gender',
        'birth_input',
        'chart',
        'chart_version',
        'personal_purged_at'
      )
      and not attisdropped
      and not attnotnull
  )
  and (
    select format_type(atttypid, atttypmod) = 'timestamp with time zone'
    from pg_attribute
    where attrelid = 'public.saju_orders'::regclass
      and attname = 'personal_purged_at'
      and not attisdropped
  )
  and exists (
    select 1
    from pg_constraint
    where conname = 'saju_orders_gender_check'
      and pg_get_constraintdef(oid) ilike '%female%'
      and pg_get_constraintdef(oid) ilike '%male%'
  )
  and exists (
    select 1
    from pg_constraint
    where conname = 'saju_orders_birth_input_check'
      and pg_get_constraintdef(oid) ilike '%jsonb_typeof%'
  )
  and exists (
    select 1
    from pg_constraint
    where conname = 'saju_orders_chart_check'
      and pg_get_constraintdef(oid) ilike '%jsonb_typeof%'
  )
  and exists (
    select 1
    from pg_constraint
    where conname = 'saju_orders_chart_version_check'
      and pg_get_constraintdef(oid) ilike '%char_length%'
  )
  and exists (
    select 1
    from pg_constraint
    where conname = 'saju_orders_personal_present_check'
      and pg_get_constraintdef(oid) ilike '%personal_purged_at%'
  ),
  '칸·기존 check·파기 check'
);
select pg_temp.saju_retention_assert(
  has_column_privilege(
    'authenticated', 'public.saju_orders', 'personal_purged_at', 'UPDATE'
  ) is not true
  and has_column_privilege(
    'authenticated', 'public.saju_orders', 'gender', 'UPDATE'
  ) is not true
  and has_column_privilege(
    'authenticated', 'public.saju_orders', 'payment_status', 'UPDATE'
  )
  and has_column_privilege(
    'authenticated', 'public.saju_orders', 'report_status', 'UPDATE'
  )
  and has_table_privilege('service_role', 'public.saju_orders', 'SELECT')
  and has_table_privilege('service_role', 'public.saju_orders', 'INSERT')
  and has_table_privilege('service_role', 'public.saju_orders', 'UPDATE')
  and has_table_privilege('service_role', 'public.saju_orders', 'DELETE') is not true
  and has_table_privilege('service_role', 'public.saju_reports', 'DELETE') is not true
  and has_function_privilege(
    'anon', 'public.purge_saju_retention(timestamptz)', 'EXECUTE'
  ) is not true
  and has_function_privilege(
    'authenticated', 'public.purge_saju_retention(timestamptz)', 'EXECUTE'
  ) is not true
  and has_function_privilege(
    'service_role', 'public.purge_saju_retention(timestamptz)', 'EXECUTE'
  ),
  '권한'
);

create temporary table saju_retention_clock (
  at timestamptz not null
);
insert into saju_retention_clock (at)
values (timestamptz '2026-12-04 12:00:00+09');

create temporary table saju_retention_result (
  pass integer primary key,
  body jsonb not null
);

grant select on saju_retention_clock to anon, authenticated, service_role;
grant select, insert on saju_retention_result to service_role;

set local role service_role;
select pg_temp.saju_retention_insert(
  'c3100000-0000-4000-8000-000000000031'::uuid,
  '[테스트]미결제31',
  '010-9000-0031',
  'female',
  'pending',
  null::timestamptz,
  null::timestamptz,
  (select at from saju_retention_clock) - interval '31 days',
  'none'
);
select pg_temp.saju_retention_insert(
  'c3100000-0000-4000-8000-000000000029'::uuid,
  '[테스트]미결제29',
  '010-9000-0029',
  'male',
  'pending',
  null::timestamptz,
  null::timestamptz,
  (select at from saju_retention_clock) - interval '29 days',
  'none'
);
select pg_temp.saju_retention_insert(
  'c3100000-0000-4000-8000-0000000000e1'::uuid,
  '[테스트]만료',
  '010-9000-0001',
  'female',
  'paid',
  (select at from saju_retention_clock) - interval '400 days',
  (select at from saju_retention_clock),
  (select at from saju_retention_clock) - interval '400 days',
  'ready'
);
select pg_temp.saju_retention_insert(
  'c3100000-0000-4000-8000-0000000000a1'::uuid,
  '[테스트]유지',
  '010-9000-0002',
  'male',
  'paid',
  (select at from saju_retention_clock) - interval '1 day',
  (select at from saju_retention_clock) + interval '365 days',
  (select at from saju_retention_clock) - interval '1 day',
  'ready'
);
select pg_temp.saju_retention_insert(
  'c3100000-0000-4000-8000-000000000051'::uuid,
  '[테스트]오년',
  '010-9000-0005',
  'female',
  'paid',
  (select at from saju_retention_clock) - interval '5 years' - interval '1 day',
  (select at from saju_retention_clock) - interval '4 years',
  (select at from saju_retention_clock) - interval '5 years' - interval '1 day',
  'ready'
);
insert into public.saju_reports (
  order_id,
  content,
  provider,
  model,
  input_tokens,
  output_tokens,
  prompt_version
)
select
  id,
  '{"summary":"test"}'::jsonb,
  'mock',
  'mock-saju',
  0,
  0,
  'prompt-v1'
from public.saju_orders
where request_key in (
  'c3100000-0000-4000-8000-000000000031'::uuid,
  'c3100000-0000-4000-8000-0000000000e1'::uuid,
  'c3100000-0000-4000-8000-0000000000a1'::uuid,
  'c3100000-0000-4000-8000-000000000051'::uuid
);
insert into public.ai_usage_log (
  kind,
  order_id,
  provider,
  model,
  ok,
  latency_ms,
  prompt_version
)
select
  'report',
  id,
  'mock',
  'retention-test',
  true,
  1,
  'retention-preflight'
from public.saju_orders
where request_key = 'c3100000-0000-4000-8000-000000000031'::uuid;
insert into public.saju_lookup_attempts (client_key_hash, created_at)
values
  (
    repeat('1', 64),
    (select at from saju_retention_clock) - interval '25 hours'
  ),
  (
    repeat('2', 64),
    (select at from saju_retention_clock) - interval '23 hours'
  );
reset role;

set local role anon;
select pg_temp.saju_retention_expected_error(
  $cmd$select public.purge_saju_retention(timestamptz '2026-12-04 12:00:00+09')$cmd$,
  '42501',
  'anon 함수 실행'
);
reset role;

set local role authenticated;
select pg_temp.saju_retention_expected_error(
  $cmd$select public.purge_saju_retention(timestamptz '2026-12-04 12:00:00+09')$cmd$,
  '42501',
  'authenticated 함수 실행'
);
reset role;

set local role service_role;
select pg_temp.saju_retention_assert(
  (
    select count(*) = 5
    from public.saju_orders
    where request_key in (
      'c3100000-0000-4000-8000-000000000031'::uuid,
      'c3100000-0000-4000-8000-000000000029'::uuid,
      'c3100000-0000-4000-8000-0000000000e1'::uuid,
      'c3100000-0000-4000-8000-0000000000a1'::uuid,
      'c3100000-0000-4000-8000-000000000051'::uuid
    )
  )
  and (
    select count(*) = 2
    from public.saju_lookup_attempts
    where client_key_hash in (repeat('1', 64), repeat('2', 64))
  ),
  '실행 거부 뒤 테스트 행 유지'
);
insert into saju_retention_result (pass, body)
select 1, public.purge_saju_retention((select at from saju_retention_clock));
select pg_temp.saju_retention_assert(
  (
    select
      (select count(*) from jsonb_object_keys(body)) = 4
      and body ? 'lookup_attempts_deleted'
      and body ? 'unpaid_orders_deleted'
      and body ? 'personal_purged'
      and body ? 'old_orders_deleted'
      and (body ->> 'lookup_attempts_deleted')::integer >= 1
      and (body ->> 'unpaid_orders_deleted')::integer >= 1
      and (body ->> 'personal_purged')::integer >= 2
      and (body ->> 'old_orders_deleted')::integer >= 1
    from saju_retention_result
    where pass = 1
  ),
  '첫 호출 건수'
);
select pg_temp.saju_retention_assert(
  (
    select count(*) = 0
    from public.saju_orders
    where request_key = 'c3100000-0000-4000-8000-000000000031'::uuid
  )
  and (
    select
      customer_name = '[테스트]미결제29'
      and customer_phone = '010-9000-0029'
      and amount = 39800
      and paid_at is null
      and personal_purged_at is null
      and gender = 'male'
      and birth_input = '{"calendar":"solar"}'::jsonb
      and chart = '{"pillar":"test"}'::jsonb
      and chart_version = 'chart-v1'
      and created_at = (select at from saju_retention_clock) - interval '29 days'
    from public.saju_orders
    where request_key = 'c3100000-0000-4000-8000-000000000029'::uuid
  ),
  '미결제 31일 삭제, 29일 유지'
);
select pg_temp.saju_retention_assert(
  (
    select
      gender is null
      and birth_input is null
      and chart is null
      and chart_version is null
      and personal_purged_at = (select at from saju_retention_clock)
      and customer_name = '[테스트]만료'
      and customer_phone = '010-9000-0001'
      and amount = 39800
      and paid_at = (select at from saju_retention_clock) - interval '400 days'
      and report_status = 'ready'
      and expires_at = (select at from saju_retention_clock)
    from public.saju_orders
    where request_key = 'c3100000-0000-4000-8000-0000000000e1'::uuid
  )
  and (
    select count(*) = 0
    from public.saju_reports as report
    join public.saju_orders as expired_order
      on expired_order.id = report.order_id
    where expired_order.request_key = 'c3100000-0000-4000-8000-0000000000e1'::uuid
  ),
  '만료 주문 개인정보 파기와 결과지 삭제'
);
select pg_temp.saju_retention_assert(
  (
    select
      gender = 'male'
      and birth_input = '{"calendar":"solar"}'::jsonb
      and chart = '{"pillar":"test"}'::jsonb
      and chart_version = 'chart-v1'
      and personal_purged_at is null
      and customer_name = '[테스트]유지'
      and customer_phone = '010-9000-0002'
      and amount = 39800
      and paid_at = (select at from saju_retention_clock) - interval '1 day'
      and expires_at = (select at from saju_retention_clock) + interval '365 days'
      and report_status = 'ready'
    from public.saju_orders
    where request_key = 'c3100000-0000-4000-8000-0000000000a1'::uuid
  )
  and (
    select count(*) = 1
    from public.saju_reports as report
    join public.saju_orders as active_order
      on active_order.id = report.order_id
    where active_order.request_key = 'c3100000-0000-4000-8000-0000000000a1'::uuid
  ),
  '기한 남은 주문 유지'
);
select pg_temp.saju_retention_assert(
  (
    select count(*) = 0
    from public.saju_orders
    where request_key = 'c3100000-0000-4000-8000-000000000051'::uuid
  ),
  '5년 지난 결제 주문 삭제'
);
select pg_temp.saju_retention_assert(
  (
    select count(*) = 0
    from public.saju_lookup_attempts
    where client_key_hash = repeat('1', 64)
  )
  and (
    select count(*) = 1
    from public.saju_lookup_attempts
    where client_key_hash = repeat('2', 64)
  )
  and (
    select count(*) = 1
    from public.ai_usage_log
    where prompt_version = 'retention-preflight'
      and order_id is null
      and kind = 'report'
  ),
  '조회 실패 25시간 삭제·23시간 유지'
);
insert into saju_retention_result (pass, body)
select 2, public.purge_saju_retention((select at from saju_retention_clock));
select pg_temp.saju_retention_assert(
  (
    select body = pg_catalog.jsonb_build_object(
      'lookup_attempts_deleted', 0,
      'unpaid_orders_deleted', 0,
      'personal_purged', 0,
      'old_orders_deleted', 0
    )
    from saju_retention_result
    where pass = 2
  )
  and (
    select personal_purged_at = (select at from saju_retention_clock)
    from public.saju_orders
    where request_key = 'c3100000-0000-4000-8000-0000000000e1'::uuid
  ),
  '두 번째 호출 personal_purged 0'
);
select pg_temp.saju_retention_expected_check(
  $cmd$
    update public.saju_orders
    set birth_input = null
    where request_key = 'c3100000-0000-4000-8000-000000000029'::uuid
  $cmd$,
  'personal_purged_at null인데 birth_input null'
);
select pg_temp.saju_retention_assert(
  (
    select birth_input = '{"calendar":"solar"}'::jsonb
    from public.saju_orders
    where request_key = 'c3100000-0000-4000-8000-000000000029'::uuid
  ),
  '실패한 null 갱신 뒤 birth_input 유지'
);
reset role;

do $preflight_ok$
begin
  raise exception using
    errcode = 'P0001',
    message = 'SAJU_RETENTION_PREFLIGHT_OK: 미결제 31일 삭제·29일 유지, 만료 주문 개인정보 파기·결과지 삭제, 기한 남은 주문 유지, 5년 지난 결제 주문 삭제, 조회 실패 25시간 삭제·23시간 유지, 두 번째 호출 personal_purged 0, personal_purged_at이 null일 때 birth_input null 거부, anon·authenticated 실행 불가, service_role 실행 가능. 테스트 행과 이번 호출이 지운 변경은 의도된 전체 롤백으로 제거됨. 실제 로그인·Auth 세션·Data API 검증이 아니다.';
end;
$preflight_ok$;
