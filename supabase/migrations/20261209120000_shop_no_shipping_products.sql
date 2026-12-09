-- 상품의 배송 여부를 주문 시점에 저장한다. 기존 상품과 주문은 배송 대상으로 유지한다.
alter table public.products
  add column requires_shipping boolean not null default true;

alter table public.orders
  add column requires_shipping boolean not null default true,
  alter column postal_code drop not null,
  alter column address_line1 drop not null,
  add constraint orders_requires_shipping_check
    check (
      (requires_shipping and postal_code is not null and address_line1 is not null)
      or (
        not requires_shipping
        and postal_code is null
        and address_line1 is null
        and address_line2 is null
        and shipping_fee = 0
      )
    );

-- 함수 교체 시 소유자와 실행 권한을 유지한다. 공개 함수와 RLS는 그대로 쓴다.
create or replace function private.enforce_order_transition()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = old.status then
    if new.tracking_number is distinct from old.tracking_number then
      raise exception using
        errcode = 'P0001',
        message = 'ORDER_TRACKING_NUMBER_WITHOUT_SHIPPING';
    end if;
    return new;
  end if;

  if old.status = 'pending_payment'
    and new.status = 'payment_confirmed'
  then
    if new.tracking_number is not null then
      raise exception using
        errcode = 'P0001',
        message = 'ORDER_TRACKING_NUMBER_WITHOUT_SHIPPING';
    end if;
    new.payment_confirmed_at := pg_catalog.now();
    return new;
  end if;

  if old.status = 'payment_confirmed'
    and new.status = 'shipping'
    and old.requires_shipping
    and new.requires_shipping
  then
    if new.tracking_number is null then
      raise exception using
        errcode = 'P0001',
        message = 'ORDER_TRACKING_NUMBER_REQUIRED';
    end if;
    new.shipped_at := pg_catalog.now();
    return new;
  end if;

  if old.status = 'payment_confirmed'
    and new.status = 'completed'
    and not old.requires_shipping
    and not new.requires_shipping
  then
    if new.tracking_number is not null then
      raise exception using
        errcode = 'P0001',
        message = 'ORDER_TRACKING_NUMBER_WITHOUT_SHIPPING';
    end if;
    new.completed_at := pg_catalog.now();
    return new;
  end if;

  if old.status = 'shipping'
    and new.status = 'completed'
  then
    if new.tracking_number is null
      or new.tracking_number is distinct from old.tracking_number
    then
      raise exception using
        errcode = 'P0001',
        message = 'ORDER_TRACKING_NUMBER_REQUIRED';
    end if;
    new.completed_at := pg_catalog.now();
    return new;
  end if;

  if old.status in ('pending_payment', 'payment_confirmed', 'shipping')
    and new.status = 'cancelled'
  then
    if old.status <> 'shipping' and new.tracking_number is not null then
      raise exception using
        errcode = 'P0001',
        message = 'ORDER_TRACKING_NUMBER_WITHOUT_SHIPPING';
    end if;
    if old.status = 'shipping'
      and (
        new.tracking_number is null
        or new.tracking_number is distinct from old.tracking_number
      )
    then
      raise exception using
        errcode = 'P0001',
        message = 'ORDER_TRACKING_NUMBER_REQUIRED';
    end if;
    new.cancelled_at := pg_catalog.now();
    return new;
  end if;

  raise exception using
    errcode = 'P0001',
    message = 'ORDER_STATUS_TRANSITION_INVALID';
end;
$$;

create or replace function private.order_request_matches(
  p_order_id uuid,
  p_user_id uuid,
  p_customer_name text,
  p_customer_phone text,
  p_customer_email text,
  p_postal_code text,
  p_address_line1 text,
  p_address_line2 text,
  p_shipping_fee numeric,
  p_items jsonb
)
returns boolean
language sql
stable
set search_path = ''
as $$
  -- p_shipping_fee는 시그니처를 유지하는 값이다. 저장된 주문 배송비와 비교하지 않는다.
  select
    exists (
      select 1
      from public.orders o
      where o.id = p_order_id
        and o.user_id is not distinct from p_user_id
        and o.customer_name = p_customer_name
        and o.customer_phone = p_customer_phone
        and o.customer_email = p_customer_email
        and o.postal_code is not distinct from p_postal_code
        and o.address_line1 is not distinct from p_address_line1
        and o.address_line2 is not distinct from p_address_line2
        and (p_shipping_fee is not distinct from p_shipping_fee)
    )
    and (
      select count(*)
      from public.order_items oi
      where oi.order_id = p_order_id
    ) = jsonb_array_length(p_items)
    and not exists (
      select 1
      from jsonb_array_elements(p_items) requested
      left join public.order_items oi
        on oi.order_id = p_order_id
        and oi.product_id = (requested->>'product_id')::uuid
        and oi.quantity = (requested->>'quantity')::integer
      where oi.id is null
    );
$$;

create or replace function private.create_shop_order(
  p_request_key uuid,
  p_user_id uuid,
  p_customer_name text,
  p_customer_phone text,
  p_customer_email text,
  p_postal_code text,
  p_address_line1 text,
  p_address_line2 text,
  p_shipping_fee numeric,
  p_items jsonb
)
returns table (
  order_number text,
  subtotal_amount numeric,
  shipping_fee_amount numeric,
  total_amount numeric,
  order_status text,
  replayed boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order_id uuid;
  v_product_count integer;
  v_subtotal numeric;
  v_shipping_fee numeric;
  v_requires_shipping boolean;
  v_has_no_shipping boolean;
begin
  if p_request_key is null
    or p_customer_name is null
    or p_customer_name <> btrim(p_customer_name)
    or p_customer_name !~ '[^[:space:]]'
    or char_length(p_customer_name) > 30
    or p_customer_phone !~ '^010-[0-9]{4}-[0-9]{4}$'
    or p_customer_email is null
    or p_customer_email <> lower(btrim(p_customer_email))
    or char_length(p_customer_email) > 254
    or p_customer_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or (
      case when p_postal_code is null then
        p_address_line1 is not null
        or p_address_line2 is not null
        or p_shipping_fee <> 0
      else
        p_postal_code !~ '^[0-9]{5}$'
        or p_address_line1 is null
        or p_address_line1 <> btrim(p_address_line1)
        or p_address_line1 !~ '[^[:space:]]'
        or char_length(p_address_line1) > 200
        or p_address_line1 ~ '[[:cntrl:]]'
      end
    )
    or (
      p_address_line2 is not null
      and (
        p_address_line2 <> btrim(p_address_line2)
        or p_address_line2 !~ '[^[:space:]]'
        or char_length(p_address_line2) > 200
        or p_address_line2 ~ '[[:cntrl:]]'
      )
    )
    or p_shipping_fee is null
    or p_shipping_fee < 0
    or p_shipping_fee > 2147483647
    or p_shipping_fee <> trunc(p_shipping_fee)
  then
    raise exception using
      errcode = 'P0001',
      message = 'ORDER_INPUT_INVALID';
  end if;

  if p_items is null
    or jsonb_typeof(p_items) <> 'array'
    or jsonb_array_length(p_items) not between 1 and 30
    or exists (
      select 1
      from jsonb_array_elements(p_items) item
      where jsonb_typeof(item) <> 'object'
        or (
          select count(*)
          from jsonb_object_keys(item)
        ) <> 2
        or not item ? 'product_id'
        or not item ? 'quantity'
        or item->>'product_id'
          !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
        or item->>'quantity' !~ '^([1-9]|[1-9][0-9])$'
    )
    or (
      select count(*) <> count(distinct item->>'product_id')
      from jsonb_array_elements(p_items) item
    )
  then
    raise exception using
      errcode = 'P0001',
      message = 'ORDER_ITEMS_INVALID';
  end if;

  select o.id
  into v_order_id
  from public.orders o
  where o.request_key = p_request_key;

  if found then
    if not private.order_request_matches(
      v_order_id,
      p_user_id,
      p_customer_name,
      p_customer_phone,
      p_customer_email,
      p_postal_code,
      p_address_line1,
      p_address_line2,
      p_shipping_fee,
      p_items
    ) then
      raise exception using
        errcode = 'P0001',
        message = 'ORDER_IDEMPOTENCY_CONFLICT';
    end if;

    return query
    select
      o.order_no,
      o.subtotal,
      o.shipping_fee,
      o.total,
      o.status,
      true
    from public.orders o
    where o.id = v_order_id;
    return;
  end if;

  perform p.id
  from public.products p
  where p.id in (
    select (item->>'product_id')::uuid
    from jsonb_array_elements(p_items) item
  )
  order by p.id
  for share;

  select
    count(*),
    sum(p.price * (item->>'quantity')::integer),
    max(p.shipping_fee),
    bool_or(p.requires_shipping),
    bool_or(not p.requires_shipping)
  into v_product_count, v_subtotal, v_shipping_fee,
    v_requires_shipping, v_has_no_shipping
  from jsonb_array_elements(p_items) item
  join public.products p
    on p.id = (item->>'product_id')::uuid
  where p.is_published
    and not p.is_sold_out;

  if v_product_count <> jsonb_array_length(p_items) then
    if exists (
      select 1
      from jsonb_array_elements(p_items) item
      join public.products p
        on p.id = (item->>'product_id')::uuid
      where p.is_published
        and p.is_sold_out
    ) then
      raise exception using
        errcode = 'P0001',
        message = 'ORDER_PRODUCT_SOLD_OUT';
    end if;
    raise exception using
      errcode = 'P0001',
      message = 'ORDER_PRODUCT_UNAVAILABLE';
  end if;

  if v_requires_shipping and v_has_no_shipping then
    raise exception using
      errcode = 'P0001',
      message = 'SHOP_ORDER_MIXED_SHIPPING';
  end if;

  -- 입력 검사를 통과한 주소는 필수 두 칸이 모두 있거나 세 칸 모두 null이다.
  if v_requires_shipping <> (p_postal_code is not null) then
    raise exception using
      errcode = 'P0001',
      message = 'ORDER_INPUT_INVALID';
  end if;

  if not v_requires_shipping then
    v_shipping_fee := 0;
  end if;

  if v_shipping_fee is null
    or v_shipping_fee < 0
    or v_shipping_fee > 2147483647
    or v_shipping_fee <> trunc(v_shipping_fee)
  then
    raise exception using
      errcode = 'P0001',
      message = 'ORDER_PRODUCT_UNAVAILABLE';
  end if;

  begin
    insert into public.orders (
      request_key,
      user_id,
      customer_name,
      customer_phone,
      customer_email,
      requires_shipping,
      postal_code,
      address_line1,
      address_line2,
      subtotal,
      shipping_fee,
      total
    )
    values (
      p_request_key,
      p_user_id,
      p_customer_name,
      p_customer_phone,
      p_customer_email,
      v_requires_shipping,
      p_postal_code,
      p_address_line1,
      p_address_line2,
      v_subtotal,
      v_shipping_fee,
      v_subtotal + v_shipping_fee
    )
    returning id into v_order_id;

    insert into public.order_items (
      order_id,
      line_no,
      product_id,
      product_name,
      unit_price,
      quantity
    )
    select
      v_order_id,
      item.ordinality::integer,
      p.id,
      p.name,
      p.price,
      (item.value->>'quantity')::integer
    from jsonb_array_elements(p_items) with ordinality item(value, ordinality)
    join public.products p
      on p.id = (item.value->>'product_id')::uuid;
  exception when unique_violation then
    select o.id
    into v_order_id
    from public.orders o
    where o.request_key = p_request_key;

    if not found
      or not private.order_request_matches(
        v_order_id,
        p_user_id,
        p_customer_name,
        p_customer_phone,
        p_customer_email,
        p_postal_code,
        p_address_line1,
        p_address_line2,
        p_shipping_fee,
        p_items
      )
    then
      raise exception using
        errcode = 'P0001',
        message = 'ORDER_IDEMPOTENCY_CONFLICT';
    end if;

    return query
    select
      o.order_no,
      o.subtotal,
      o.shipping_fee,
      o.total,
      o.status,
      true
    from public.orders o
    where o.id = v_order_id;
    return;
  end;

  return query
  select
    o.order_no,
    o.subtotal,
    o.shipping_fee,
    o.total,
    o.status,
    false
  from public.orders o
  where o.id = v_order_id;
end;
$$;

-- 되돌리기
-- 1. 배송 없는 상품의 주문 접수를 중지한다.
-- 2. 트랜잭션을 시작하고 products, orders 순으로 잠근 뒤
--    orders에 requires_shipping = false인 행이 없는지 확인한다.
--    배송 없는 주문이 하나라도 생긴 뒤에는 되돌릴 수 없다. 주문 삭제나 주소 채우기로 진행하지 않는다.
-- 3. 20261130093400_shop_price_shipping.sql의 두 private 함수 정의만 다시 적용한다.
-- 4. 20261125013636_order_lookup_admin.sql의 private.enforce_order_transition() 정의만
--    CREATE OR REPLACE FUNCTION으로 복원한다.
-- 5. orders_requires_shipping_check를 제거하고 postal_code, address_line1에 NOT NULL을 복원한다.
-- 6. orders와 products의 requires_shipping을 제거하고 커밋한다. 상품의 배송 여부 설정도 사라진다.
