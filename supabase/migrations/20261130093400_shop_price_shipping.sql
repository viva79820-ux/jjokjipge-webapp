-- 상품별 할인 전 가격(선택), 배송비, 한정판매 표시를 추가한다.
-- is_limited는 표시용이다. 기본값은 false이고 수량 칸은 만들지 않는다.
-- 주문 배송비는 그 주문에 담긴 상품 배송비 중 가장 큰 값이고, 주문 행에 저장한다.
-- 호출자가 보낸 p_shipping_fee는 저장하지 않는다. 상품 배송비가 나중에 바뀌어도 기존 주문 금액은 그대로다.
-- create_shop_order 입력 인자 형식은 바꾸지 않는다.
-- products·orders의 기존 RLS는 유지한다.
-- service_role은 products 테이블 권한이 없고, orders·order_items는 기존처럼 SELECT만 있다.
do $prerequisite$
declare
  missing text[] := '{}';
begin
  if to_regclass('public.products') is null then
    missing := array_append(missing, 'public.products');
  end if;
  if to_regclass('public.orders') is null then
    missing := array_append(missing, 'public.orders');
  end if;
  if to_regclass('public.order_items') is null then
    missing := array_append(missing, 'public.order_items');
  end if;
  if to_regprocedure(
    'private.create_shop_order(uuid,uuid,text,text,text,text,text,text,numeric,jsonb)'
  ) is null then
    missing := array_append(missing, 'private.create_shop_order(uuid,uuid,text,text,text,text,text,text,numeric,jsonb)');
  end if;
  if to_regprocedure(
    'private.order_request_matches(uuid,uuid,text,text,text,text,text,text,numeric,jsonb)'
  ) is null then
    missing := array_append(missing, 'private.order_request_matches(uuid,uuid,text,text,text,text,text,text,numeric,jsonb)');
  end if;
  if to_regprocedure(
    'public.create_shop_order(uuid,uuid,text,text,text,text,text,text,numeric,jsonb)'
  ) is null then
    missing := array_append(missing, 'public.create_shop_order(uuid,uuid,text,text,text,text,text,text,numeric,jsonb)');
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
      message = 'SHOP_PRICE_SHIPPING_PREREQUISITE_FAILED: '
        || array_to_string(missing, ', ');
  end if;

  if exists (
    select 1
    from pg_attribute
    where attrelid = 'public.products'::regclass
      and attname in ('compare_at_price', 'shipping_fee', 'is_limited')
      and attnum > 0
      and not attisdropped
  ) or exists (
    select 1
    from pg_constraint
    where conrelid = 'public.products'::regclass
      and conname in (
        'products_compare_at_price_check',
        'products_shipping_fee_check'
      )
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'SHOP_PRICE_SHIPPING_ALREADY_EXISTS: products.compare_at_price, products.shipping_fee, products.is_limited';
  end if;

  if not exists (
    select 1
    from pg_attribute
    where attrelid = 'public.orders'::regclass
      and attname = 'shipping_fee'
      and attnum > 0
      and not attisdropped
      and attnotnull
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'SHOP_PRICE_SHIPPING_PREREQUISITE_FAILED: public.orders.shipping_fee';
  end if;

  if not (
    select bool_and(relrowsecurity)
    from pg_class
    where oid = any (array[
      'public.products'::regclass,
      'public.orders'::regclass,
      'public.order_items'::regclass
    ])
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'SHOP_PRICE_SHIPPING_PREREQUISITE_FAILED: products·orders RLS 비활성';
  end if;
end;
$prerequisite$;

alter table public.products
  add column compare_at_price numeric
    constraint products_compare_at_price_check
    check (
      compare_at_price is null
      or (
        compare_at_price >= 1
        and compare_at_price <= 2147483647
        and compare_at_price = trunc(compare_at_price)
      )
    ),
  add column shipping_fee numeric not null default 0
    constraint products_shipping_fee_check
    check (
      shipping_fee >= 0
      and shipping_fee <= 2147483647
      and shipping_fee = trunc(shipping_fee)
    ),
  add column is_limited boolean not null default false;

revoke all on public.products
from public, anon, authenticated, service_role;
grant select on public.products to anon, authenticated;
grant insert, update, delete on public.products to authenticated;

grant select on public.orders, public.order_items to service_role;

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
        and o.postal_code = p_postal_code
        and o.address_line1 = p_address_line1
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
    or p_postal_code !~ '^[0-9]{5}$'
    or p_address_line1 is null
    or p_address_line1 <> btrim(p_address_line1)
    or p_address_line1 !~ '[^[:space:]]'
    or char_length(p_address_line1) > 200
    or p_address_line1 ~ '[[:cntrl:]]'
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
    max(p.shipping_fee)
  into v_product_count, v_subtotal, v_shipping_fee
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

revoke all on function private.order_request_matches(
  uuid,
  uuid,
  text,
  text,
  text,
  text,
  text,
  text,
  numeric,
  jsonb
),
private.create_shop_order(
  uuid,
  uuid,
  text,
  text,
  text,
  text,
  text,
  text,
  numeric,
  jsonb
),
public.create_shop_order(
  uuid,
  uuid,
  text,
  text,
  text,
  text,
  text,
  text,
  numeric,
  jsonb
)
from public, anon, authenticated, service_role;

grant execute on function private.create_shop_order(
  uuid,
  uuid,
  text,
  text,
  text,
  text,
  text,
  text,
  numeric,
  jsonb
) to service_role;
grant execute on function public.create_shop_order(
  uuid,
  uuid,
  text,
  text,
  text,
  text,
  text,
  text,
  numeric,
  jsonb
) to service_role;
