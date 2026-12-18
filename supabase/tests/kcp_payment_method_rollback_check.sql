-- 사전 검사 통과 후, 아직 마이그레이션을 적용하지 않은 DB의 새 연결에서 실행한다.
-- 첫 오류에 중단한다(psql -X -v ON_ERROR_STOP=1). 성공도 마지막 예외로 모두 되돌린다.
-- 마지막 예외 후 연결을 닫거나, 같은 연결에서 다시 작업하기 전에 rollback을 실행한다.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '10s';

-- BEGIN EXACT MIGRATION
-- 결과지·상담권의 기존 무통장 및 카드 환불 스키마가 있어야 한다.
do $prerequisite$
begin
  if to_regprocedure('public.apply_saju_chat_full_refund(uuid,text,integer)') is null
    or to_regprocedure('public.apply_saju_chat_partial_refund(uuid,text,text,integer,integer)') is null
    or to_regprocedure('private.check_saju_chat_refund_payment_method()') is null
    or exists (
      select 1
      from (values
        (to_regclass('public.saju_orders'), 'saju_orders_payment_method_check'),
        (to_regclass('public.saju_orders'), 'saju_orders_deposit_payment_check'),
        (to_regclass('public.saju_chat_orders'), 'saju_chat_orders_payment_method_check'),
        (to_regclass('public.saju_chat_partial_refunds'), 'saju_chat_partial_refunds_payment_evidence_check')
      ) as required(relation_id, constraint_name)
      where not exists (
        select 1 from pg_catalog.pg_constraint
        where conrelid = required.relation_id
          and conname = required.constraint_name
          and contype = 'c' and convalidated
      )
    )
    or not exists (
      select 1 from pg_catalog.pg_trigger
      where tgrelid = to_regclass('public.saju_chat_partial_refunds')
        and tgname = 'saju_chat_refund_payment_method_check'
        and tgfoid = to_regprocedure('private.check_saju_chat_refund_payment_method()')
        and tgenabled in ('O', 'A')
    )
  then
    raise exception 'KCP_PAYMENT_METHOD_PREREQUISITE_FAILED';
  end if;

  if to_regclass('public.saju_orders_kcp_tno_uidx') is not null
    or to_regclass('public.saju_chat_orders_kcp_tno_uidx') is not null
    or exists (
      select 1 from pg_catalog.pg_attribute
      where attrelid in (to_regclass('public.saju_orders'), to_regclass('public.saju_chat_orders'))
        and attname in ('kcp_tno', 'kcp_approval_started_at')
        and not attisdropped
    )
  then
    raise exception 'KCP_PAYMENT_METHOD_ALREADY_EXISTS';
  end if;
end;
$prerequisite$;

-- 승인 시작 시각은 복귀 요청이 주문을 조건부로 맡을 때 사용한다.
-- payment_id의 기존 제약은 33자 KCP 상점 주문번호를 허용한다.
alter table public.saju_orders
  add column kcp_tno text,
  add column kcp_approval_started_at timestamptz,
  drop constraint saju_orders_payment_method_check,
  add constraint saju_orders_payment_method_check check (
    payment_method in ('portone_test', 'portone_live', 'bank_transfer', 'kcp_test', 'kcp_live')
    and (payment_method not in ('kcp_test', 'kcp_live') or payment_id is not null)
  ),
  add constraint saju_orders_kcp_tno_check check (
    case
      when payment_method in ('kcp_test', 'kcp_live') and payment_status in ('paid', 'refunded') then
        kcp_tno is not null and char_length(kcp_tno) between 1 and 200 and kcp_tno ~ '[^[:space:]]'
      else kcp_tno is null
    end
  );

alter table public.saju_chat_orders
  add column kcp_tno text,
  add column kcp_approval_started_at timestamptz,
  drop constraint saju_chat_orders_payment_method_check,
  add constraint saju_chat_orders_payment_method_check check (
    (payment_method in ('portone_test', 'portone_live') and payment_id is not null)
    or (
      payment_method = 'bank_transfer' and payment_id is null
      and depositor_name is not null and depositor_name ~ '[^[:space:]]'
      and deposit_due_at is not null and character_key is not null
      and (deposit_confirmed_by is not null) = (payment_status in ('paid', 'refunded'))
    )
    or (
      payment_method in ('kcp_test', 'kcp_live') and payment_id is not null
      and depositor_name is null and deposit_due_at is null and deposit_confirmed_by is null
    )
  ),
  add constraint saju_chat_orders_kcp_tno_check check (
    case
      when payment_method in ('kcp_test', 'kcp_live') and payment_status in ('paid', 'refunded') then
        kcp_tno is not null and char_length(kcp_tno) between 1 and 200 and kcp_tno ~ '[^[:space:]]'
      else kcp_tno is null
    end
  );

create unique index saju_orders_kcp_tno_uidx
on public.saju_orders (kcp_tno) where kcp_tno is not null;

create unique index saju_chat_orders_kcp_tno_uidx
on public.saju_chat_orders (kcp_tno) where kcp_tno is not null;

-- 열 이름은 기존 호출에 맞춰 두고, KCP 부분 취소 영수증도 저장한다.
create or replace function private.check_saju_chat_refund_payment_method()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  order_method text;
begin
  -- 환불 기록을 직접 쓰는 경우에도 주문의 결제 수단 변경과 겹치지 않게 한다.
  select payment_method into order_method
  from public.saju_chat_orders
  where id = new.order_id
  for share nowait;

  if (order_method is distinct from 'bank_transfer'
      and (new.refund_kind = 'full' or new.bank_refund_reference is not null))
    or (new.portone_cancellation_id is not null
      and (order_method is null or order_method not in ('portone_test', 'kcp_test', 'kcp_live')))
  then
    raise check_violation using
      message = 'SAJU_CHAT_REFUND_PAYMENT_METHOD_MISMATCH',
      constraint = 'saju_chat_refund_payment_method_check';
  end if;

  return new;
end;
$$;

create or replace function public.apply_saju_chat_partial_refund(
  p_refund_id uuid,
  p_payment_id text,
  p_cancellation_id text,
  p_cancelled_amount integer,
  p_cancelled_total integer
)
returns public.saju_chat_partial_refunds
language plpgsql
security invoker
set search_path = ''
as $$
declare
  chat_order public.saju_chat_orders%rowtype;
  refund public.saju_chat_partial_refunds%rowtype;
begin
  select * into chat_order
  from public.saju_chat_orders
  where id = (
    select order_id from public.saju_chat_partial_refunds where id = p_refund_id
  )
  for no key update;

  if not found then
    raise exception 'PARTIAL_REFUND_INVALID_STATE';
  end if;

  select * into refund
  from public.saju_chat_partial_refunds
  where id = p_refund_id and order_id = chat_order.id;

  if not found or refund.refund_kind <> 'partial'
    or refund.expected_amount is null or refund.voided_at is not null
  then
    raise exception 'PARTIAL_REFUND_INVALID_STATE';
  end if;

  if chat_order.payment_method not in ('portone_test', 'kcp_test', 'kcp_live')
    or chat_order.payment_id is distinct from p_payment_id
    or p_cancellation_id is null or p_cancellation_id !~ '[^[:space:]]'
    or refund.expected_amount is distinct from p_cancelled_amount
    or refund.expected_amount is distinct from p_cancelled_total
    or (refund.applied_at is not null and refund.portone_cancellation_id is distinct from p_cancellation_id)
  then
    raise exception 'PARTIAL_REFUND_PAYMENT_MISMATCH';
  end if;

  if refund.applied_at is not null then
    return refund;
  end if;

  perform id
  from public.saju_chat_passes
  where order_id = chat_order.id and payment_status = 'refund_pending'
    and payment_id = chat_order.payment_id and amount = chat_order.amount
  for no key update nowait;

  if not found or chat_order.payment_status <> 'paid' then
    raise exception 'PARTIAL_REFUND_INVALID_STATE';
  end if;

  begin
    update public.saju_chat_partial_refunds
    set applied_at = pg_catalog.now(), portone_cancellation_id = p_cancellation_id
    where id = refund.id
    returning * into refund;
  exception when unique_violation then
    raise exception 'PARTIAL_REFUND_PAYMENT_MISMATCH';
  end;

  update public.saju_chat_passes
  set payment_status = 'partially_refunded'
  where order_id = chat_order.id;

  return refund;
end;
$$;

create or replace function public.apply_saju_chat_full_refund(
  p_order_id uuid,
  p_payment_id text,
  p_refunded_amount integer
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  chat_order public.saju_chat_orders%rowtype;
  issued_pass public.saju_chat_passes%rowtype;
begin
  -- 발급 함수와 같은 주문 잠금을 잡은 뒤 연결된 상담권을 찾는다.
  select * into chat_order
  from public.saju_chat_orders
  where id = p_order_id
  for no key update;

  if not found then
    raise exception 'SAJU_CHAT_ORDER_NOT_FOUND';
  end if;

  if chat_order.payment_method not in ('portone_test', 'kcp_test', 'kcp_live')
    or chat_order.payment_id is distinct from p_payment_id
    or chat_order.amount is distinct from p_refunded_amount
  then
    raise exception 'SAJU_CHAT_REFUND_PAYMENT_MISMATCH';
  end if;

  if chat_order.payment_status not in ('paid', 'refunded') then
    raise exception 'SAJU_CHAT_ORDER_NOT_PAID';
  end if;

  -- 보관 기간 정리가 상담권을 먼저 잠글 수 있다. 잠금이 겹치면 55P03으로 중단해 재시도한다.
  select * into issued_pass
  from public.saju_chat_passes
  where order_id = chat_order.id
  for no key update nowait;

  if found then
    -- 허용 상태를 두 가지로 유지해 부분 환불 대기와 완료를 모두 차단한다.
    if issued_pass.payment_id is distinct from chat_order.payment_id
      or issued_pass.amount is distinct from chat_order.amount
      or issued_pass.payment_status not in ('paid', 'refunded')
    then
      raise exception 'SAJU_CHAT_REFUND_PASS_MISMATCH';
    end if;

    update public.saju_chat_passes
    set payment_status = 'refunded'
    where id = issued_pass.id and payment_status = 'paid';
  end if;

  -- 미발급 주문에도 환불을 남겨 이후 발급을 막는다.
  update public.saju_chat_orders
  set payment_status = 'refunded'
  where id = chat_order.id and payment_status = 'paid';
end;
$$;

revoke all on function
  private.check_saju_chat_refund_payment_method(),
  public.apply_saju_chat_full_refund(uuid, text, integer),
  public.apply_saju_chat_partial_refund(uuid, text, text, integer, integer)
from public, anon, authenticated, service_role;

grant execute on function
  private.check_saju_chat_refund_payment_method(),
  public.apply_saju_chat_full_refund(uuid, text, integer),
  public.apply_saju_chat_partial_refund(uuid, text, text, integer, integer)
to service_role;
-- END EXACT MIGRATION

create function pg_temp.kcp_test_insert_order(
  p_table_name text,
  p_member_id uuid,
  p_method text,
  p_status text,
  p_tno text
)
returns uuid
language plpgsql
as $$
declare
  order_id uuid := gen_random_uuid();
  is_bank boolean := p_method = 'bank_transfer';
  is_settled boolean := p_status in ('paid', 'refunded');
  shop_id text := replace(order_id::text, '-', '');
  paid_on timestamptz := case when is_settled then now() end;
begin
  if p_table_name = 'saju_orders' then
    insert into public.saju_orders (
      id, request_key, product_id, product_name, amount, customer_name, customer_phone,
      gender, birth_input, chart, chart_version, consent_at, consent_version,
      payment_method, payment_status, payment_id, kcp_tno, paid_at, expires_at,
      depositor_name, deposit_due_at, deposit_confirmed_by
    ) values (
      order_id, gen_random_uuid(), (select id from public.saju_products where slug = 'newyear'),
      '검수 상품', 39800, '검수용', '010-0000-0000',
      'female', '{}', '{}', 'test', now(), 'test',
      p_method, p_status, case when not is_bank then 'r' || shop_id end, p_tno, paid_on,
      paid_on + interval '1 year',
      case when is_bank then '검수용' end, case when is_bank then now() + interval '1 hour' end,
      case when is_bank and is_settled then p_member_id end
    );
  else
    insert into public.saju_chat_orders (
      id, user_id, request_key, amount, currency, payment_method, payment_status,
      payment_id, kcp_tno, paid_at, depositor_name, deposit_due_at, character_key, deposit_confirmed_by
    ) values (
      order_id, p_member_id, gen_random_uuid(), 9900, 'KRW', p_method, p_status,
      case when not is_bank then 'c' || shop_id end, p_tno, paid_on,
      case when is_bank then '검수용' end, case when is_bank then now() + interval '1 hour' end,
      case when is_bank then 'mago' end, case when is_bank and is_settled then p_member_id end
    );
  end if;
  return order_id;
end;
$$;

do $verify$
declare
  member_id uuid := gen_random_uuid();
  table_name text;
  method text;
  duplicate_tno text := '검수-' || gen_random_uuid();
  sample record;
  rejected_constraint text;
  full_order_id uuid;
  partial_order_id uuid;
  refund_id uuid;
  shop_id text;
  receipt text;
  refund public.saju_chat_partial_refunds%rowtype;
begin
  insert into auth.users (id) values (member_id);
  set local role service_role;

  foreach table_name in array array['saju_orders', 'saju_chat_orders'] loop
    foreach method in array array['portone_test', 'portone_live', 'bank_transfer', 'kcp_test', 'kcp_live'] loop
      perform pg_temp.kcp_test_insert_order(table_name, member_id, method, 'pending', null);
    end loop;
    perform pg_temp.kcp_test_insert_order(table_name, member_id, 'kcp_live', 'cancelled', null);
    perform pg_temp.kcp_test_insert_order(table_name, member_id, 'kcp_test', 'paid', duplicate_tno);
    perform pg_temp.kcp_test_insert_order(
      table_name, member_id, 'kcp_live', 'refunded', '검수-' || gen_random_uuid()
    );

    for sample in
      select * from (values
        ('kcp_test', 'paid', null, '_kcp_tno_check'),
        ('kcp_live', 'refunded', null, '_kcp_tno_check'),
        ('kcp_live', 'paid', E' \t', '_kcp_tno_check'),
        ('kcp_test', 'paid', repeat('a', 201), '_kcp_tno_check'),
        ('kcp_test', 'pending', '검수', '_kcp_tno_check'),
        ('kcp_live', 'cancelled', '검수', '_kcp_tno_check'),
        ('bank_transfer', 'pending', '검수', '_kcp_tno_check'),
        ('kcp_live', 'paid', duplicate_tno, '_kcp_tno_uidx')
      ) as cases(payment_method, payment_status, tno, constraint_suffix)
    loop
      begin
        perform pg_temp.kcp_test_insert_order(
          table_name, member_id, sample.payment_method, sample.payment_status, sample.tno
        );
        raise exception 'KCP_PAYMENT_METHOD_UNEXPECTED_INSERT: % % %',
          table_name, sample.payment_method, sample.payment_status;
      exception when check_violation or unique_violation then
        get stacked diagnostics rejected_constraint = constraint_name;
        if rejected_constraint is distinct from (table_name || sample.constraint_suffix) then
          raise;
        end if;
      end;
    end loop;
  end loop;

  foreach method in array array['portone_test', 'kcp_test', 'kcp_live'] loop
    full_order_id := pg_temp.kcp_test_insert_order(
      'saju_chat_orders', member_id, method, 'paid',
      case when method <> 'portone_test' then '검수-' || gen_random_uuid() end
    );
    perform public.issue_saju_chat_pass(full_order_id);
    shop_id := 'c' || replace(full_order_id::text, '-', '');
    perform public.apply_saju_chat_full_refund(full_order_id, shop_id, 9900);
    perform public.apply_saju_chat_full_refund(full_order_id, shop_id, 9900);
    if not exists (
      select 1 from public.saju_chat_orders as orders
      join public.saju_chat_passes as passes on passes.order_id = orders.id
      where orders.id = full_order_id and orders.payment_status = 'refunded'
        and passes.payment_status = 'refunded' and passes.payment_id = shop_id
    ) then
      raise exception 'KCP_PAYMENT_METHOD_FULL_REFUND_FAILED: %', method;
    end if;

    partial_order_id := pg_temp.kcp_test_insert_order(
      'saju_chat_orders', member_id, method, 'paid',
      case when method <> 'portone_test' then '검수-' || gen_random_uuid() end
    );
    perform public.issue_saju_chat_pass(partial_order_id);
    update public.saju_chat_passes set questions_used = 3 where order_id = partial_order_id;
    refund_id := gen_random_uuid();
    refund := public.prepare_saju_chat_partial_refund(
      partial_order_id, refund_id, member_id, now(), '검수용'
    );
    if refund.expected_amount is distinct from 6930 then
      raise exception 'KCP_PAYMENT_METHOD_PREPARE_REFUND_FAILED: %', method;
    end if;

    shop_id := 'c' || replace(partial_order_id::text, '-', '');
    receipt := '검수-취소-' || gen_random_uuid();
    refund := public.apply_saju_chat_partial_refund(refund_id, shop_id, receipt, 6930, 6930);
    if refund.applied_at is null or refund.portone_cancellation_id is distinct from receipt
      or refund.bank_refund_reference is not null or not exists (
        select 1 from public.saju_chat_passes
        where order_id = partial_order_id and payment_status = 'partially_refunded'
      )
    then
      raise exception 'KCP_PAYMENT_METHOD_PARTIAL_REFUND_FAILED: %', method;
    end if;
  end loop;

  raise exception 'KCP_PAYMENT_METHOD_ROLLBACK_OK';
end;
$verify$;
