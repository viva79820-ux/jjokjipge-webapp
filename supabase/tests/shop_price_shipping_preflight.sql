-- 상품 할인 전 가격·배송비 마이그레이션을 운영에 적용하기 전에 한 트랜잭션으로 검사한다.
-- 아래 EXACT MIGRATION이 supabase/migrations/20261130093400_shop_price_shipping.sql 본문이다.
-- 마지막 SQLSTATE P0001과 SHOP_PRICE_SHIPPING_PREFLIGHT_OK 예외만 성공이다.
-- 성공 예외 DETAIL의 baseline JSON을 별도로 보관한 뒤 롤백 확인 SQL에 입력한다.
-- 임시 회원은 고정 UUID와 example.invalid 메일이며, profile은 가입 트리거가 만들면 그대로 쓰고 없으면 role=user로 넣는다.
-- 원본 보존 검사 전에 임시 주문·상품·사용자·profile을 지우고, 성공 예외로 트랜잭션 전체를 롤백한다.
-- storage.objects 정리 삭제는 두지 않는다. 검사 중 만든 행은 롤백으로 되돌린다.
-- 실제 계정·profile·기존 상품·기존 주문은 바꾸지 않는다.
-- 실행 역할은 anon, authenticated, service_role로 set role 할 수 있어야 한다.
-- 실제 로그인·Auth 세션·Data API 검증이 아니다.
rollback;
begin;

-- BEGIN EXACT SNAPSHOT
create or replace function pg_temp.shop_price_shipping_snapshot()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $snapshot$
declare
  state jsonb := '{}'::jsonb;
  component jsonb;
begin
  select jsonb_build_object(
    'count', count(*),
    'hash', md5(coalesce(string_agg(md5(jsonb_build_object(
      'id', t.id,
      'name', t.name,
      'description', t.description,
      'price', t.price,
      'image_path', t.image_path,
      'image_alt', t.image_alt,
      'is_published', t.is_published,
      'is_sold_out', t.is_sold_out,
      'sort_order', t.sort_order,
      'created_at', t.created_at,
      'updated_at', t.updated_at
    )::text), '' order by t.id::text), ''))
  )
  into component
  from public.products t;
  state := state || jsonb_build_object('products_legacy', component);

  select jsonb_build_object(
    'count', count(*),
    'hash', md5(coalesce(string_agg(md5(to_jsonb(t)::text), '' order by t.id::text), ''))
  )
  into component
  from public.products t;
  state := state || jsonb_build_object('products_rows', component);

  select jsonb_build_object(
    'count', count(*),
    'hash', md5(coalesce(string_agg(md5(to_jsonb(t)::text), '' order by t.id::text), ''))
  )
  into component
  from public.orders t;
  state := state || jsonb_build_object('orders_rows', component);

  select jsonb_build_object(
    'count', count(*),
    'hash', md5(coalesce(string_agg(md5(to_jsonb(t)::text), '' order by t.id::text), ''))
  )
  into component
  from public.order_items t;
  state := state || jsonb_build_object('order_items_rows', component);

  select jsonb_build_object(
    'count', count(*),
    'hash', md5(coalesce(string_agg(md5(to_jsonb(t)::text), '' order by t.day::text), ''))
  )
  into component
  from private.order_counters t;
  state := state || jsonb_build_object('order_counters', component);

  select jsonb_build_object(
    'count', count(*),
    'hash', md5(coalesce(string_agg(md5(to_jsonb(u)::text), '' order by u.id::text), ''))
  )
  into component
  from auth.users u;
  state := state || jsonb_build_object('auth_users', component);

  select jsonb_build_object(
    'count', count(*),
    'hash', md5(coalesce(string_agg(md5(to_jsonb(o)::text), '' order by o.id::text), ''))
  )
  into component
  from storage.objects o;
  state := state || jsonb_build_object('storage_objects', component);

  select to_jsonb(md5(p.prosrc))
  into component
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'private'
    and p.proname = 'create_shop_order'
    and pg_get_function_identity_arguments(p.oid) =
      'p_request_key uuid, p_user_id uuid, p_customer_name text, p_customer_phone text, p_customer_email text, p_postal_code text, p_address_line1 text, p_address_line2 text, p_shipping_fee numeric, p_items jsonb';
  state := state || jsonb_build_object('create_shop_order', component);

  select jsonb_build_object(
    'anon_select', has_table_privilege('anon', 'public.products', 'SELECT'),
    'anon_insert', has_table_privilege('anon', 'public.products', 'INSERT'),
    'anon_update', has_table_privilege('anon', 'public.products', 'UPDATE'),
    'anon_delete', has_table_privilege('anon', 'public.products', 'DELETE'),
    'authenticated_select', has_table_privilege('authenticated', 'public.products', 'SELECT'),
    'authenticated_insert', has_table_privilege('authenticated', 'public.products', 'INSERT'),
    'authenticated_update', has_table_privilege('authenticated', 'public.products', 'UPDATE'),
    'authenticated_delete', has_table_privilege('authenticated', 'public.products', 'DELETE'),
    'service_select', has_table_privilege('service_role', 'public.products', 'SELECT'),
    'service_insert', has_table_privilege('service_role', 'public.products', 'INSERT'),
    'service_update', has_table_privilege('service_role', 'public.products', 'UPDATE'),
    'service_delete', has_table_privilege('service_role', 'public.products', 'DELETE'),
    'orders_service_select', has_table_privilege('service_role', 'public.orders', 'SELECT'),
    'orders_service_insert', has_table_privilege('service_role', 'public.orders', 'INSERT'),
    'orders_service_update', has_table_privilege('service_role', 'public.orders', 'UPDATE'),
    'orders_service_delete', has_table_privilege('service_role', 'public.orders', 'DELETE'),
    'items_service_select', has_table_privilege('service_role', 'public.order_items', 'SELECT'),
    'items_service_insert', has_table_privilege('service_role', 'public.order_items', 'INSERT'),
    'items_service_update', has_table_privilege('service_role', 'public.order_items', 'UPDATE'),
    'items_service_delete', has_table_privilege('service_role', 'public.order_items', 'DELETE')
  )
  into component;
  state := state || jsonb_build_object('privileges', component);

  select to_jsonb(md5(coalesce(string_agg(
    md5(to_jsonb(p)::text), '' order by p.tablename, p.policyname
  ), '')))
  into component
  from pg_policies p
  where p.schemaname = 'public'
    and p.tablename in ('products', 'orders', 'order_items');
  state := state || jsonb_build_object('policies', component);

  return state;
end;
$snapshot$;
-- END EXACT SNAPSHOT

do $ready$
begin
  if to_regclass('public.products') is null
    or to_regclass('public.orders') is null
    or not exists (select 1 from public.profiles where role = 'admin')
  then
    raise exception using
      errcode = 'P0001',
      message = 'SHOP_PRICE_SHIPPING_PREFLIGHT_PREREQUISITE_FAILED: products, orders, 관리자 profile';
  end if;
  if exists (
    select 1
    from pg_attribute
    where attrelid = 'public.products'::regclass
      and attname in ('compare_at_price', 'shipping_fee', 'is_limited')
      and attnum > 0
      and not attisdropped
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'SHOP_PRICE_SHIPPING_PREFLIGHT_ALREADY_APPLIED';
  end if;
end;
$ready$;

create temporary table shop_price_shipping_baseline as
select jsonb_build_object(
  'format', 'shop-price-shipping-preflight-v1',
  'eligible', true,
  'state', pg_temp.shop_price_shipping_snapshot()
) as snapshot;

create temporary table shop_price_shipping_orders_before as
select id, subtotal, shipping_fee, total
from public.orders;

create temporary table shop_price_shipping_counters_before as
select day, last_no
from private.order_counters;

-- BEGIN EXACT MIGRATION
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
-- END EXACT MIGRATION

create or replace function pg_temp.shop_price_shipping_assert(ok boolean, label text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(ok, false) then
    return;
  end if;
  raise exception using
    errcode = 'P0001',
    message = 'SHOP_PRICE_SHIPPING_PREFLIGHT_FAILED: ' || label;
end;
$$;

create or replace function pg_temp.shop_price_shipping_expect(
  statement text,
  code text,
  label text
)
returns void
language plpgsql
set search_path = ''
as $$
begin
  execute statement;
  raise exception using
    errcode = 'P0001',
    message = 'SHOP_PRICE_SHIPPING_PREFLIGHT_FAILED: ' || label || ' 예외 없음';
exception
  when others then
    if sqlstate = code then
      return;
    end if;
    raise exception using
      errcode = 'P0001',
      message = 'SHOP_PRICE_SHIPPING_PREFLIGHT_FAILED: ' || label || ' ' || sqlstate;
end;
$$;

select pg_temp.shop_price_shipping_assert(
  exists (
    select 1
    from pg_attribute
    where attrelid = 'public.products'::regclass
      and attname = 'compare_at_price'
      and attnum > 0
      and not attisdropped
      and not attnotnull
  )
  and exists (
    select 1
    from pg_attribute a
    join pg_attrdef d
      on d.adrelid = a.attrelid
      and d.adnum = a.attnum
    where a.attrelid = 'public.products'::regclass
      and a.attname = 'shipping_fee'
      and a.attnotnull
      and not a.attisdropped
      and pg_get_expr(d.adbin, d.adrelid) = '0'
  )
  and exists (
    select 1
    from pg_attribute a
    join pg_attrdef d
      on d.adrelid = a.attrelid
      and d.adnum = a.attnum
    where a.attrelid = 'public.products'::regclass
      and a.attname = 'is_limited'
      and a.attnotnull
      and not a.attisdropped
      and a.atttypid = 'boolean'::regtype
      and pg_get_expr(d.adbin, d.adrelid) = 'false'
  )
  and not exists (
    select 1
    from pg_attribute
    where attrelid = 'public.products'::regclass
      and attname in ('stock', 'inventory')
      and attnum > 0
      and not attisdropped
  )
  and (
    select count(*) = 0
    from public.products
    where shipping_fee <> 0
      or compare_at_price is not null
      or is_limited
  ),
  '기존 상품은 배송비 0, 할인 전 가격 없음, 한정판매 아님. 수량 칸은 만들지 않음'
);

insert into auth.users (id, email)
values (
  'a11ce000-0000-4000-8000-000000000001',
  'shop-price-shipping@example.invalid'
);

insert into public.profiles (id, role)
select 'a11ce000-0000-4000-8000-000000000001', 'user'
where not exists (
  select 1
  from public.profiles
  where id = 'a11ce000-0000-4000-8000-000000000001'
);

insert into public.products (
  id, name, description, price, is_published
)
values (
  'a11ce000-0000-4000-8000-000000000011',
  '테스트 배송없음',
  '배송비 기본값 확인',
  5000,
  true
);

insert into public.products (
  id, name, description, price, compare_at_price, shipping_fee, is_limited, is_published
)
values
  (
    'a11ce000-0000-4000-8000-000000000012',
    '테스트 한정 부적',
    '할인 전 가격과 배송비 확인',
    29000,
    100000,
    3000,
    true,
    true
  ),
  (
    'a11ce000-0000-4000-8000-000000000013',
    '테스트 같은 배송',
    '같은 배송비는 한 번만 더한다',
    1000,
    null,
    3000,
    false,
    true
  ),
  (
    'a11ce000-0000-4000-8000-000000000014',
    '테스트 같은 가격',
    '할인 전 가격이 판매가와 같아도 저장은 된다',
    5000,
    5000,
    0,
    false,
    true
  );

select pg_temp.shop_price_shipping_assert(
  (
    select shipping_fee = 0 and compare_at_price is null and not is_limited
    from public.products
    where id = 'a11ce000-0000-4000-8000-000000000011'
  ),
  '배송비 기본값 0, 할인 전 가격 비움, 한정판매 기본값 false'
);

select pg_temp.shop_price_shipping_assert(
  (
    select is_limited
    from public.products
    where id = 'a11ce000-0000-4000-8000-000000000012'
  ),
  '한정판매 표시를 저장할 수 있음'
);

select pg_temp.shop_price_shipping_expect(
  $$insert into public.products (name, description, price, shipping_fee)
    values ('테스트 거절', '설명', 1, -1)$$,
  '23514',
  '음수 배송비 거부'
);
select pg_temp.shop_price_shipping_expect(
  $$insert into public.products (name, description, price, shipping_fee)
    values ('테스트 거절', '설명', 1, 1.5)$$,
  '23514',
  '소수 배송비 거부'
);
select pg_temp.shop_price_shipping_expect(
  $$insert into public.products (name, description, price, compare_at_price)
    values ('테스트 거절', '설명', 1, 0)$$,
  '23514',
  '할인 전 가격 0 거부'
);
select pg_temp.shop_price_shipping_expect(
  $$insert into public.products (name, description, price, is_limited)
    values ('테스트 거절', '설명', 1, null)$$,
  '23502',
  '한정판매 null 거부'
);

do $orders$
declare
  result record;
  stored_fee numeric;
  stored_price numeric;
begin
  execute 'set local role service_role';
  select *
  into result
  from public.create_shop_order(
    'a11ce000-0000-4000-8000-000000000024',
    'a11ce000-0000-4000-8000-000000000001',
    '주문자',
    '010-1234-5678',
    'shop-price-shipping@example.invalid',
    '41911',
    '대구광역시 중구 테스트로 1',
    null,
    1,
    jsonb_build_array(
      jsonb_build_object(
        'product_id', 'a11ce000-0000-4000-8000-000000000012',
        'quantity', 1
      ),
      jsonb_build_object(
        'product_id', 'a11ce000-0000-4000-8000-000000000013',
        'quantity', 1
      )
    )
  );
  if result.shipping_fee_amount is distinct from 3000
    or result.subtotal_amount is distinct from 30000
    or result.total_amount is distinct from 33000
    or result.replayed is distinct from false
  then
    raise exception using
      errcode = 'P0001',
      message = 'SHOP_PRICE_SHIPPING_PREFLIGHT_FAILED: 배송비 3000원 여러 상품';
  end if;

  select *
  into result
  from public.create_shop_order(
    'a11ce000-0000-4000-8000-000000000023',
    'a11ce000-0000-4000-8000-000000000001',
    '주문자',
    '010-1234-5678',
    'shop-price-shipping@example.invalid',
    '41911',
    '대구광역시 중구 테스트로 1',
    null,
    3000,
    jsonb_build_array(
      jsonb_build_object(
        'product_id', 'a11ce000-0000-4000-8000-000000000011',
        'quantity', 1
      )
    )
  );
  if result.shipping_fee_amount is distinct from 0
    or result.subtotal_amount is distinct from 5000
    or result.total_amount is distinct from 5000
  then
    raise exception using
      errcode = 'P0001',
      message = 'SHOP_PRICE_SHIPPING_PREFLIGHT_FAILED: 배송비 0원 상품';
  end if;

  select *
  into result
  from public.create_shop_order(
    'a11ce000-0000-4000-8000-000000000021',
    'a11ce000-0000-4000-8000-000000000001',
    '주문자',
    '010-1234-5678',
    'shop-price-shipping@example.invalid',
    '41911',
    '대구광역시 중구 테스트로 1',
    null,
    99999,
    jsonb_build_array(
      jsonb_build_object(
        'product_id', 'a11ce000-0000-4000-8000-000000000011',
        'quantity', 1
      ),
      jsonb_build_object(
        'product_id', 'a11ce000-0000-4000-8000-000000000012',
        'quantity', 1
      )
    )
  );
  if result.shipping_fee_amount is distinct from 3000
    or result.subtotal_amount is distinct from 34000
    or result.total_amount is distinct from 37000
    or result.replayed is distinct from false
  then
    raise exception using
      errcode = 'P0001',
      message = 'SHOP_PRICE_SHIPPING_PREFLIGHT_FAILED: 호출 금액 대신 서버 배송비';
  end if;

  select *
  into result
  from public.create_shop_order(
    'a11ce000-0000-4000-8000-000000000021',
    'a11ce000-0000-4000-8000-000000000001',
    '주문자',
    '010-1234-5678',
    'shop-price-shipping@example.invalid',
    '41911',
    '대구광역시 중구 테스트로 1',
    null,
    0,
    jsonb_build_array(
      jsonb_build_object(
        'product_id', 'a11ce000-0000-4000-8000-000000000011',
        'quantity', 1
      ),
      jsonb_build_object(
        'product_id', 'a11ce000-0000-4000-8000-000000000012',
        'quantity', 1
      )
    )
  );
  if result.replayed is distinct from true
    or result.shipping_fee_amount is distinct from 3000
    or result.total_amount is distinct from 37000
  then
    raise exception using
      errcode = 'P0001',
      message = 'SHOP_PRICE_SHIPPING_PREFLIGHT_FAILED: 같은 요청은 저장 금액 유지';
  end if;
  execute 'reset role';

  select o.shipping_fee, i.unit_price
  into stored_fee, stored_price
  from public.orders o
  join public.order_items i on i.order_id = o.id
  where o.request_key = 'a11ce000-0000-4000-8000-000000000021'
    and i.product_id = 'a11ce000-0000-4000-8000-000000000012';
  if stored_fee is distinct from 3000 or stored_price is distinct from 29000 then
    raise exception using
      errcode = 'P0001',
      message = 'SHOP_PRICE_SHIPPING_PREFLIGHT_FAILED: 주문 행 스냅샷';
  end if;

  update public.products
  set shipping_fee = 8000
  where id = 'a11ce000-0000-4000-8000-000000000012';

  execute 'set local role service_role';
  select *
  into result
  from public.create_shop_order(
    'a11ce000-0000-4000-8000-000000000021',
    'a11ce000-0000-4000-8000-000000000001',
    '주문자',
    '010-1234-5678',
    'shop-price-shipping@example.invalid',
    '41911',
    '대구광역시 중구 테스트로 1',
    null,
    8000,
    jsonb_build_array(
      jsonb_build_object(
        'product_id', 'a11ce000-0000-4000-8000-000000000011',
        'quantity', 1
      ),
      jsonb_build_object(
        'product_id', 'a11ce000-0000-4000-8000-000000000012',
        'quantity', 1
      )
    )
  );
  if result.replayed is distinct from true
    or result.shipping_fee_amount is distinct from 3000
  then
    raise exception using
      errcode = 'P0001',
      message = 'SHOP_PRICE_SHIPPING_PREFLIGHT_FAILED: 상품 배송비 변경 후 기존 주문';
  end if;

  select *
  into result
  from public.create_shop_order(
    'a11ce000-0000-4000-8000-000000000022',
    'a11ce000-0000-4000-8000-000000000001',
    '주문자',
    '010-1234-5678',
    'shop-price-shipping@example.invalid',
    '41911',
    '대구광역시 중구 테스트로 1',
    null,
    0,
    jsonb_build_array(
      jsonb_build_object(
        'product_id', 'a11ce000-0000-4000-8000-000000000011',
        'quantity', 1
      ),
      jsonb_build_object(
        'product_id', 'a11ce000-0000-4000-8000-000000000012',
        'quantity', 1
      )
    )
  );
  if result.replayed is distinct from false
    or result.shipping_fee_amount is distinct from 8000
    or result.total_amount is distinct from 42000
  then
    raise exception using
      errcode = 'P0001',
      message = 'SHOP_PRICE_SHIPPING_PREFLIGHT_FAILED: 새 주문은 바뀐 배송비';
  end if;
  execute 'reset role';
end;
$orders$;

do $anon$
declare
  fee numeric;
  compare_at numeric;
begin
  execute 'set local role anon';
  select shipping_fee, compare_at_price
  into fee, compare_at
  from public.products
  where id = 'a11ce000-0000-4000-8000-000000000012';
  execute 'reset role';
  if fee is distinct from 3000 or compare_at is distinct from 100000 then
    raise exception using
      errcode = 'P0001',
      message = 'SHOP_PRICE_SHIPPING_PREFLIGHT_FAILED: anon 공개 상품 가격 조회';
  end if;
end;
$anon$;

do $service_denied$
begin
  execute 'set local role service_role';
  begin
    perform 1 from public.products limit 1;
    execute 'reset role';
    raise exception using
      errcode = 'P0001',
      message = 'SHOP_PRICE_SHIPPING_PREFLIGHT_FAILED: service_role products 조회가 허용됨';
  exception
    when insufficient_privilege then
      execute 'reset role';
  end;
end;
$service_denied$;

do $member$
declare
  updated integer;
begin
  execute 'set local role authenticated';
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object(
      'sub', 'a11ce000-0000-4000-8000-000000000001',
      'role', 'authenticated'
    )::text,
    true
  );
  update public.products
  set shipping_fee = 9000
  where id = 'a11ce000-0000-4000-8000-000000000012';
  get diagnostics updated = row_count;
  execute 'reset role';
  if updated <> 0 then
    raise exception using
      errcode = 'P0001',
      message = 'SHOP_PRICE_SHIPPING_PREFLIGHT_FAILED: 비관리자 배송비 수정';
  end if;
end;
$member$;

select pg_temp.shop_price_shipping_assert(
  not exists (
    select 1
    from (
      select * from shop_price_shipping_orders_before
      except
      select id, subtotal, shipping_fee, total
      from public.orders
    ) changed
  ),
  '기존 주문 금액 유지'
);

delete from public.orders
where request_key in (
  'a11ce000-0000-4000-8000-000000000021',
  'a11ce000-0000-4000-8000-000000000022',
  'a11ce000-0000-4000-8000-000000000023',
  'a11ce000-0000-4000-8000-000000000024'
);

update private.order_counters as current_counter
set last_no = previous.last_no
from shop_price_shipping_counters_before as previous
where current_counter.day = previous.day
  and current_counter.last_no is distinct from previous.last_no;

delete from private.order_counters as current_counter
where not exists (
  select 1
  from shop_price_shipping_counters_before as previous
  where previous.day = current_counter.day
);

delete from public.products
where id in (
  'a11ce000-0000-4000-8000-000000000011',
  'a11ce000-0000-4000-8000-000000000012',
  'a11ce000-0000-4000-8000-000000000013',
  'a11ce000-0000-4000-8000-000000000014'
);

delete from public.profiles
where id = 'a11ce000-0000-4000-8000-000000000001';

delete from auth.users
where id = 'a11ce000-0000-4000-8000-000000000001'
  or email = 'shop-price-shipping@example.invalid';

select pg_temp.shop_price_shipping_assert(
  (
    select count(*) = 0
    from auth.users
    where id = 'a11ce000-0000-4000-8000-000000000001'
      or email = 'shop-price-shipping@example.invalid'
  )
  and (
    select count(*) = 0
    from public.profiles
    where id = 'a11ce000-0000-4000-8000-000000000001'
  )
  and (
    select count(*) = 0
    from public.products
    where id in (
      'a11ce000-0000-4000-8000-000000000011',
      'a11ce000-0000-4000-8000-000000000012',
      'a11ce000-0000-4000-8000-000000000013',
      'a11ce000-0000-4000-8000-000000000014'
    )
    or shipping_fee <> 0
    or compare_at_price is not null
    or is_limited
  ),
  '임시 사용자·상품 제거와 기존 상품 기본값'
);

select pg_temp.shop_price_shipping_assert(
  (
    select snapshot->'state'->'products_legacy'
    from shop_price_shipping_baseline
  ) = (pg_temp.shop_price_shipping_snapshot()->'products_legacy')
  and (
    select snapshot->'state'->'orders_rows'
    from shop_price_shipping_baseline
  ) = (pg_temp.shop_price_shipping_snapshot()->'orders_rows')
  and (
    select snapshot->'state'->'order_items_rows'
    from shop_price_shipping_baseline
  ) = (pg_temp.shop_price_shipping_snapshot()->'order_items_rows')
  and (
    select snapshot->'state'->'order_counters'
    from shop_price_shipping_baseline
  ) = (pg_temp.shop_price_shipping_snapshot()->'order_counters')
  and (
    select snapshot->'state'->'auth_users'
    from shop_price_shipping_baseline
  ) = (pg_temp.shop_price_shipping_snapshot()->'auth_users')
  and (
    select snapshot->'state'->'storage_objects'
    from shop_price_shipping_baseline
  ) = (pg_temp.shop_price_shipping_snapshot()->'storage_objects')
  and (
    select snapshot->'state'->'privileges'
    from shop_price_shipping_baseline
  ) = (pg_temp.shop_price_shipping_snapshot()->'privileges')
  and (
    select snapshot->'state'->'policies'
    from shop_price_shipping_baseline
  ) = (pg_temp.shop_price_shipping_snapshot()->'policies'),
  '기존 상품·주문·권한·Storage 원본 보존'
);

do $success$
declare
  baseline jsonb;
begin
  select snapshot into baseline from shop_price_shipping_baseline;
  raise exception using
    errcode = 'P0001',
    message = 'SHOP_PRICE_SHIPPING_PREFLIGHT_OK: 할인 전 가격·배송비, service_role 주문 계산, anon·비관리자 권한 검사 통과. 테스트 행은 의도된 전체 롤백으로 제거됨. 실제 Data API·브라우저 세션은 미검증. 임시 회원은 auth.users·profile의 DB 역할 검사(실제 로그인 검증 아님).',
    detail = baseline::text;
end;
$success$;
