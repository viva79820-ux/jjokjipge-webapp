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
