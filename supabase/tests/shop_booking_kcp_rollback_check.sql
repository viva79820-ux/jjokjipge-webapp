-- 사전 검사 통과 후, 아직 마이그레이션을 적용하지 않은 DB의 새 연결에서 실행한다.
-- 첫 오류에 중단한다(psql -X -v ON_ERROR_STOP=1). 성공도 마지막 예외로 모두 되돌린다.
-- 마지막 예외 후 연결을 닫거나, 같은 연결에서 다시 작업하기 전에 rollback을 실행한다.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '10s';

-- BEGIN EXACT MIGRATION
-- 기존 주문은 무통장으로 읽히고, 기존 예약의 card 수단과 시간 겹침 제약은 유지한다.
alter table public.orders
  add column payment_method text not null default 'bank_transfer',
  add column kcp_order_no text,
  add column kcp_tno text,
  add column kcp_approval_started_at timestamptz,
  add column kcp_refunded_amount numeric not null default 0,
  add column kcp_cancel_receipt text,
  add constraint orders_payment_method_check
    check (payment_method in ('bank_transfer', 'kcp_test', 'kcp_live')),
  add constraint orders_kcp_fields_check check (
    case when payment_method in ('kcp_test', 'kcp_live') then
      kcp_order_no is not null and kcp_order_no = 's' || replace(id::text, '-', '')
    else
      kcp_order_no is null and kcp_approval_started_at is null
    end
  ),
  add constraint orders_kcp_tno_check check (
    case when payment_method in ('kcp_test', 'kcp_live') and (
      status in ('payment_confirmed', 'shipping', 'completed')
      or (status = 'cancelled' and payment_confirmed_at is not null)
    ) then
      kcp_tno is not null and char_length(kcp_tno) between 1 and 200
      and kcp_tno ~ '[^[:space:]]'
    else kcp_tno is null end
  ),
  add constraint orders_kcp_refund_check check (
    case
      when payment_method in ('kcp_test', 'kcp_live') and status = 'cancelled' then
        kcp_cancel_receipt is null and (
          kcp_refunded_amount = total
          or (payment_confirmed_at is null and kcp_refunded_amount = 0)
        )
      when kcp_refunded_amount = 0 then kcp_cancel_receipt is null
      else
        payment_method in ('kcp_test', 'kcp_live')
        and status in ('payment_confirmed', 'shipping', 'completed')
        and kcp_refunded_amount > 0 and kcp_refunded_amount < total
        and kcp_refunded_amount = trunc(kcp_refunded_amount)
        and kcp_cancel_receipt is not null and kcp_cancel_receipt ~ '[^[:space:]]'
    end
  );

-- 관리자의 무통장 취소와 배송 처리는 유지하고, 카드 취소는 전용 RPC만 통과시킨다.
alter policy orders_update_status_admin on public.orders
  with check (
    (select private.is_admin())
    and (payment_method = 'bank_transfer' or status <> 'cancelled')
  );

do $prerequisite$
declare
  v_check name;
begin
  -- 테이블 권한이 달라진 환경에서 카드 UPDATE 우회 경로를 남기지 않는다.
  if has_any_column_privilege('service_role', 'public.orders', 'INSERT, UPDATE') then
    raise exception 'SHOP_BOOKING_KCP_ORDERS_WRITE_GRANT';
  end if;

  select c.conname into strict v_check
  from pg_catalog.pg_constraint c
  join pg_catalog.pg_attribute a on a.attrelid = c.conrelid
  where c.conrelid = 'public.reservations'::regclass
    and c.contype = 'c' and c.convalidated
    and a.attname = 'payment_method' and not a.attisdropped
    and c.conkey = array[a.attnum];

  execute format('alter table public.reservations drop constraint %I', v_check);
end;
$prerequisite$;

alter table public.reservations
  add column kcp_order_no text,
  add column kcp_tno text,
  add column kcp_approval_started_at timestamptz,
  add column kcp_refunded_amount integer not null default 0,
  add column kcp_cancel_receipt text,
  add column kcp_hold_until timestamptz,
  add constraint reservations_payment_method_check
    check (payment_method in ('bank_transfer', 'card', 'kcp_test', 'kcp_live')),
  add constraint reservations_kcp_fields_check check (
    case when payment_method in ('kcp_test', 'kcp_live') then
      kcp_order_no is not null and kcp_order_no = 'b' || replace(id::text, '-', '')
      and price > 0
    else
      kcp_order_no is null and kcp_approval_started_at is null
    end
  ),
  add constraint reservations_kcp_tno_check check (
    case when payment_method in ('kcp_test', 'kcp_live') and (
      status in ('confirmed', 'completed')
      or (status = 'cancelled' and confirmed_at is not null)
    ) then
      kcp_tno is not null and char_length(kcp_tno) between 1 and 200
      and kcp_tno ~ '[^[:space:]]'
    else kcp_tno is null end
  ),
  add constraint reservations_kcp_hold_check check (
    case when payment_method in ('kcp_test', 'kcp_live') and status = 'pending_payment' then
      kcp_hold_until is not null and kcp_hold_until > created_at and depositor_name is null
    else kcp_hold_until is null end
  ),
  add constraint reservations_kcp_refund_check check (
    case
      when payment_method in ('kcp_test', 'kcp_live') and status = 'cancelled' then
        kcp_cancel_receipt is null and (
          kcp_refunded_amount = price or (confirmed_at is null and kcp_refunded_amount = 0)
        )
      when kcp_refunded_amount = 0 then kcp_cancel_receipt is null
      else
        payment_method in ('kcp_test', 'kcp_live')
        and status in ('confirmed', 'completed')
        and kcp_refunded_amount > 0 and kcp_refunded_amount < price
        and kcp_cancel_receipt is not null and kcp_cancel_receipt ~ '[^[:space:]]'
    end
  );

create unique index orders_kcp_order_no_uidx on public.orders (kcp_order_no)
  where kcp_order_no is not null;
create unique index orders_kcp_tno_uidx on public.orders (kcp_tno)
  where kcp_tno is not null;
create unique index reservations_kcp_order_no_uidx on public.reservations (kcp_order_no)
  where kcp_order_no is not null;
create unique index reservations_kcp_tno_uidx on public.reservations (kcp_tno)
  where kcp_tno is not null;

-- 새 행만 카드로 지정한다. 같은 요청 키로 수단이나 주문 종류를 바꿀 수 없다.
create function private.set_shop_kcp_order(
  p_request_key uuid, p_payment_method text, p_replayed boolean, p_requires_shipping boolean
)
returns public.orders
language plpgsql
set search_path = ''
as $$
declare
  v_order public.orders;
begin
  if p_payment_method is null or p_payment_method not in ('kcp_test', 'kcp_live') then
    raise exception 'SHOP_KCP_PAYMENT_METHOD_INVALID';
  end if;

  if p_replayed then
    select o.* into strict v_order from public.orders o where o.request_key = p_request_key;
  else
    update public.orders o
    set payment_method = p_payment_method,
        kcp_order_no = 's' || replace(o.id::text, '-', '')
    where o.request_key = p_request_key and o.requires_shipping = p_requires_shipping
    returning o.* into v_order;
    if not found then
      raise exception 'SHOP_KCP_ORDER_SHIPPING_MISMATCH';
    end if;
  end if;

  if v_order.payment_method <> p_payment_method
    or v_order.requires_shipping <> p_requires_shipping then
    raise exception 'ORDER_IDEMPOTENCY_CONFLICT';
  end if;
  return v_order;
end;
$$;

create function public.create_shop_kcp_order(
  p_request_key uuid, p_user_id uuid, p_customer_name text, p_customer_phone text,
  p_customer_email text, p_postal_code text, p_address_line1 text, p_address_line2 text,
  p_shipping_fee numeric, p_items jsonb, p_payment_method text
)
returns table (
  order_id uuid, order_number text, kcp_order_no text,
  total_amount numeric, order_status text, replayed boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_replayed boolean;
  v_order public.orders;
begin
  select created.replayed into strict v_replayed
  from private.create_shop_order(
    p_request_key, p_user_id, p_customer_name, p_customer_phone, p_customer_email,
    p_postal_code, p_address_line1, p_address_line2, p_shipping_fee, p_items
  ) created;

  v_order := private.set_shop_kcp_order(p_request_key, p_payment_method, v_replayed, true);
  return query select v_order.id, v_order.order_no, v_order.kcp_order_no,
    v_order.total, v_order.status, v_replayed;
end;
$$;

create function public.create_shop_kcp_consult_order(
  p_request_key uuid, p_user_id uuid, p_customer_name text, p_customer_phone text,
  p_customer_email text, p_postal_code text, p_address_line1 text, p_address_line2 text,
  p_shipping_fee numeric, p_items jsonb, p_birth_date text, p_calendar text,
  p_birth_time time, p_gender text, p_question text, p_payment_method text
)
returns table (
  order_id uuid, order_number text, kcp_order_no text,
  total_amount numeric, order_status text, replayed boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_replayed boolean;
  v_order public.orders;
begin
  select created.replayed into strict v_replayed
  from private.create_shop_consult_order(
    p_request_key, p_user_id, p_customer_name, p_customer_phone, p_customer_email,
    p_postal_code, p_address_line1, p_address_line2, p_shipping_fee, p_items,
    p_birth_date, p_calendar, p_birth_time, p_gender, p_question
  ) created;

  v_order := private.set_shop_kcp_order(p_request_key, p_payment_method, v_replayed, false);
  return query select v_order.id, v_order.order_no, v_order.kcp_order_no,
    v_order.total, v_order.status, v_replayed;
end;
$$;

-- 기존 무통장 RPC의 인자·반환값·상품 검사는 그대로 두고 카드 행 재사용만 거절한다.
create or replace function public.create_shop_order(
  p_request_key uuid, p_user_id uuid, p_customer_name text, p_customer_phone text,
  p_customer_email text, p_postal_code text, p_address_line1 text, p_address_line2 text,
  p_shipping_fee numeric, p_items jsonb
)
returns table (
  order_number text, subtotal_amount numeric, shipping_fee_amount numeric,
  total_amount numeric, order_status text, replayed boolean
)
language plpgsql
security invoker
set search_path = ''
as $$
begin
  return query select * from private.create_shop_order(
    p_request_key, p_user_id, p_customer_name, p_customer_phone, p_customer_email,
    p_postal_code, p_address_line1, p_address_line2, p_shipping_fee, p_items
  );
  if exists (
    select 1 from public.orders o where o.request_key = p_request_key
      and o.payment_method <> 'bank_transfer'
  ) then
    raise exception 'ORDER_IDEMPOTENCY_CONFLICT';
  end if;
end;
$$;

create or replace function public.create_shop_consult_order(
  p_request_key uuid, p_user_id uuid, p_customer_name text, p_customer_phone text,
  p_customer_email text, p_postal_code text, p_address_line1 text, p_address_line2 text,
  p_shipping_fee numeric, p_items jsonb, p_birth_date text, p_calendar text,
  p_birth_time time, p_gender text, p_question text
)
returns table (
  order_number text, subtotal_amount numeric, shipping_fee_amount numeric,
  total_amount numeric, order_status text, replayed boolean
)
language plpgsql
security invoker
set search_path = ''
as $$
begin
  return query select * from private.create_shop_consult_order(
    p_request_key, p_user_id, p_customer_name, p_customer_phone, p_customer_email,
    p_postal_code, p_address_line1, p_address_line2, p_shipping_fee, p_items,
    p_birth_date, p_calendar, p_birth_time, p_gender, p_question
  );
  if exists (
    select 1 from public.orders o where o.request_key = p_request_key
      and o.payment_method <> 'bank_transfer'
  ) then
    raise exception 'ORDER_IDEMPOTENCY_CONFLICT';
  end if;
end;
$$;

create function public.claim_shop_kcp_approval(p_order_no text, p_payment_method text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.orders
  set kcp_approval_started_at = clock_timestamp()
  where kcp_order_no = p_order_no and payment_method = p_payment_method
    and status = 'pending_payment' and kcp_approval_started_at is null;
  return found;
end;
$$;

create function public.confirm_shop_kcp_payment(
  p_order_no text, p_payment_method text, p_tno text, p_amount numeric
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
begin
  if p_tno is null or char_length(p_tno) not between 1 and 200
    or p_tno !~ '[^[:space:]]' then
    return 'rejected';
  end if;

  select o.* into v_order
  from public.orders o
  where o.kcp_order_no = p_order_no and o.payment_method = p_payment_method
    and o.total = p_amount
  for update;
  if not found then return 'rejected'; end if;

  if v_order.status in ('payment_confirmed', 'shipping', 'completed')
    and v_order.kcp_tno = p_tno then
    return 'replayed';
  end if;
  if v_order.status <> 'pending_payment' then return 'rejected'; end if;

  update public.orders
  set status = 'payment_confirmed', kcp_tno = p_tno
  where id = v_order.id;
  return 'confirmed';
end;
$$;

create function public.abandon_shop_kcp_order(p_order_no text, p_payment_method text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.orders
  set status = 'cancelled'
  where kcp_order_no = p_order_no and payment_method = p_payment_method
    and status = 'pending_payment' and kcp_tno is null;
  return found;
end;
$$;

-- KCP 취소가 끝난 뒤 호출한다. 이전 누적액과 비교해 같은 환불을 두 번 더하지 않는다.
create function public.record_shop_kcp_refund(
  p_order_no text, p_payment_method text, p_tno text,
  p_expected_refunded_amount numeric, p_refund_amount numeric, p_cancel_receipt text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_refunded numeric := p_expected_refunded_amount + p_refund_amount;
begin
  if p_tno is null or p_expected_refunded_amount is null or p_refund_amount is null
    or p_expected_refunded_amount < 0 or p_refund_amount <= 0
    or p_expected_refunded_amount <> trunc(p_expected_refunded_amount)
    or p_refund_amount <> trunc(p_refund_amount) then
    return false;
  end if;

  select o.* into v_order from public.orders o
  where o.kcp_order_no = p_order_no and o.payment_method = p_payment_method
  for update;
  if not found or v_refunded > v_order.total then return false; end if;

  if v_order.status not in ('payment_confirmed', 'shipping')
    or v_order.kcp_tno is distinct from p_tno
    or v_order.kcp_refunded_amount <> p_expected_refunded_amount then
    return false;
  end if;

  if v_refunded = v_order.total then
    if p_cancel_receipt is not null then return false; end if;
    update public.orders
    set status = 'cancelled',
        kcp_refunded_amount = v_refunded, kcp_cancel_receipt = null
    where id = v_order.id;
  else
    if v_order.status <> 'payment_confirmed'
      or p_cancel_receipt is null or p_cancel_receipt !~ '[^[:space:]]'
      or v_order.kcp_cancel_receipt is not distinct from p_cancel_receipt then
      return false;
    end if;
    update public.orders
    set kcp_refunded_amount = v_refunded, kcp_cancel_receipt = p_cancel_receipt
    where id = v_order.id;
  end if;
  return true;
end;
$$;

revoke all on function private.set_shop_kcp_order(uuid, text, boolean, boolean)
  from public, anon, authenticated, service_role;

revoke all on function
  public.create_shop_kcp_order(uuid, uuid, text, text, text, text, text, text, numeric, jsonb, text),
  public.create_shop_kcp_consult_order(uuid, uuid, text, text, text, text, text, text, numeric, jsonb, text, text, time, text, text, text),
  public.claim_shop_kcp_approval(text, text),
  public.confirm_shop_kcp_payment(text, text, text, numeric),
  public.abandon_shop_kcp_order(text, text),
  public.record_shop_kcp_refund(text, text, text, numeric, numeric, text)
from public, anon, authenticated, service_role;

grant execute on function
  public.create_shop_kcp_order(uuid, uuid, text, text, text, text, text, text, numeric, jsonb, text),
  public.create_shop_kcp_consult_order(uuid, uuid, text, text, text, text, text, text, numeric, jsonb, text, text, time, text, text, text),
  public.claim_shop_kcp_approval(text, text),
  public.confirm_shop_kcp_payment(text, text, text, numeric),
  public.abandon_shop_kcp_order(text, text),
  public.record_shop_kcp_refund(text, text, text, numeric, numeric, text)
to service_role;
-- END EXACT MIGRATION

do $checks$
declare
  v_shipping uuid := gen_random_uuid();
  v_consult uuid := gen_random_uuid();
  v_bank_key uuid := gen_random_uuid();
  v_shop_key uuid := gen_random_uuid();
  v_consult_key uuid := gen_random_uuid();
  v_shipping_items jsonb := jsonb_build_array(jsonb_build_object('product_id', v_shipping, 'quantity', 2));
  v_consult_items jsonb := jsonb_build_array(jsonb_build_object('product_id', v_consult, 'quantity', 1));
  v_bank record;
  v_shop record;
  v_shop_replay record;
  v_consult_order record;
  v_counselor uuid := gen_random_uuid();
  v_product uuid := gen_random_uuid();
  v_bank_booking uuid;
  v_legacy_booking uuid;
  v_hold uuid := gen_random_uuid();
  v_next_hold uuid := gen_random_uuid();
  v_start timestamptz := now() + interval '10 days';
  v_hold_until timestamptz := now() + interval '30 minutes';
  v_shop_tno text := 'test-shop-' || gen_random_uuid()::text;
  v_booking_tno text := 'test-booking-' || gen_random_uuid()::text;
  v_admin uuid := gen_random_uuid();
  v_shop_no text;
  v_role text;
  v_rpc regprocedure;
begin
  insert into public.products (id, name, description, price, shipping_fee, is_published, requires_shipping)
  values (v_shipping, '[테스트] 배송', '롤백 검증', 12000, 3000, true, true),
         (v_consult, '[테스트] 타로', '롤백 검증', 20000, 0, true, false);

  if has_any_column_privilege('service_role', 'public.orders', 'INSERT, UPDATE')
    or not has_column_privilege('authenticated', 'public.orders', 'status', 'UPDATE')
    or not has_column_privilege('authenticated', 'public.orders', 'tracking_number', 'UPDATE')
    or has_column_privilege('authenticated', 'public.orders', 'kcp_tno', 'UPDATE') then
    raise exception 'SHOP_BOOKING_KCP_BAD_ORDER_GRANTS';
  end if;

  foreach v_rpc in array array[
    'public.create_shop_kcp_order(uuid,uuid,text,text,text,text,text,text,numeric,jsonb,text)'::regprocedure,
    'public.create_shop_kcp_consult_order(uuid,uuid,text,text,text,text,text,text,numeric,jsonb,text,text,time,text,text,text)'::regprocedure,
    'public.claim_shop_kcp_approval(text,text)'::regprocedure,
    'public.confirm_shop_kcp_payment(text,text,text,numeric)'::regprocedure,
    'public.abandon_shop_kcp_order(text,text)'::regprocedure,
    'public.record_shop_kcp_refund(text,text,text,numeric,numeric,text)'::regprocedure
  ] loop
    if not has_function_privilege('service_role', v_rpc, 'EXECUTE')
      or has_function_privilege('anon', v_rpc, 'EXECUTE')
      or has_function_privilege('authenticated', v_rpc, 'EXECUTE')
      or not (select prosecdef from pg_catalog.pg_proc where oid = v_rpc) then
      raise exception 'SHOP_BOOKING_KCP_BAD_RPC_GRANTS: %', v_rpc;
    end if;
  end loop;

  set local role service_role;
  select * into strict v_bank from public.create_shop_order(
    v_bank_key, null, '[테스트] 주문', '010-0000-0000', 'shop@example.invalid',
    '12345', '테스트 주소', null, 0, v_shipping_items
  );
  select * into strict v_shop from public.create_shop_kcp_order(
    v_shop_key, null, '[테스트] 주문', '010-0000-0000', 'shop@example.invalid',
    '12345', '테스트 주소', null, 1, v_shipping_items, 'kcp_test'
  );
  select * into strict v_shop_replay from public.create_shop_kcp_order(
    v_shop_key, null, '[테스트] 주문', '010-0000-0000', 'shop@example.invalid',
    '12345', '테스트 주소', null, 0, v_shipping_items, 'kcp_test'
  );
  select * into strict v_consult_order from public.create_shop_kcp_consult_order(
    v_consult_key, null, '[테스트] 주문', '010-0000-0000', 'shop@example.invalid',
    null, null, null, 0, v_consult_items,
    '2000-01-01', 'solar', null, 'female', '[테스트] 질문', 'kcp_live'
  );
  if v_bank.total_amount <> 27000 or v_shop.total_amount <> 27000
    or v_shop.order_status <> 'pending_payment'
    or v_shop.replayed or not v_shop_replay.replayed
    or v_shop_replay.order_id <> v_shop.order_id
    or v_shop.kcp_order_no is distinct from 's' || replace(v_shop.order_id::text, '-', '')
    or v_consult_order.total_amount <> 20000 or v_consult_order.order_status <> 'pending_payment' then
    raise exception 'SHOP_BOOKING_KCP_CREATE_FAILED';
  end if;
  v_shop_no := v_shop.kcp_order_no;

  begin
    perform public.create_shop_order(
      v_shop_key, null, '[테스트] 주문', '010-0000-0000', 'shop@example.invalid',
      '12345', '테스트 주소', null, 0, v_shipping_items
    );
    raise exception '카드 주문에 무통장 계좌를 안내할 수 없음';
  exception when raise_exception then
    if sqlerrm <> 'ORDER_IDEMPOTENCY_CONFLICT' then raise; end if;
  end;
  begin
    perform public.create_shop_kcp_order(
      v_bank_key, null, '[테스트] 주문', '010-0000-0000', 'shop@example.invalid',
      '12345', '테스트 주소', null, 0, v_shipping_items, 'kcp_test'
    );
    raise exception '무통장 주문을 카드로 바꿀 수 없음';
  exception when raise_exception then
    if sqlerrm <> 'ORDER_IDEMPOTENCY_CONFLICT' then raise; end if;
  end;
  begin
    update public.orders set status = 'cancelled' where id = v_shop.order_id;
    raise exception '서비스 롤이 주문을 직접 UPDATE할 수 없음';
  exception when insufficient_privilege then null;
  end;
  reset role;

  if not exists (
    select 1 from public.orders where request_key = v_bank_key
      and payment_method = 'bank_transfer' and kcp_order_no is null and kcp_tno is null
  ) or not exists (
    select 1 from public.orders where id = v_shop.order_id
      and status = 'pending_payment' and payment_method = 'kcp_test' and kcp_tno is null
  ) or not exists (
    select 1 from public.orders o join public.order_consult_requests r on r.order_id = o.id
    where o.id = v_consult_order.order_id and not o.requires_shipping
      and o.payment_method = 'kcp_live' and o.kcp_order_no = v_consult_order.kcp_order_no
      and char_length(o.kcp_order_no) = 33 and o.kcp_tno is null
  ) then
    raise exception 'SHOP_BOOKING_KCP_CREATE_STORAGE_FAILED';
  end if;

  begin
    update public.orders set kcp_tno = v_shop_tno where request_key = v_bank_key;
    raise exception '무통장 주문에는 거래번호를 쓸 수 없음';
  exception when check_violation then null;
  end;
  begin
    update public.orders set kcp_order_no = null where id = v_shop.order_id;
    raise exception '카드 대기 주문의 상점 번호는 필수';
  exception when check_violation then null;
  end;
  begin
    update public.orders set status = 'payment_confirmed' where id = v_shop.order_id;
    raise exception '카드 승인 주문의 거래번호는 필수';
  exception when check_violation then null;
  end;

  foreach v_role in array array['anon', 'authenticated'] loop
    execute format('set local role %I', v_role);
    begin
      perform public.claim_shop_kcp_approval(v_shop_no, 'kcp_test');
      raise exception '공개 역할의 카드 승인 선점 호출은 금지';
    exception when insufficient_privilege then null;
    end;
    reset role;
  end loop;

  insert into auth.users (id) values (v_admin);
  update public.profiles set role = 'admin' where id = v_admin;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update public.orders set status = 'payment_confirmed' where request_key = v_bank_key;
  if not found then raise exception '관리자 무통장 입금 확인 실패'; end if;
  begin
    update public.orders set status = 'cancelled' where id = v_shop.order_id;
    raise exception '관리자도 카드 대기를 직접 취소할 수 없음';
  exception when insufficient_privilege then null;
  end;
  reset role;

  set local role service_role;
  if public.claim_shop_kcp_approval(v_shop_no, 'kcp_live') then
    raise exception '다른 결제 환경으로 선점할 수 없음';
  end if;
  if not public.claim_shop_kcp_approval(v_shop_no, 'kcp_test') then
    raise exception '카드 대기 선점 실패';
  end if;
  if public.claim_shop_kcp_approval(v_shop_no, 'kcp_test') then
    raise exception '카드 대기를 다시 선점할 수 없음';
  end if;
  if public.confirm_shop_kcp_payment(v_shop_no, 'kcp_test', v_shop_tno, 1000) <> 'rejected'
    or public.confirm_shop_kcp_payment(v_shop_no, 'kcp_test', null, 27000) <> 'rejected' then
    raise exception '금액과 거래번호가 유효하지 않으면 승인 저장 불가';
  end if;
  if public.confirm_shop_kcp_payment(v_shop_no, 'kcp_test', v_shop_tno, 27000) <> 'confirmed' then
    raise exception '카드 승인 저장 실패';
  end if;
  if public.confirm_shop_kcp_payment(v_shop_no, 'kcp_test', v_shop_tno, 27000) <> 'replayed'
    or public.confirm_shop_kcp_payment(v_shop_no, 'kcp_test', 'different-tno', 27000) <> 'rejected'
    or public.abandon_shop_kcp_order(v_shop_no, 'kcp_test') then
    raise exception '이미 승인된 주문의 중복 처리 결과가 다름';
  end if;
  begin
    perform public.confirm_shop_kcp_payment(v_consult_order.kcp_order_no, 'kcp_live', v_shop_tno, 20000);
    raise exception '중복 주문 거래번호를 저장할 수 없음';
  exception when unique_violation then null;
  end;
  if not public.claim_shop_kcp_approval(v_consult_order.kcp_order_no, 'kcp_live') then
    raise exception '카드 상담 주문 선점 실패';
  end if;
  if not public.abandon_shop_kcp_order(v_consult_order.kcp_order_no, 'kcp_live') then
    raise exception '카드 상담 주문 대기 취소 실패';
  end if;
  if public.confirm_shop_kcp_payment(
      v_consult_order.kcp_order_no, 'kcp_live', 'late-approval', 20000
    ) <> 'rejected' then
    raise exception '취소된 카드 주문에는 승인을 저장할 수 없음';
  end if;
  if not exists (
    select 1 from public.orders where id = v_consult_order.order_id
      and status = 'cancelled' and payment_confirmed_at is null and kcp_tno is null
      and kcp_refunded_amount = 0
  ) then
    raise exception '결제 전 취소된 주문에는 거래번호가 없어야 함';
  end if;

  if public.record_shop_kcp_refund(v_shop_no, 'kcp_test', v_shop_tno, 0, 1000, null)
    or public.record_shop_kcp_refund(v_shop_no, 'kcp_test', v_shop_tno, 0, 27001, null) then
    raise exception '영수증 없는 부분 환불이나 잔액 초과는 저장 불가';
  end if;
  if not public.record_shop_kcp_refund(v_shop_no, 'kcp_test', v_shop_tno, 0, 1000, 'receipt-1') then
    raise exception '첫 부분 환불 저장 실패';
  end if;
  if public.record_shop_kcp_refund(v_shop_no, 'kcp_test', v_shop_tno, 0, 1000, 'receipt-1')
    or public.record_shop_kcp_refund(v_shop_no, 'kcp_test', v_shop_tno, 1000, 1000, 'receipt-1') then
    raise exception '중복 부분 환불은 저장 불가';
  end if;
  if not public.record_shop_kcp_refund(v_shop_no, 'kcp_test', v_shop_tno, 1000, 2000, 'receipt-2') then
    raise exception '두 번째 부분 환불 저장 실패';
  end if;
  if not exists (
    select 1 from public.orders where id = v_shop.order_id
      and status = 'payment_confirmed' and payment_confirmed_at is not null
      and kcp_tno = v_shop_tno and kcp_refunded_amount = 3000 and kcp_cancel_receipt = 'receipt-2'
  ) then
    raise exception 'SHOP_BOOKING_KCP_PARTIAL_REFUND_FAILED';
  end if;
  reset role;

  set local role authenticated;
  update public.orders set status = 'shipping', tracking_number = 'TEST-123' where id = v_shop.order_id;
  if not found then raise exception '관리자 배송 처리 실패'; end if;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '{}', true);

  set local role service_role;
  if public.record_shop_kcp_refund(v_shop_no, 'kcp_test', v_shop_tno, 3000, 1000, 'receipt-3') then
    raise exception '배송 중 주문에는 부분 환불을 저장할 수 없음';
  end if;
  if not public.record_shop_kcp_refund(v_shop_no, 'kcp_test', v_shop_tno, 3000, 24000, null) then
    raise exception '남은 잔액의 전액 환불 저장 실패';
  end if;
  if not exists (
    select 1 from public.orders where id = v_shop.order_id
      and status = 'cancelled' and cancelled_at is not null and kcp_order_no = v_shop_no
      and payment_confirmed_at is not null and kcp_tno = v_shop_tno
      and kcp_refunded_amount = 27000 and kcp_cancel_receipt is null
      and tracking_number = 'TEST-123'
  ) then
    raise exception 'SHOP_BOOKING_KCP_FULL_REFUND_FAILED';
  end if;
  reset role;

  begin
    update public.orders set kcp_tno = null where id = v_shop.order_id;
    raise exception '전액 환불된 카드 주문의 거래번호를 지울 수 없음';
  exception when check_violation then null;
  end;
  begin
    update public.orders set kcp_tno = 'unpaid-order-test-tno' where id = v_consult_order.order_id;
    raise exception '결제 전 취소된 주문에는 거래번호를 쓸 수 없음';
  exception when check_violation then null;
  end;

  insert into public.counselors (id, slug, name, field, fields)
  values (v_counselor, 'test-kcp-' || v_counselor::text, '[테스트] 상담사', 'saju', array['saju']);
  insert into public.consult_products (id, counselor_id, name, minutes, price)
  values (v_product, v_counselor, '[테스트] 예약', 30, 25000);

  set local role service_role;
  insert into public.reservations (
    counselor_id, product_id, product_name, minutes, price, starts_at, ends_at,
    customer_name, customer_phone, customer_email, payment_method, depositor_name
  ) values (
    v_counselor, v_product, '[테스트] 예약', 30, 25000,
    v_start - interval '1 hour', v_start - interval '30 minutes',
    '[테스트] 예약자', '010-0000-0000', 'booking@example.invalid', 'bank_transfer', '[테스트] 입금자'
  ) returning id into v_bank_booking;
  insert into public.reservations (
    counselor_id, product_id, product_name, minutes, price, starts_at, ends_at,
    customer_name, customer_phone, customer_email, payment_method, status
  ) values (
    v_counselor, v_product, '[테스트] 예약', 30, 25000,
    v_start - interval '2 hours', v_start - interval '90 minutes',
    '[테스트] 예약자', '010-0000-0000', 'booking@example.invalid', 'card', 'confirmed'
  ) returning id into v_legacy_booking;
  insert into public.reservations (
    id, counselor_id, product_id, product_name, minutes, price, starts_at, ends_at,
    customer_name, customer_phone, customer_email, payment_method, kcp_order_no, kcp_hold_until
  ) values (
    v_hold, v_counselor, v_product, '[테스트] 예약', 30, 25000, v_start, v_start + interval '30 minutes',
    '[테스트] 예약자', '010-0000-0000', 'booking@example.invalid',
    'kcp_test', 'b' || replace(v_hold::text, '-', ''), v_hold_until
  );
  if not exists (
    select 1 from public.reservations where id = v_bank_booking and payment_method = 'bank_transfer'
      and kcp_order_no is null and kcp_tno is null and kcp_hold_until is null
  ) or not exists (
    select 1 from public.reservations where id = v_legacy_booking and payment_method = 'card'
      and kcp_order_no is null and kcp_tno is null and kcp_hold_until is null
  ) or not exists (
    select 1 from public.reservations where id = v_hold and status = 'pending_payment'
      and char_length(kcp_order_no) = 33 and kcp_tno is null and kcp_hold_until = v_hold_until
  ) then
    raise exception 'SHOP_BOOKING_KCP_RESERVATION_CREATE_FAILED';
  end if;
  begin
    update public.reservations set kcp_tno = v_booking_tno where id = v_bank_booking;
    raise exception '무통장 예약에는 거래번호를 쓸 수 없음';
  exception when check_violation then null;
  end;
  begin
    update public.reservations set kcp_tno = v_booking_tno where id = v_legacy_booking;
    raise exception '과거 카드 예약에는 KCP 거래번호를 쓸 수 없음';
  exception when check_violation then null;
  end;
  begin
    update public.reservations set kcp_hold_until = null where id = v_hold;
    raise exception '카드 대기 예약의 점유 만료 시각은 필수';
  exception when check_violation then null;
  end;
  begin
    update public.reservations set status = 'confirmed', kcp_hold_until = null where id = v_hold;
    raise exception '카드 확정 예약의 거래번호는 필수';
  exception when check_violation then null;
  end;
  begin
    update public.reservations
    set starts_at = v_start, ends_at = v_start + interval '30 minutes'
    where id = v_bank_booking;
    raise exception '카드 대기가 잡고 있는 시간에 예약할 수 없음';
  exception when exclusion_violation then null;
  end;
  update public.reservations
  set status = 'confirmed', confirmed_at = now(), kcp_tno = v_booking_tno, kcp_hold_until = null
  where id = v_hold;
  insert into public.reservations (
    id, counselor_id, product_id, product_name, minutes, price, starts_at, ends_at,
    customer_name, customer_phone, customer_email, payment_method, kcp_order_no, kcp_hold_until
  ) values (
    v_next_hold, v_counselor, v_product, '[테스트] 예약', 30, 25000,
    v_start + interval '30 minutes', v_start + interval '1 hour',
    '[테스트] 예약자', '010-0000-0000', 'booking@example.invalid',
    'kcp_live', 'b' || replace(v_next_hold::text, '-', ''), v_hold_until
  );
  begin
    update public.reservations
    set status = 'confirmed', confirmed_at = now(), kcp_tno = v_booking_tno, kcp_hold_until = null
    where id = v_next_hold;
    raise exception '중복 예약 거래번호를 저장할 수 없음';
  exception when unique_violation then null;
  end;
  update public.reservations
  set status = 'cancelled', cancelled_at = now(), kcp_refunded_amount = price
  where id = v_hold;
  update public.reservations
  set starts_at = v_start, ends_at = v_start + interval '30 minutes'
  where id = v_next_hold;
  if not exists (
    select 1 from public.reservations where id = v_hold and status = 'cancelled'
      and confirmed_at is not null and kcp_tno = v_booking_tno
      and kcp_refunded_amount = price and kcp_hold_until is null
  ) then
    raise exception '전액 환불된 카드 예약의 거래번호를 보존해야 함';
  end if;
  if not exists (
    select 1 from public.reservations where id = v_next_hold
      and status = 'pending_payment' and starts_at = v_start and kcp_hold_until = v_hold_until
  ) then
    raise exception 'SHOP_BOOKING_KCP_SLOT_NOT_RELEASED';
  end if;
  update public.reservations
  set status = 'cancelled', cancelled_at = now(), kcp_hold_until = null
  where id = v_next_hold;
  if not exists (
    select 1 from public.reservations where id = v_next_hold and status = 'cancelled'
      and confirmed_at is null and kcp_tno is null
      and kcp_refunded_amount = 0 and kcp_hold_until is null
  ) then
    raise exception '결제 전 취소된 예약에는 거래번호가 없어야 함';
  end if;
  begin
    update public.reservations set kcp_tno = null where id = v_hold;
    raise exception '전액 환불된 카드 예약의 거래번호를 지울 수 없음';
  exception when check_violation then null;
  end;
  begin
    update public.reservations set kcp_tno = 'unpaid-booking-test-tno' where id = v_next_hold;
    raise exception '결제 전 취소된 예약에는 거래번호를 쓸 수 없음';
  exception when check_violation then null;
  end;
  reset role;
end;
$checks$;

do $$ begin
  raise exception 'SHOP_BOOKING_KCP_ROLLBACK_OK';
end $$;
