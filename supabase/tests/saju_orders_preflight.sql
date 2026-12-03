-- 상품 테이블 public.saju_products(20261203130000)가 적용된 뒤에서만 전체 실행한다.
-- 그 마이그레이션은 이 파일에 다시 넣지 않는다. 상품 행은 읽기만 한다.
-- 아래 EXACT MIGRATION이 주문·결과지 본문이다. 그 객체가 아직 없는 DB에서 전체 실행한다.
-- 마지막 SQLSTATE P0001과 SAJU_ORDERS_PREFLIGHT_OK 예외만 성공이다.
-- 성공 예외 DETAIL의 baseline JSON을 별도로 보관한 뒤 롤백 확인 SQL에 입력한다.
-- 실행 결과 JSON은 커밋하지 않는다.
-- 임시 회원·관리자는 고정 UUID와 example.invalid 메일이며, 같은 트랜잭션에서 지운 뒤 예외로 전부 롤백한다.
-- profile은 가입 트리거가 만들면 그대로 쓰고 없으면 role=user로 넣는다. 임시 관리자만 admin으로 바꾼다.
-- 실제 계정·profile·상품 행은 바꾸지 않는다.
-- 실행 역할은 postgres처럼 anon, authenticated, service_role로 set role 할 수 있어야 한다.
-- 실제 로그인·Auth 세션·Data API 검증이 아니다.
rollback;
begin;

do $prerequisite$
declare
  missing text[] := '{}';
begin
  if to_regclass('public.saju_products') is null then
    missing := array_append(missing, 'public.saju_products');
  end if;
  if to_regprocedure('private.is_admin()') is null then
    missing := array_append(missing, 'private.is_admin()');
  end if;
  if to_regprocedure('private.set_updated_at()') is null then
    missing := array_append(missing, 'private.set_updated_at()');
  end if;
  if to_regclass('auth.users') is null then
    missing := array_append(missing, 'auth.users');
  end if;
  if to_regclass('public.profiles') is null then
    missing := array_append(missing, 'public.profiles');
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
      message = 'SAJU_ORDERS_PREFLIGHT_PREREQUISITE_FAILED: '
        || array_to_string(missing, ', ');
  end if;

  if not (
    select relrowsecurity
    from pg_class
    where oid = 'public.saju_products'::regclass
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_ORDERS_PREFLIGHT_PREREQUISITE_FAILED: public.saju_products RLS 비활성';
  end if;

  if not exists (
    select 1
    from pg_attribute
    where attrelid = 'public.saju_products'::regclass
      and attname = 'slug'
      and atttypid = 'text'::regtype
      and not attisdropped
  ) or not exists (
    select 1
    from pg_attribute
    where attrelid = 'public.saju_products'::regclass
      and attname = 'price'
      and not attisdropped
  ) or not exists (
    select 1
    from pg_attribute
    where attrelid = 'public.saju_products'::regclass
      and attname = 'id'
      and atttypid = 'uuid'::regtype
      and not attisdropped
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_ORDERS_PREFLIGHT_PREREQUISITE_FAILED: saju_products id·slug·price 불일치';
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
  then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_ORDERS_PREFLIGHT_PREREQUISITE_FAILED: saju_products 초기 2행 불일치';
  end if;

  if to_regclass('public.saju_orders') is not null
    or to_regclass('public.saju_reports') is not null
    or to_regclass('private.saju_order_counters') is not null
    or to_regprocedure('private.set_saju_order_no()') is not null
  then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_ORDERS_PREFLIGHT_ALREADY_APPLIED';
  end if;

  if exists (
    select 1
    from auth.users
    where id in (
      'a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1'::uuid,
      'a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2'::uuid
    )
    or email in (
      'saju-orders-member@example.invalid',
      'saju-orders-admin@example.invalid'
    )
  ) or exists (
    select 1
    from public.profiles
    where id in (
      'a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1'::uuid,
      'a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2'::uuid
    )
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_ORDERS_PREFLIGHT_PREREQUISITE_FAILED: 임시 검사 계정을 만들 수 없습니다';
  end if;
end;
$prerequisite$;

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

create temporary table saju_orders_baseline as
select jsonb_build_object(
  'format', 'saju-orders-preflight-v1',
  'eligible', true,
  'state', pg_temp.saju_orders_snapshot()
) as snapshot;

-- BEGIN EXACT MIGRATION
-- AI 사주 결과지 주문과 결과지.
-- 상품 테이블 public.saju_products(20261203130000)가 먼저 적용되어 있어야 한다.
-- 그 테이블은 여기서 만들거나 고치지 않는다.
-- 주문번호 A-YYYYMMDD-NNNN은 쇼핑 주문의 O- 번호와 같이 한국 날짜 기준으로 매긴다.
-- 상품명과 금액은 주문 시점의 스냅샷이다.
do $prerequisite$
declare
  missing text[] := '{}';
begin
  if to_regclass('public.saju_orders') is not null
    or to_regclass('public.saju_reports') is not null
    or to_regclass('private.saju_order_counters') is not null
    or to_regprocedure('private.set_saju_order_no()') is not null
  then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_ORDERS_ALREADY_EXISTS';
  end if;

  if to_regclass('public.saju_products') is null then
    missing := array_append(missing, 'public.saju_products');
  end if;
  if to_regprocedure('private.is_admin()') is null then
    missing := array_append(missing, 'private.is_admin()');
  end if;
  if to_regprocedure('private.set_updated_at()') is null then
    missing := array_append(missing, 'private.set_updated_at()');
  end if;
  if to_regclass('auth.users') is null then
    missing := array_append(missing, 'auth.users');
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
      message = 'SAJU_ORDERS_PREREQUISITE_FAILED: '
        || array_to_string(missing, ', ');
  end if;

  if not (
    select relrowsecurity
    from pg_class
    where oid = 'public.saju_products'::regclass
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_ORDERS_PREREQUISITE_FAILED: public.saju_products RLS 비활성';
  end if;
end;
$prerequisite$;

create table private.saju_order_counters (
  day date primary key,
  last_no integer not null check (last_no > 0)
);

create table public.saju_orders (
  id uuid primary key default gen_random_uuid(),
  order_no text unique not null constraint saju_orders_order_no_check
    check (
      order_no
        ~ '^A-[0-9]{8}-([0-9]{3}[1-9]|[0-9]{2}[1-9][0-9]|[0-9][1-9][0-9]{2}|[1-9][0-9]{3,9})$'
    ),
  request_key uuid unique not null,
  product_id uuid not null references public.saju_products(id) on delete restrict,
  product_name text not null constraint saju_orders_product_name_check
    check (
      product_name = btrim(product_name)
      and product_name ~ '[^[:space:]]'
      and char_length(product_name) <= 100
    ),
  amount integer not null constraint saju_orders_amount_check
    check (amount between 1 and 10000000),
  target_year smallint constraint saju_orders_target_year_check
    check (target_year is null or target_year between 2026 and 2100),
  user_id uuid references auth.users(id) on delete set null,
  customer_name text not null constraint saju_orders_customer_name_check
    check (
      customer_name = btrim(customer_name)
      and customer_name ~ '[^[:space:]]'
      and char_length(customer_name) <= 30
    ),
  customer_phone text not null constraint saju_orders_customer_phone_check
    check (customer_phone ~ '^010-[0-9]{4}-[0-9]{4}$'),
  gender text not null constraint saju_orders_gender_check
    check (gender in ('female', 'male')),
  birth_input jsonb not null constraint saju_orders_birth_input_check
    check (jsonb_typeof(birth_input) = 'object'),
  chart jsonb not null constraint saju_orders_chart_check
    check (jsonb_typeof(chart) = 'object'),
  chart_version text not null constraint saju_orders_chart_version_check
    check (char_length(chart_version) between 1 and 40),
  payment_status text not null default 'pending'
    constraint saju_orders_payment_status_check
    check (payment_status in ('pending', 'paid', 'cancelled', 'refunded')),
  payment_method text not null constraint saju_orders_payment_method_check
    check (payment_method in ('portone_test', 'bank_transfer')),
  payment_id text unique constraint saju_orders_payment_id_check
    check (
      payment_id is null
      or char_length(payment_id) between 1 and 200
    ),
  paid_at timestamptz,
  report_status text not null default 'none'
    constraint saju_orders_report_status_check
    check (report_status in ('none', 'generating', 'ready', 'failed')),
  expires_at timestamptz,
  consent_at timestamptz not null,
  consent_version text not null constraint saju_orders_consent_version_check
    check (char_length(consent_version) between 1 and 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint saju_orders_paid_at_check check (
    (payment_status <> 'paid' or paid_at is not null)
    and (expires_at is null or paid_at is not null)
  )
);

create table public.saju_reports (
  order_id uuid primary key references public.saju_orders(id) on delete cascade,
  content jsonb not null constraint saju_reports_content_check
    check (jsonb_typeof(content) = 'object'),
  provider text not null constraint saju_reports_provider_check
    check (provider in ('gemini', 'openai', 'mock')),
  model text not null constraint saju_reports_model_check
    check (char_length(model) between 1 and 100),
  input_tokens integer not null constraint saju_reports_input_tokens_check
    check (input_tokens >= 0),
  output_tokens integer not null constraint saju_reports_output_tokens_check
    check (output_tokens >= 0),
  cost_usd numeric(12, 6) constraint saju_reports_cost_usd_check
    check (cost_usd is null or cost_usd >= 0),
  prompt_version text not null constraint saju_reports_prompt_version_check
    check (char_length(prompt_version) between 1 and 40),
  created_at timestamptz not null default now()
);

create index saju_orders_user_id_idx
on public.saju_orders (user_id);

create index saju_orders_customer_phone_idx
on public.saju_orders (customer_phone);

create index saju_orders_created_at_idx
on public.saju_orders (created_at desc);

-- 번호 함수는 소유자 권한으로 카운터만 갱신한다.
-- 주문을 넣는 service_role에는 카운터 테이블 권한을 주지 않는다.
-- 트리거 실행에 필요한 함수 권한은 테이블 소유자에게 있다.
create function private.set_saju_order_no()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  order_day date := (pg_catalog.now() at time zone 'Asia/Seoul')::date;
  next_no integer;
begin
  if new.order_no is null then
    insert into private.saju_order_counters (day, last_no)
    values (order_day, 1)
    on conflict (day) do update
      set last_no = private.saju_order_counters.last_no + 1
    returning last_no into next_no;

    new.order_no := 'A-'
      || pg_catalog.to_char(order_day, 'YYYYMMDD')
      || '-'
      || pg_catalog.lpad(
        next_no::text,
        pg_catalog.greatest(4, pg_catalog.length(next_no::text)),
        '0'
      );
  end if;
  return new;
end;
$$;

create trigger saju_orders_set_order_no
before insert on public.saju_orders
for each row execute function private.set_saju_order_no();

create trigger saju_orders_set_updated_at
before update on public.saju_orders
for each row execute function private.set_updated_at();

alter table public.saju_orders enable row level security;
alter table public.saju_reports enable row level security;
alter table private.saju_order_counters enable row level security;

create policy saju_orders_select_own_or_admin
on public.saju_orders
for select
to authenticated
using (
  user_id = (select auth.uid())
  or (select private.is_admin())
);

create policy saju_orders_update_status_admin
on public.saju_orders
for update
to authenticated
using ((select private.is_admin()))
with check ((select private.is_admin()));

create policy saju_reports_select_own_or_admin
on public.saju_reports
for select
to authenticated
using (
  exists (
    select 1
    from public.saju_orders as member_order
    where member_order.id = order_id
      and (
        member_order.user_id = (select auth.uid())
        or (select private.is_admin())
      )
  )
);

revoke all on private.saju_order_counters
from public, anon, authenticated, service_role;
revoke all on public.saju_orders, public.saju_reports
from public, anon, authenticated, service_role;

grant select on public.saju_orders, public.saju_reports to authenticated;
grant update (payment_status, report_status)
on public.saju_orders to authenticated;

grant select, insert, update
on public.saju_orders, public.saju_reports to service_role;

revoke all on function private.set_saju_order_no()
from public, anon, authenticated, service_role;
-- END EXACT MIGRATION

create function pg_temp.saju_orders_assert(ok boolean, label text)
returns void
language plpgsql
security invoker
as $$
begin
  if ok is distinct from true then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_ORDERS_ASSERT_FAILED: ' || label;
  end if;
end;
$$;

create function pg_temp.saju_orders_expected_error(
  command text,
  expected_state text,
  label text
)
returns void
language plpgsql
security invoker
as $$
begin
  begin
    execute command;
  exception when others then
    if sqlstate <> expected_state then
      raise;
    end if;
    return;
  end;
  raise exception using
    errcode = 'P0001',
    message = 'SAJU_ORDERS_EXPECTED_ERROR_MISSING: ' || label;
end;
$$;

create function pg_temp.saju_orders_no_rows(command text, label text)
returns void
language plpgsql
security invoker
as $$
declare
  affected integer;
begin
  execute command;
  get diagnostics affected = row_count;
  if affected <> 0 then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_ORDERS_EXPECTED_NO_ROWS: ' || label;
  end if;
end;
$$;

create function pg_temp.saju_orders_insert(
  p_request_key uuid,
  p_actor text,
  p_name text,
  p_phone text,
  p_gender text,
  p_method text,
  p_target_year smallint,
  p_birth jsonb,
  p_chart jsonb,
  p_status text,
  p_paid_at timestamptz,
  p_expires_at timestamptz
)
returns void
language plpgsql
security invoker
set search_path = pg_temp, public, pg_catalog
as $$
begin
  insert into public.saju_orders (
    request_key,
    product_id,
    product_name,
    amount,
    target_year,
    user_id,
    customer_name,
    customer_phone,
    gender,
    birth_input,
    chart,
    chart_version,
    payment_method,
    payment_status,
    paid_at,
    expires_at,
    consent_at,
    consent_version
  )
  select
    p_request_key,
    product.id,
    '연애결혼 결과지',
    39800,
    p_target_year,
    (select actor.id from saju_order_actors as actor where actor.kind = p_actor),
    p_name,
    p_phone,
    p_gender,
    p_birth,
    p_chart,
    'chart-v1',
    p_method,
    p_status,
    p_paid_at,
    p_expires_at,
    pg_catalog.now(),
    'consent-v1'
  from saju_order_product as product;
end;
$$;

grant execute on function pg_temp.saju_orders_assert(boolean, text)
to anon, authenticated, service_role;
grant execute on function pg_temp.saju_orders_expected_error(text, text, text)
to anon, authenticated, service_role;
grant execute on function pg_temp.saju_orders_no_rows(text, text)
to anon, authenticated, service_role;
grant execute on function pg_temp.saju_orders_insert(
  uuid, text, text, text, text, text, smallint, jsonb, jsonb, text, timestamptz, timestamptz
) to service_role;

select pg_temp.saju_orders_assert(
  (
    select relrowsecurity
    from pg_class
    where oid = 'public.saju_orders'::regclass
  )
  and (
    select relrowsecurity
    from pg_class
    where oid = 'public.saju_reports'::regclass
  )
  and (
    select relrowsecurity
    from pg_class
    where oid = 'private.saju_order_counters'::regclass
  )
  and to_regclass('public.saju_orders_user_id_idx') is not null
  and to_regclass('public.saju_orders_customer_phone_idx') is not null
  and to_regclass('public.saju_orders_created_at_idx') is not null
  and (
    select count(*) = 3
    from pg_policies
    where schemaname = 'public'
      and policyname in (
        'saju_orders_select_own_or_admin',
        'saju_orders_update_status_admin',
        'saju_reports_select_own_or_admin'
      )
      and 'authenticated' = any (roles)
  )
  and (
    select count(*) = 23
    from pg_constraint
    where conname in (
      'saju_orders_order_no_check',
      'saju_orders_product_name_check',
      'saju_orders_amount_check',
      'saju_orders_target_year_check',
      'saju_orders_customer_name_check',
      'saju_orders_customer_phone_check',
      'saju_orders_gender_check',
      'saju_orders_birth_input_check',
      'saju_orders_chart_check',
      'saju_orders_chart_version_check',
      'saju_orders_payment_status_check',
      'saju_orders_payment_method_check',
      'saju_orders_payment_id_check',
      'saju_orders_report_status_check',
      'saju_orders_consent_version_check',
      'saju_orders_paid_at_check',
      'saju_reports_content_check',
      'saju_reports_provider_check',
      'saju_reports_model_check',
      'saju_reports_input_tokens_check',
      'saju_reports_output_tokens_check',
      'saju_reports_cost_usd_check',
      'saju_reports_prompt_version_check'
    )
  ),
  '제약·정책·RLS'
);
select pg_temp.saju_orders_assert(
  has_table_privilege('service_role', 'public.saju_orders', 'SELECT')
  and has_table_privilege('service_role', 'public.saju_orders', 'INSERT')
  and has_table_privilege('service_role', 'public.saju_orders', 'UPDATE')
  and has_table_privilege('service_role', 'public.saju_orders', 'DELETE') is not true
  and has_table_privilege('service_role', 'public.saju_reports', 'SELECT')
  and has_table_privilege('service_role', 'public.saju_reports', 'INSERT')
  and has_table_privilege('service_role', 'public.saju_reports', 'UPDATE')
  and has_table_privilege('service_role', 'public.saju_reports', 'DELETE') is not true
  and has_table_privilege('anon', 'public.saju_orders', 'SELECT') is not true
  and has_table_privilege('anon', 'public.saju_orders', 'INSERT') is not true
  and has_table_privilege('anon', 'public.saju_orders', 'UPDATE') is not true
  and has_table_privilege('anon', 'public.saju_orders', 'DELETE') is not true
  and has_table_privilege('anon', 'public.saju_reports', 'SELECT') is not true
  and has_table_privilege('anon', 'public.saju_reports', 'INSERT') is not true
  and has_table_privilege('anon', 'public.saju_reports', 'UPDATE') is not true
  and has_table_privilege('anon', 'public.saju_reports', 'DELETE') is not true
  and has_table_privilege('authenticated', 'public.saju_orders', 'SELECT')
  and has_table_privilege('authenticated', 'public.saju_orders', 'INSERT') is not true
  and has_table_privilege('authenticated', 'public.saju_orders', 'DELETE') is not true
  and has_table_privilege('authenticated', 'public.saju_reports', 'SELECT')
  and has_table_privilege('authenticated', 'public.saju_reports', 'INSERT') is not true
  and has_table_privilege('authenticated', 'public.saju_reports', 'UPDATE') is not true
  and has_table_privilege('authenticated', 'public.saju_reports', 'DELETE') is not true
  and has_column_privilege(
    'authenticated', 'public.saju_orders', 'payment_status', 'UPDATE'
  )
  and has_column_privilege(
    'authenticated', 'public.saju_orders', 'report_status', 'UPDATE'
  )
  and has_column_privilege(
    'authenticated', 'public.saju_orders', 'customer_name', 'UPDATE'
  ) is not true
  and has_column_privilege(
    'authenticated', 'public.saju_orders', 'amount', 'UPDATE'
  ) is not true
  and has_column_privilege(
    'authenticated', 'public.saju_orders', 'paid_at', 'UPDATE'
  ) is not true
  and has_column_privilege(
    'authenticated', 'public.saju_orders', 'order_no', 'UPDATE'
  ) is not true
  and has_table_privilege('anon', 'private.saju_order_counters', 'SELECT') is not true
  and has_table_privilege('authenticated', 'private.saju_order_counters', 'SELECT') is not true
  and has_table_privilege('service_role', 'private.saju_order_counters', 'INSERT') is not true
  and has_function_privilege(
    'anon', 'private.set_saju_order_no()', 'EXECUTE'
  ) is not true
  and has_function_privilege(
    'authenticated', 'private.set_saju_order_no()', 'EXECUTE'
  ) is not true
  and has_function_privilege(
    'service_role', 'private.set_saju_order_no()', 'EXECUTE'
  ) is not true
  and (
    select rolbypassrls
    from pg_roles
    where rolname = 'service_role'
  ),
  '역할 권한'
);

create temporary table saju_order_actors (
  kind text primary key,
  id uuid not null unique
);
insert into saju_order_actors (kind, id)
values
  ('member', 'a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1'),
  ('admin', 'a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2');

create temporary table saju_order_product (
  id uuid primary key
);
insert into saju_order_product (id)
select id
from public.saju_products
where slug = 'love-marriage';

grant select on saju_order_actors, saju_order_product
to anon, authenticated, service_role;

select pg_temp.saju_orders_assert(
  (select count(*) = 1 from saju_order_product),
  'love-marriage 상품'
);

insert into auth.users (id, email)
values
  ('a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1', 'saju-orders-member@example.invalid'),
  ('a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2', 'saju-orders-admin@example.invalid');

insert into public.profiles (id, role)
select actor.id, 'user'
from saju_order_actors as actor
where not exists (
  select 1
  from public.profiles as profile
  where profile.id = actor.id
);

update public.profiles
set role = 'admin'
where id = 'a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2'::uuid;

do $temp_profiles$
begin
  if (
    select role
    from public.profiles
    where id = 'a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1'::uuid
  ) is distinct from 'user'
  or (
    select role
    from public.profiles
    where id = 'a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2'::uuid
  ) is distinct from 'admin'
  then
    raise exception using
      errcode = 'P0001',
      message = 'SAJU_ORDERS_PREFLIGHT_PREREQUISITE_FAILED: 임시 profile 역할 불일치';
  end if;
end;
$temp_profiles$;

set local role service_role;
select pg_temp.saju_orders_insert(
  'b1000000-0000-4000-8000-000000000001'::uuid,
  'member',
  '검사회원',
  '010-0000-0001',
  'female',
  'portone_test',
  null::smallint,
  '{"kind":"test"}'::jsonb,
  '{"kind":"test"}'::jsonb,
  'pending',
  null::timestamptz,
  null::timestamptz
);
select pg_temp.saju_orders_insert(
  'b1000000-0000-4000-8000-000000000002'::uuid,
  'admin',
  '검사관리자',
  '010-0000-0002',
  'male',
  'bank_transfer',
  2026,
  '{"kind":"test"}'::jsonb,
  '{"kind":"test"}'::jsonb,
  'pending',
  null::timestamptz,
  null::timestamptz
);
select pg_temp.saju_orders_assert(
  (
    select order_no
    from public.saju_orders
    where request_key = 'b1000000-0000-4000-8000-000000000001'::uuid
  ) = 'A-' || to_char((now() at time zone 'Asia/Seoul')::date, 'YYYYMMDD') || '-0001'
  and (
    select order_no
    from public.saju_orders
    where request_key = 'b1000000-0000-4000-8000-000000000002'::uuid
  ) = 'A-' || to_char((now() at time zone 'Asia/Seoul')::date, 'YYYYMMDD') || '-0002',
  '주문번호 A-오늘-0001, 0002'
);
insert into public.saju_reports (
  order_id,
  content,
  provider,
  model,
  input_tokens,
  output_tokens,
  cost_usd,
  prompt_version
)
select
  id,
  '{"summary":"test"}'::jsonb,
  'mock',
  'mock-saju',
  0,
  0,
  null,
  'prompt-v1'
from public.saju_orders;
select pg_temp.saju_orders_assert(
  (select count(*) = 2 from public.saju_reports),
  '결과지 2건'
);
reset role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);

select pg_temp.saju_orders_assert(
  (select count(*) = 1 and bool_and(last_no = 2) from private.saju_order_counters),
  '한국 날짜 카운터 2'
);

set local role anon;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);
select pg_temp.saju_orders_expected_error(
  'select id from public.saju_orders',
  '42501',
  '익명 주문 조회 차단'
);
select pg_temp.saju_orders_expected_error(
  'select order_id from public.saju_reports',
  '42501',
  '익명 결과지 조회 차단'
);
reset role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  (select id::text from saju_order_actors where kind = 'member'),
  true
);
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', (select id::text from saju_order_actors where kind = 'member'),
    'role', 'authenticated'
  )::text,
  true
);
select pg_temp.saju_orders_assert(
  (select count(*) = 1 from public.saju_orders)
  and (
    select user_id = (select id from saju_order_actors where kind = 'member')
    from public.saju_orders
  )
  and (select count(*) = 1 from public.saju_reports),
  '회원은 본인 주문과 결과지만 본다'
);
select pg_temp.saju_orders_no_rows(
  $cmd$
    update public.saju_orders
    set payment_status = 'cancelled', report_status = 'failed'
  $cmd$,
  '일반 회원 주문 변경 0행'
);
select pg_temp.saju_orders_expected_error(
  $cmd$update public.saju_orders set customer_name = '변경'$cmd$,
  '42501',
  '일반 회원 이름 변경 거부'
);
select pg_temp.saju_orders_expected_error(
  $cmd$update public.saju_reports set model = '변경'$cmd$,
  '42501',
  '일반 회원 결과지 변경 거부'
);
reset role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  (select id::text from saju_order_actors where kind = 'admin'),
  true
);
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', (select id::text from saju_order_actors where kind = 'admin'),
    'role', 'authenticated'
  )::text,
  true
);
select pg_temp.saju_orders_assert(
  (select count(*) = 2 from public.saju_orders)
  and (select count(*) = 2 from public.saju_reports),
  '관리자는 주문과 결과지를 모두 본다'
);
update public.saju_orders
set report_status = 'generating';
select pg_temp.saju_orders_assert(
  (select count(*) = 2 from public.saju_orders where report_status = 'generating'),
  '관리자 결과 상태 변경'
);
select pg_temp.saju_orders_expected_error(
  $cmd$update public.saju_orders set customer_name = '변경'$cmd$,
  '42501',
  '관리자 이름 변경 거부'
);
reset role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);

set local role service_role;
select pg_temp.saju_orders_expected_error(
  $cmd$
    select pg_temp.saju_orders_insert(
      'b1000000-0000-4000-8000-000000000011'::uuid,
      'member',
      '검사회원',
      '010-000-0001',
      'female',
      'portone_test',
      null::smallint,
      '{"kind":"test"}'::jsonb,
      '{"kind":"test"}'::jsonb,
      'pending',
      null::timestamptz,
      null::timestamptz
    )
  $cmd$,
  '23514',
  '잘못된 전화번호 거부'
);
select pg_temp.saju_orders_expected_error(
  $cmd$
    select pg_temp.saju_orders_insert(
      'b1000000-0000-4000-8000-000000000012'::uuid,
      'member',
      '검사회원',
      '010-0000-0001',
      'other',
      'portone_test',
      null::smallint,
      '{"kind":"test"}'::jsonb,
      '{"kind":"test"}'::jsonb,
      'pending',
      null::timestamptz,
      null::timestamptz
    )
  $cmd$,
  '23514',
  '잘못된 성별 거부'
);
select pg_temp.saju_orders_expected_error(
  $cmd$
    select pg_temp.saju_orders_insert(
      'b1000000-0000-4000-8000-000000000013'::uuid,
      'member',
      '검사회원',
      '010-0000-0001',
      'female',
      'portone_test',
      null::smallint,
      '{"kind":"test"}'::jsonb,
      '{"kind":"test"}'::jsonb,
      'paid',
      null::timestamptz,
      null::timestamptz
    )
  $cmd$,
  '23514',
  'paid_at 없는 결제 완료 거부'
);
select pg_temp.saju_orders_expected_error(
  $cmd$
    select pg_temp.saju_orders_insert(
      'b1000000-0000-4000-8000-000000000014'::uuid,
      'member',
      '검사회원',
      '010-0000-0001',
      'female',
      'portone_test',
      null::smallint,
      '{"kind":"test"}'::jsonb,
      '{"kind":"test"}'::jsonb,
      'pending',
      null::timestamptz,
      pg_catalog.now()
    )
  $cmd$,
  '23514',
  '만료 시각만 있는 주문 거부'
);
select pg_temp.saju_orders_expected_error(
  $cmd$
    select pg_temp.saju_orders_insert(
      'b1000000-0000-4000-8000-000000000015'::uuid,
      'member',
      '검사회원',
      '010-0000-0001',
      'female',
      'portone_test',
      null::smallint,
      '[]'::jsonb,
      '{"kind":"test"}'::jsonb,
      'pending',
      null::timestamptz,
      null::timestamptz
    )
  $cmd$,
  '23514',
  'birth_input 배열 거부'
);
select pg_temp.saju_orders_expected_error(
  $cmd$
    select pg_temp.saju_orders_insert(
      'b1000000-0000-4000-8000-000000000016'::uuid,
      'member',
      '검사회원',
      '010-0000-0001',
      'female',
      'portone_test',
      null::smallint,
      '{"kind":"test"}'::jsonb,
      '[]'::jsonb,
      'pending',
      null::timestamptz,
      null::timestamptz
    )
  $cmd$,
  '23514',
  'chart 배열 거부'
);
select pg_temp.saju_orders_expected_error(
  'delete from public.saju_orders',
  '42501',
  'service_role 주문 삭제 거부'
);
reset role;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);

delete from auth.users
where id in (
  'a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1'::uuid,
  'a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2'::uuid
)
or email in (
  'saju-orders-member@example.invalid',
  'saju-orders-admin@example.invalid'
);
select pg_temp.saju_orders_assert(
  (
    select count(*) = 0
    from auth.users
    where id in (
      'a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1'::uuid,
      'a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2'::uuid
    )
    or email in (
      'saju-orders-member@example.invalid',
      'saju-orders-admin@example.invalid'
    )
  )
  and (
    select count(*) = 0
    from public.profiles
    where id in (
      'a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1'::uuid,
      'a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2'::uuid
    )
  ),
  '임시 사용자·profile을 원본 보존 검사 전에 제거'
);
select pg_temp.saju_orders_assert(
  pg_temp.saju_orders_snapshot() = (
    select snapshot->'state'
    from saju_orders_baseline
  ),
  'saju_products·인증 사용자·profile 원본 보존'
);

do $success$
declare
  baseline jsonb;
begin
  select snapshot into baseline from saju_orders_baseline;
  raise exception using
    errcode = 'P0001',
    message = 'SAJU_ORDERS_PREFLIGHT_OK: 주문번호 2건, 익명 조회 차단, 회원 본인 주문·결과지, 관리자 전체 조회와 상태 변경, 일반 회원 변경 거부, 전화번호·성별·paid_at 제약 통과. 테스트 행은 의도된 전체 롤백으로 제거됨. 실제 로그인·Auth 세션·Data API 검증이 아니다. 회원과 관리자는 임시 auth.users·profile의 DB 역할 검사다.',
    detail = baseline::text;
end;
$success$;
