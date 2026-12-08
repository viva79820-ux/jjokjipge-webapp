-- 20261204180000까지 적용된 DB에서 관리자 역할로 전체를 한 번에 실행한다.
-- 마지막 SAJU_CHAT_PASS_ORDERS_PREFLIGHT_OK 예외가 성공이며 모든 변경을 되돌린다.
-- 오류를 확인한 뒤 saju_chat_pass_orders_rollback_check.sql을 별도로 실행한다.
-- 정리 함수가 고른 기존 행도 같은 트랜잭션에서 되돌아온다.
begin;

insert into public.saju_chat_passes (amount, questions_used, payment_status, payment_id, paid_at, expires_at)
values (9100, 3, 'paid', 'saju-chat-pass-db-preflight-legacy', now(), now() + interval '7 days');

-- EXACT MIGRATION: 20261208120000_saju_chat_pass_orders.sql
-- 포트원 검증을 마친 서버가 결제 정보를 저장한 뒤 별도 호출로 상담권을 발급한다.
create table public.saju_chat_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  request_key text not null unique check (btrim(request_key) <> ''),
  payment_id text not null unique check (btrim(payment_id) <> ''),
  amount integer not null check (amount > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  payment_status text not null default 'pending'
    check (payment_status in ('pending', 'paid', 'cancelled', 'refunded')),
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint saju_chat_orders_paid_at_check check (
    (payment_status in ('paid', 'refunded') and paid_at is not null and isfinite(paid_at))
    or (payment_status in ('pending', 'cancelled') and paid_at is null)
  )
);

create index saju_chat_orders_user_id_idx
on public.saju_chat_orders (user_id);

create index saju_chat_orders_unpaid_created_at_idx
on public.saju_chat_orders (created_at) where paid_at is null;

create index saju_chat_orders_paid_at_idx
on public.saju_chat_orders (paid_at) where paid_at is not null;

create trigger saju_chat_orders_set_updated_at
before update on public.saju_chat_orders
for each row execute function private.set_updated_at();

alter table public.saju_chat_orders enable row level security;

create policy saju_chat_orders_service_role
on public.saju_chat_orders
for all to service_role
using (true) with check (true);

revoke all on public.saju_chat_orders from public, anon, authenticated, service_role;
grant select, insert, update on public.saju_chat_orders to service_role;

-- 기존 상담권은 order_id가 null인 채로 사용한다.
alter table public.saju_chat_passes
add column order_id uuid unique references public.saju_chat_orders (id) on delete cascade;

create function public.issue_saju_chat_pass(p_order_id uuid)
returns public.saju_chat_passes
language plpgsql
security definer
set search_path = ''
as $$
declare
  member_id uuid;
  chat_order public.saju_chat_orders%rowtype;
  issued_pass public.saju_chat_passes%rowtype;
begin
  -- 탈퇴와 같은 순서로 회원을 먼저 잠가 주문의 회원 연결 해제와 충돌하지 않게 한다.
  select member.id into member_id
  from auth.users as member
  where member.id = (
    select chat_order_owner.user_id
    from public.saju_chat_orders as chat_order_owner
    where chat_order_owner.id = p_order_id
  )
  for key share;

  -- 주문 단위로 발급을 직렬화하고, 잠금을 잡은 뒤 결제와 회원 상태를 확인한다.
  select * into chat_order
  from public.saju_chat_orders
  where id = p_order_id
  for no key update;

  if not found then
    raise exception 'SAJU_CHAT_ORDER_NOT_FOUND';
  end if;

  if chat_order.payment_status <> 'paid' then
    raise exception 'SAJU_CHAT_ORDER_NOT_PAID';
  end if;

  if member_id is null or chat_order.user_id is distinct from member_id then
    raise exception 'SAJU_CHAT_ORDER_NO_MEMBER';
  end if;

  if chat_order.amount <> 9900 or chat_order.currency <> 'KRW' then
    raise exception 'SAJU_CHAT_ORDER_INVALID_PAYMENT';
  end if;

  select * into issued_pass
  from public.saju_chat_passes
  where order_id = chat_order.id;

  if found then
    return issued_pass;
  end if;

  insert into public.saju_chat_passes (
    order_id, user_id, amount, questions_total, payment_status, payment_id, paid_at, expires_at
  )
  values (
    chat_order.id, member_id, chat_order.amount, 10, 'paid', chat_order.payment_id,
    chat_order.paid_at, chat_order.paid_at + interval '336 hours'
  )
  returning * into issued_pass;

  return issued_pass;
end;
$$;

revoke all on function public.issue_saju_chat_pass(uuid)
from public, anon, authenticated, service_role;
grant execute on function public.issue_saju_chat_pass(uuid) to service_role;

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

  -- 발급 실패로 상담권이 없는 주문도 같은 보관 기간을 적용한다.
  delete from public.saju_chat_orders
  where paid_at is null
    and created_at < p_now - interval '30 days';

  delete from public.saju_chat_orders
  where paid_at < p_now - interval '5 years';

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
grant execute on function public.purge_saju_chat_retention(timestamptz) to service_role;
-- END EXACT MIGRATION

create function pg_temp.assert_saju_chat_pass(ok boolean, label text)
returns void language plpgsql as $$
begin
  if ok is distinct from true then
    raise exception 'SAJU_CHAT_PASS_ORDERS_PREFLIGHT_FAILED: %', label;
  end if;
end;
$$;

create function pg_temp.expect_saju_chat_pass_error(
  statement text, expected_state text, expected_message text default null
)
returns void language plpgsql as $$
begin
  execute statement;
  raise exception 'SAJU_CHAT_PASS_ORDERS_PREFLIGHT_FAILED: 예상한 오류가 발생하지 않음';
exception when others then
  if sqlstate <> expected_state
    or (expected_message is not null and sqlerrm <> expected_message)
    or sqlerrm like 'SAJU_CHAT_PASS_ORDERS_PREFLIGHT_FAILED:%'
  then
    raise;
  end if;
end;
$$;

do $verify$
declare
  member_id uuid := gen_random_uuid();
  departing_id uuid := gen_random_uuid();
  paid_order_id uuid;
  unpaid_id uuid;
  withdrawn_id uuid;
  bad_id uuid;
  old_id uuid;
  paid_at timestamptz := now() - interval '1 hour';
  first_pass public.saju_chat_passes%rowtype;
  retried_pass public.saju_chat_passes%rowtype;
  purge_result jsonb;
begin
  perform pg_temp.assert_saju_chat_pass(
    (select relrowsecurity from pg_class where oid = 'public.saju_chat_orders'::regclass),
    '주문 RLS'
  );
  perform pg_temp.assert_saju_chat_pass(
    (select pass.order_id is null and pass.amount = 9100 and pass.questions_used = 3
       and pass.expires_at = now() + interval '7 days'
     from public.saju_chat_passes as pass
     where pass.payment_id = 'saju-chat-pass-db-preflight-legacy'),
    '기존 상담권 유지'
  );

  set local role anon;
  perform pg_temp.expect_saju_chat_pass_error('select id from public.saju_chat_orders', '42501');
  perform pg_temp.expect_saju_chat_pass_error('select public.issue_saju_chat_pass(null)', '42501');
  reset role;

  set local role authenticated;
  perform pg_temp.expect_saju_chat_pass_error('select id from public.saju_chat_orders', '42501');
  perform pg_temp.expect_saju_chat_pass_error('update public.saju_chat_orders set user_id = null', '42501');
  perform pg_temp.expect_saju_chat_pass_error('select public.issue_saju_chat_pass(null)', '42501');
  reset role;

  insert into auth.users (id, email) values
    (member_id, 'saju-chat-pass-db-preflight-' || member_id || '@example.invalid'),
    (departing_id, 'saju-chat-pass-db-preflight-' || departing_id || '@example.invalid');

  set local role service_role;
  insert into public.saju_chat_orders (user_id, request_key, payment_id, amount, currency)
  values (member_id, 'saju-chat-pass-db-preflight-unpaid', 'saju-chat-pass-db-preflight-unpaid', 9900, 'KRW')
  returning id into unpaid_id;
  perform pg_temp.expect_saju_chat_pass_error(
    format('select public.issue_saju_chat_pass(%L)', unpaid_id),
    'P0001', 'SAJU_CHAT_ORDER_NOT_PAID'
  );
  perform pg_temp.assert_saju_chat_pass(
    not exists (select 1 from public.saju_chat_passes as pass where pass.order_id = unpaid_id),
    '미결제 발급 차단'
  );

  perform pg_temp.expect_saju_chat_pass_error(
    'update public.saju_chat_orders set payment_status = ''paid'' where id = ' || quote_literal(unpaid_id),
    '23514'
  );
  perform pg_temp.expect_saju_chat_pass_error(
    'delete from public.saju_chat_orders where id = ' || quote_literal(unpaid_id),
    '42501'
  );
  perform pg_temp.expect_saju_chat_pass_error(
    'insert into public.saju_chat_orders (request_key, payment_id, amount, currency)
      values (''saju-chat-pass-db-preflight-unpaid'', ''saju-chat-pass-db-preflight-other'', 9900, ''KRW'')',
    '23505'
  );
  perform pg_temp.expect_saju_chat_pass_error(
    'insert into public.saju_chat_orders (request_key, payment_id, amount, currency)
      values (''saju-chat-pass-db-preflight-other'', ''saju-chat-pass-db-preflight-unpaid'', 9900, ''KRW'')',
    '23505'
  );

  insert into public.saju_chat_orders (user_id, request_key, payment_id, amount, currency, payment_status, paid_at)
  values (member_id, 'saju-chat-pass-db-preflight-paid', 'saju-chat-pass-db-preflight-paid', 9900, 'KRW', 'paid', paid_at)
  returning id into paid_order_id;
  insert into public.saju_chat_orders (user_id, request_key, payment_id, amount, currency, payment_status, paid_at)
  values (member_id, 'saju-chat-pass-db-preflight-wrong', 'saju-chat-pass-db-preflight-wrong', 9900, 'USD', 'paid', paid_at)
  returning id into bad_id;
  perform pg_temp.expect_saju_chat_pass_error(
    format('select public.issue_saju_chat_pass(%L)', bad_id),
    'P0001', 'SAJU_CHAT_ORDER_INVALID_PAYMENT'
  );
  update public.saju_chat_orders set amount = 9800, currency = 'KRW' where id = bad_id;
  perform pg_temp.expect_saju_chat_pass_error(
    format('select public.issue_saju_chat_pass(%L)', bad_id),
    'P0001', 'SAJU_CHAT_ORDER_INVALID_PAYMENT'
  );
  insert into public.saju_chat_orders (user_id, request_key, payment_id, amount, currency, payment_status, paid_at)
  values (departing_id, 'saju-chat-pass-db-preflight-withdrawn', 'saju-chat-pass-db-preflight-withdrawn', 9900, 'KRW', 'paid', paid_at)
  returning id into withdrawn_id;
  reset role;

  -- 상담권 쓰기만 실패시켜 확인한 결제가 주문에 남는지 점검한다.
  alter table public.saju_chat_passes add constraint saju_chat_pass_orders_preflight_failure
    check (payment_id is distinct from 'saju-chat-pass-db-preflight-paid') not valid;
  set local role service_role;
  perform pg_temp.expect_saju_chat_pass_error(
    format('select public.issue_saju_chat_pass(%L)', paid_order_id), '23514'
  );
  perform pg_temp.assert_saju_chat_pass(
    (select payment_status = 'paid' from public.saju_chat_orders where id = paid_order_id)
      and not exists (select 1 from public.saju_chat_passes as pass where pass.order_id = paid_order_id),
    '발급 실패 후 결제 보존'
  );
  reset role;
  alter table public.saju_chat_passes drop constraint saju_chat_pass_orders_preflight_failure;

  delete from auth.users where id = departing_id;
  set local role service_role;
  perform pg_temp.expect_saju_chat_pass_error(
    format('select public.issue_saju_chat_pass(%L)', withdrawn_id),
    'P0001', 'SAJU_CHAT_ORDER_NO_MEMBER'
  );
  perform pg_temp.assert_saju_chat_pass(
    (select user_id is null and payment_status = 'paid'
     from public.saju_chat_orders where id = withdrawn_id),
    '탈퇴한 회원의 결제 기록 보존'
  );

  first_pass := public.issue_saju_chat_pass(paid_order_id);
  perform pg_temp.assert_saju_chat_pass(
    first_pass.order_id = paid_order_id and first_pass.user_id = member_id
      and first_pass.amount = 9900 and first_pass.payment_id = 'saju-chat-pass-db-preflight-paid'
      and first_pass.questions_total = 10 and first_pass.questions_used = 0
      and first_pass.paid_at = paid_at and first_pass.expires_at = paid_at + interval '336 hours',
    '복구 발급과 승인 시각 기준 만료'
  );
  perform public.consume_saju_chat_pass(member_id);
  retried_pass := public.issue_saju_chat_pass(paid_order_id);
  perform pg_temp.assert_saju_chat_pass(
    retried_pass.id = first_pass.id and retried_pass.questions_used = 1
      and retried_pass.expires_at = first_pass.expires_at,
    '재호출 시 상담권·사용량·만료 보존'
  );

  update public.saju_chat_orders set created_at = now() - interval '31 days' where id = unpaid_id;
  insert into public.saju_chat_orders (user_id, request_key, payment_id, amount, currency, payment_status, paid_at)
  values (member_id, 'saju-chat-pass-db-preflight-old', 'saju-chat-pass-db-preflight-old', 9900, 'KRW', 'paid', now() - interval '5 years 1 day')
  returning id into old_id;
  perform public.issue_saju_chat_pass(old_id);
  insert into public.saju_chat_orders (request_key, payment_id, amount, currency, payment_status, paid_at)
  values ('saju-chat-pass-db-preflight-old-unissued', 'saju-chat-pass-db-preflight-old-unissued', 9900, 'KRW', 'refunded', now() - interval '5 years 1 day');

  purge_result := public.purge_saju_chat_retention();
  perform pg_temp.assert_saju_chat_pass(
    (select count(*) = 4 from jsonb_object_keys(purge_result))
      and jsonb_typeof(purge_result -> 'chat_threads_deleted') = 'number'
      and jsonb_typeof(purge_result -> 'unpaid_passes_deleted') = 'number'
      and jsonb_typeof(purge_result -> 'old_passes_deleted') = 'number'
      and jsonb_typeof(purge_result -> 'free_attempts_deleted') = 'number'
      and (purge_result ->> 'old_passes_deleted')::integer >= 1,
    '정리 함수 반환 키와 상담권 건수'
  );
  perform pg_temp.assert_saju_chat_pass(
    not exists (
      select 1 from public.saju_chat_orders
      where id in (unpaid_id, old_id) or payment_id = 'saju-chat-pass-db-preflight-old-unissued'
    ) and not exists (
      select 1 from public.saju_chat_passes as pass where pass.order_id = old_id
    ) and (
      select count(*) = 2 from public.saju_chat_orders where id in (withdrawn_id, paid_order_id)
    ),
    '미결제 30일 및 결제 5년 정리, 최근 결제 보존'
  );
  reset role;
end;
$verify$;

do $finish$
begin
  raise exception 'SAJU_CHAT_PASS_ORDERS_PREFLIGHT_OK';
end;
$finish$;
