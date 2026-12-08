-- 테스트 데이터만 쓰는 격리 DB에서 20261208120000 마이그레이션 적용 후 실행한다.
-- 같은 세션에서 먼저 SET saju_chat_pass_orders.isolated_test = 'on'; 을 실행한다.
-- 정기 파기 함수는 테이블 전체에서 기간이 지난 행을 지우므로 운영 DB에서는 실행하지 않는다.
begin;
set local time zone 'UTC';

do $guard$
begin
  if current_setting('saju_chat_pass_orders.isolated_test', true) is distinct from 'on' then
    raise exception 'SAJU_CHAT_PASS_ORDERS_RETENTION_ISOLATED_DB_REQUIRED';
  end if;

  if exists (select 1 from public.saju_chat_orders)
    or exists (select 1 from public.saju_chat_passes)
    or exists (select 1 from public.saju_chat_threads)
    or exists (select 1 from public.saju_chat_free_attempts)
  then
    raise exception 'SAJU_CHAT_PASS_ORDERS_RETENTION_EMPTY_TABLES_REQUIRED';
  end if;
end;
$guard$;

do $verify$
declare
  member_id uuid := gen_random_uuid();
  check_at timestamptz := '2026-12-08 00:00:00+00';
  old_paid_order_id uuid;
  purge_result jsonb;
begin
  insert into auth.users (id, email)
  values (member_id, 'saju-chat-pass-retention-' || member_id || '@example.invalid');

  set local role service_role;
  insert into public.saju_chat_orders (request_key, payment_id, amount, currency, payment_status, created_at)
  values
    ('pending-old', 'pending-old', 9900, 'KRW', 'pending', check_at - interval '31 days'),
    ('cancelled-old', 'cancelled-old', 9900, 'KRW', 'cancelled', check_at - interval '31 days'),
    ('pending-boundary', 'pending-boundary', 9900, 'KRW', 'pending', check_at - interval '30 days');

  insert into public.saju_chat_orders (user_id, request_key, payment_id, amount, currency, payment_status, paid_at)
  values (member_id, 'paid-old', 'paid-old', 9900, 'KRW', 'paid', check_at - interval '5 years 1 day')
  returning id into old_paid_order_id;
  perform public.issue_saju_chat_pass(old_paid_order_id);

  insert into public.saju_chat_orders (request_key, payment_id, amount, currency, payment_status, paid_at)
  values
    ('refunded-old-unissued', 'refunded-old-unissued', 9900, 'KRW', 'refunded', check_at - interval '5 years 1 day'),
    ('paid-boundary', 'paid-boundary', 9900, 'KRW', 'paid', check_at - interval '5 years'),
    ('paid-recent', 'paid-recent', 9900, 'KRW', 'paid', check_at - interval '1 day');

  purge_result := public.purge_saju_chat_retention(check_at);
  if purge_result is distinct from '{
    "chat_threads_deleted": 0,
    "unpaid_passes_deleted": 0,
    "old_passes_deleted": 1,
    "free_attempts_deleted": 0
  }'::jsonb then
    raise exception 'SAJU_CHAT_PASS_ORDERS_RETENTION_FAILED: 반환 키와 숫자 건수 불일치';
  end if;

  if exists (
    select 1 from public.saju_chat_orders where request_key in ('pending-old', 'cancelled-old')
  ) or not exists (
    select 1 from public.saju_chat_orders where request_key = 'pending-boundary'
  ) then
    raise exception 'SAJU_CHAT_PASS_ORDERS_RETENTION_FAILED: 미결제 30일 파기 또는 경계값 보존 실패';
  end if;

  if exists (
    select 1 from public.saju_chat_orders where id = old_paid_order_id or request_key = 'refunded-old-unissued'
  ) or exists (
    select 1 from public.saju_chat_passes where order_id = old_paid_order_id
  ) or (
    select count(*) from public.saju_chat_orders where request_key in ('paid-boundary', 'paid-recent')
  ) <> 2 then
    raise exception 'SAJU_CHAT_PASS_ORDERS_RETENTION_FAILED: 결제 5년 파기 또는 경계값·최근 결제 보존 실패';
  end if;

  reset role;
end;
$verify$;

rollback;
select 'SAJU_CHAT_PASS_ORDERS_RETENTION_OK' as result;
