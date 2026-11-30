-- 상품 할인 전 가격·배송비 사전 검사(P0001, SHOP_PRICE_SHIPPING_PREFLIGHT_OK)를 확인한 경우에만 별도로 전체 실행한다.
-- 사전 검사 트랜잭션만 롤백되므로 products.compare_at_price, products.shipping_fee, products.is_limited는 없어야 한다.
-- orders.shipping_fee는 이번 작업 이전부터 있던 칸이므로 남아 있어야 한다.
-- 사전 검사의 임시 사용자(고정 UUID, example.invalid)와 profile, 임시 상품이 남아 있으면 실패한다.
-- 성공 예외 DETAIL의 JSON을 아래 null 대신 붙여 넣는다.
-- 저장소 원본의 baseline은 null로 유지하고 실행 결과 JSON을 커밋하지 않는다.
-- 첫 ROLLBACK은 사전 검사의 의도된 예외로 중단된 트랜잭션을 종료한다.
-- storage.objects 정리 삭제는 두지 않는다.
rollback;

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

do $rollback_check$
declare
  baseline jsonb := null;
  current_state jsonb;
  component text;
begin
  if baseline is null
    or baseline->>'format' is distinct from 'shop-price-shipping-preflight-v1'
    or baseline->'eligible' is distinct from 'true'::jsonb
    or jsonb_typeof(baseline->'state') is distinct from 'object'
  then
    raise exception using
      errcode = 'P0001',
      message = 'SHOP_PRICE_SHIPPING_ROLLBACK_BASELINE_REQUIRED: 지정 성공 예외 DETAIL 원본이 필요합니다.';
  end if;

  if to_regclass('public.products') is null
    or to_regclass('public.orders') is null
    or to_regclass('public.order_items') is null
  then
    raise exception using
      errcode = 'P0001',
      message = 'SHOP_PRICE_SHIPPING_ROLLBACK_FAILED: products, orders, order_items 없음';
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
      message = 'SHOP_PRICE_SHIPPING_ROLLBACK_FAILED: products.compare_at_price, products.shipping_fee 또는 products.is_limited 잔존';
  end if;

  if not exists (
    select 1
    from pg_attribute
    where attrelid = 'public.orders'::regclass
      and attname = 'shipping_fee'
      and attnum > 0
      and not attisdropped
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'SHOP_PRICE_SHIPPING_ROLLBACK_FAILED: orders.shipping_fee 없음';
  end if;

  if (
    select count(*)
    from auth.users
    where id = 'a11ce000-0000-4000-8000-000000000001'::uuid
      or email = 'shop-price-shipping@example.invalid'
  ) <> 0
  or (
    select count(*)
    from public.profiles
    where id = 'a11ce000-0000-4000-8000-000000000001'::uuid
  ) <> 0
  or (
    select count(*)
    from public.products
    where id in (
      'a11ce000-0000-4000-8000-000000000011'::uuid,
      'a11ce000-0000-4000-8000-000000000012'::uuid,
      'a11ce000-0000-4000-8000-000000000013'::uuid,
      'a11ce000-0000-4000-8000-000000000014'::uuid
    )
  ) <> 0
  then
    raise exception using
      errcode = 'P0001',
      message = 'SHOP_PRICE_SHIPPING_ROLLBACK_FAILED: 임시 사용자·profile·상품 잔존';
  end if;

  current_state := pg_temp.shop_price_shipping_snapshot();
  if (
    select jsonb_agg(key order by key)
    from jsonb_object_keys(current_state) as key
  ) is distinct from (
    select jsonb_agg(key order by key)
    from jsonb_object_keys(baseline->'state') as key
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'SHOP_PRICE_SHIPPING_ROLLBACK_FAILED: baseline 상태 키 불일치';
  end if;

  for component in select jsonb_object_keys(baseline->'state')
  loop
    if current_state->component is distinct from baseline->'state'->component then
      raise exception using
        errcode = 'P0001',
        message = 'SHOP_PRICE_SHIPPING_ROLLBACK_FAILED: 기존 데이터·함수·권한 불일치: ' || component;
    end if;
  end loop;

  raise notice 'SHOP_PRICE_SHIPPING_ROLLBACK_OK: 할인 전 가격·상품 배송비·한정판매 칸 없음. orders.shipping_fee 유지. 임시 사용자·profile·상품 잔존 0. 기존 상품·주문·함수·권한·Storage 원본 일치.';
end;
$rollback_check$;

select 'SHOP_PRICE_SHIPPING_ROLLBACK_OK' as result;
