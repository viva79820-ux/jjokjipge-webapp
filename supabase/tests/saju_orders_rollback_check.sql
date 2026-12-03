-- SAJU_ORDERS_PREFLIGHT_OK(P0001)를 확인한 경우에만 별도로 전체 실행한다.
-- 상품 테이블 public.saju_products(20261203130000)는 이미 적용되어 있어야 한다.
-- 전제: 상품 2행은 적용된 채 남아 있다. 이번 사전 검사 트랜잭션만 롤백되므로 주문·결과지 객체는 없어야 한다.
-- 사전 검사의 임시 사용자(고정 UUID, example.invalid)와 profile, 임시 주문이 남아 있으면 실패한다.
-- 성공 예외 DETAIL의 JSON을 아래 null 대신 $baseline$...$baseline$::jsonb로 붙여 넣는다.
-- 저장소 원본의 baseline은 null로 유지하고 실행 결과 JSON을 커밋하지 않는다.
-- 첫 ROLLBACK은 사전 검사의 의도된 예외로 중단된 트랜잭션을 종료한다.
rollback;

-- BEGIN EXACT SNAPSHOT
create or replace function pg_temp.saju_orders_snapshot()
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
    'hash', md5(coalesce(string_agg(md5(to_jsonb(product)::text), '' order by product.id::text), ''))
  )
  into component
  from public.saju_products as product;
  state := state || jsonb_build_object('saju_products_rows', component);

  select jsonb_build_object(
    'rls', class.relrowsecurity,
    'columns', (
      select md5(coalesce(string_agg(md5(to_jsonb(column_row)::text), '' order by column_row.attnum), ''))
      from (
        select
          attribute.attnum,
          attribute.attname,
          format_type(attribute.atttypid, attribute.atttypmod) as data_type,
          attribute.attnotnull,
          pg_get_expr(attribute_default.adbin, attribute_default.adrelid) as default_expression
        from pg_attribute as attribute
        left join pg_attrdef as attribute_default
          on attribute_default.adrelid = attribute.attrelid
          and attribute_default.adnum = attribute.attnum
        where attribute.attrelid = 'public.saju_products'::regclass
          and attribute.attnum > 0
          and not attribute.attisdropped
      ) as column_row
    ),
    'policies', (
      select md5(coalesce(string_agg(md5(to_jsonb(policy)::text), '' order by policy.policyname), ''))
      from pg_policies as policy
      where policy.schemaname = 'public'
        and policy.tablename = 'saju_products'
    )
  )
  into component
  from pg_class as class
  where class.oid = 'public.saju_products'::regclass;
  state := state || jsonb_build_object('saju_products_catalog', component);

  select jsonb_build_object(
    'count', count(*),
    'hash', md5(coalesce(string_agg(md5(to_jsonb(account)::text), '' order by account.id::text), ''))
  )
  into component
  from auth.users as account;
  state := state || jsonb_build_object('auth_users', component);

  select jsonb_build_object(
    'count', count(*),
    'hash', md5(coalesce(string_agg(md5(to_jsonb(profile)::text), '' order by profile.id::text), ''))
  )
  into component
  from public.profiles as profile;
  state := state || jsonb_build_object('profiles_rows', component);

  return state;
end;
$snapshot$;
-- END EXACT SNAPSHOT

do $rollback_check$
declare
  baseline jsonb := null; -- 예: $baseline${"format":...}$baseline$::jsonb
  current_state jsonb;
  component text;
begin
  if baseline is null
    or baseline->>'format' is distinct from 'saju-orders-preflight-v1'
    or baseline->'eligible' is distinct from 'true'::jsonb
    or jsonb_typeof(baseline->'state') is distinct from 'object'
  then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_ORDERS_ROLLBACK_BASELINE_REQUIRED: 지정 성공 예외 DETAIL 원본이 필요합니다.';
  end if;

  if to_regclass('public.saju_products') is null then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_ORDERS_ROLLBACK_FAILED: public.saju_products 없음';
  end if;

  if to_regclass('public.saju_orders') is not null
    or to_regclass('public.saju_reports') is not null
    or to_regclass('private.saju_order_counters') is not null
    or to_regclass('public.saju_orders_user_id_idx') is not null
    or to_regclass('public.saju_orders_customer_phone_idx') is not null
    or to_regclass('public.saju_orders_created_at_idx') is not null
    or to_regprocedure('private.set_saju_order_no()') is not null
    or exists (
      select 1
      from pg_policies
      where policyname in (
        'saju_orders_select_own_or_admin',
        'saju_orders_update_status_admin',
        'saju_reports_select_own_or_admin'
      )
    )
  then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_ORDERS_ROLLBACK_FAILED: 새 객체 또는 임시 주문이 남아 있다';
  end if;

  if (select count(*) from public.saju_products) <> 2
    or (
      select count(*)
      from public.saju_products
      where slug = 'love-marriage'
        and price = 39800
    ) <> 1
    or (
      select count(*)
      from public.saju_products
      where slug = 'newyear'
    ) <> 1
    or not (
      select relrowsecurity
      from pg_class
      where oid = 'public.saju_products'::regclass
    )
  then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_ORDERS_ROLLBACK_FAILED: saju_products 2행이 그대로가 아님';
  end if;

  current_state := pg_temp.saju_orders_snapshot();
  if (
    select jsonb_agg(key order by key)
    from jsonb_object_keys(current_state) as key
  ) is distinct from (
    select jsonb_agg(key order by key)
    from jsonb_object_keys(baseline->'state') as key
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_ORDERS_ROLLBACK_FAILED: baseline 상태 키 불일치';
  end if;

  for component in select jsonb_object_keys(baseline->'state')
  loop
    if current_state->component is distinct from baseline->'state'->component then
      raise exception using
        errcode = 'P0001',
        message = 'SAJU_ORDERS_ROLLBACK_FAILED: 기존 데이터·카탈로그 불일치: ' || component;
    end if;
  end loop;

  if (
    select count(*)
    from auth.users
    where id in (
      'a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1'::uuid,
      'a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2'::uuid
    )
    or email in (
      'saju-orders-member@example.invalid',
      'saju-orders-admin@example.invalid'
    )
  ) <> 0
  or (
    select count(*)
    from public.profiles
    where id in (
      'a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1'::uuid,
      'a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2'::uuid
    )
  ) <> 0
  then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_ORDERS_ROLLBACK_FAILED: 임시 사용자·profile·임시 주문 잔존';
  end if;

  raise notice 'SAJU_ORDERS_ROLLBACK_OK: 주문·결과지·카운터·번호 함수 없음. 임시 사용자·profile·임시 주문 잔존 0. saju_products 2행(love-marriage 39800, newyear)과 RLS가 그대로다.';
end;
$rollback_check$;

select 'SAJU_ORDERS_ROLLBACK_OK' as result;
