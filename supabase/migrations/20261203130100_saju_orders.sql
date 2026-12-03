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
