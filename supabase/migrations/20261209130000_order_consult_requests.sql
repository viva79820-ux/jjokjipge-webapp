create function private.is_valid_order_consult_request(
  p_birth_date text,
  p_calendar text,
  p_gender text,
  p_question text,
  p_ordered_at timestamptz
)
returns boolean
language plpgsql
immutable
set search_path = ''
set datestyle = 'ISO, YMD'
as $$
begin
  if not coalesce(
    p_birth_date collate pg_catalog."C" ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'
    and p_birth_date collate pg_catalog."C" >= '1900-01-01'
    and p_birth_date collate pg_catalog."C" < (p_ordered_at at time zone 'Asia/Seoul')::date::text
    and p_calendar in ('solar', 'lunar', 'lunar_leap')
    and p_gender in ('female', 'male')
    and char_length(p_question) between 1 and 500
    and p_question = btrim(
      p_question,
      U&'\0009\000A\000B\000C\000D\0020\0085\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'
    )
    -- 질문 안의 LF와 CRLF를 허용하고 나머지 C0·C1 제어문자를 거절한다.
    and replace(p_question, E'\r\n', E'\n') collate pg_catalog."C"
      !~ U&'[\0001-\0009\000B-\001F\007F-\009F]',
    false
  ) then
    return false;
  end if;

  return case
    when p_calendar = 'solar' then p_birth_date::date is not null
    else right(p_birth_date, 2) <> '31'
  end;
exception when invalid_datetime_format or datetime_field_overflow then
  return false;
end;
$$;

create table public.order_consult_requests (
  order_id uuid primary key references public.orders(id) on delete cascade,
  birth_date text not null,
  calendar text not null,
  birth_time time,
  gender text not null,
  question text not null,
  created_at timestamptz not null default now(),
  constraint order_consult_requests_valid_check check (
    private.is_valid_order_consult_request(birth_date, calendar, gender, question, created_at)
  )
);

create index order_consult_requests_created_at_idx
  on public.order_consult_requests (created_at);

alter table public.order_consult_requests enable row level security;

create policy order_consult_requests_select_admin on public.order_consult_requests
for select to authenticated
using ((select private.is_admin()));

revoke all on table public.order_consult_requests from public, anon, authenticated, service_role;
grant select on table public.order_consult_requests to authenticated;
grant select, delete on table public.order_consult_requests to service_role;

create function private.create_shop_consult_order(
  p_request_key uuid,
  p_user_id uuid,
  p_customer_name text,
  p_customer_phone text,
  p_customer_email text,
  p_postal_code text,
  p_address_line1 text,
  p_address_line2 text,
  p_shipping_fee numeric,
  p_items jsonb,
  p_birth_date text,
  p_calendar text,
  p_birth_time time,
  p_gender text,
  p_question text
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
  v_order record;
  v_order_id uuid;
  v_created_at timestamptz;
  v_requires_shipping boolean;
begin
  begin
    select * into strict v_order
    from private.create_shop_order(
      p_request_key, p_user_id, p_customer_name, p_customer_phone, p_customer_email,
      p_postal_code, p_address_line1, p_address_line2, p_shipping_fee, p_items
    );
  exception when raise_exception then
    -- 혼합 주문과 주소 없이 들어온 배송 주문은 기존 함수에서 먼저 거절된다.
    if sqlerrm = 'SHOP_ORDER_MIXED_SHIPPING'
      or (
        sqlerrm = 'ORDER_INPUT_INVALID'
        and p_postal_code is null
        and p_address_line1 is null
        and p_address_line2 is null
        and p_shipping_fee = 0
        and exists (
          select 1
          from jsonb_array_elements(case
            when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb
          end) item
          join public.products p on p.id = case
            when item->>'product_id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            then (item->>'product_id')::uuid
          end
          where p.requires_shipping
        )
      )
    then
      raise exception using errcode = 'P0001', message = 'SHOP_CONSULT_REQUIRES_NO_SHIPPING';
    end if;
    raise;
  end;

  select o.id, o.created_at, o.requires_shipping
  into strict v_order_id, v_created_at, v_requires_shipping
  from public.orders o
  where o.request_key = p_request_key;

  if v_requires_shipping then
    raise exception using errcode = 'P0001', message = 'SHOP_CONSULT_REQUIRES_NO_SHIPPING';
  end if;

  if not private.is_valid_order_consult_request(
    p_birth_date, p_calendar, p_gender, p_question, v_created_at
  ) then
    raise exception using errcode = 'P0001', message = 'ORDER_CONSULT_INVALID';
  end if;

  if v_order.replayed then
    -- 기존 일반 주문과 이미 파기된 상담 정보에는 재전송으로 정보를 붙이지 않는다.
    if not exists (
      select 1 from public.order_consult_requests r
      where r.order_id = v_order_id
        and (r.birth_date, r.calendar, r.birth_time, r.gender, r.question)
          is not distinct from (p_birth_date, p_calendar, p_birth_time, p_gender, p_question)
    ) then
      raise exception using errcode = 'P0001', message = 'ORDER_IDEMPOTENCY_CONFLICT';
    end if;
  else
    insert into public.order_consult_requests (
      order_id, birth_date, calendar, birth_time, gender, question, created_at
    ) values (
      v_order_id, p_birth_date, p_calendar, p_birth_time, p_gender, p_question, v_created_at
    );
  end if;

  return query select v_order.order_number, v_order.subtotal_amount,
    v_order.shipping_fee_amount, v_order.total_amount, v_order.order_status, v_order.replayed;
end;
$$;

create function public.create_shop_consult_order(
  p_request_key uuid,
  p_user_id uuid,
  p_customer_name text,
  p_customer_phone text,
  p_customer_email text,
  p_postal_code text,
  p_address_line1 text,
  p_address_line2 text,
  p_shipping_fee numeric,
  p_items jsonb,
  p_birth_date text,
  p_calendar text,
  p_birth_time time,
  p_gender text,
  p_question text
)
returns table (
  order_number text,
  subtotal_amount numeric,
  shipping_fee_amount numeric,
  total_amount numeric,
  order_status text,
  replayed boolean
)
language sql
security invoker
set search_path = ''
as $$
  select * from private.create_shop_consult_order(
    p_request_key, p_user_id, p_customer_name, p_customer_phone, p_customer_email,
    p_postal_code, p_address_line1, p_address_line2, p_shipping_fee, p_items,
    p_birth_date, p_calendar, p_birth_time, p_gender, p_question
  );
$$;

-- 앱 cron은 주문일로부터 1년이 지난 행을 파기하도록 기준 시각을 넘긴다.
create function public.purge_order_consult_requests(p_before timestamptz)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  delete from public.order_consult_requests where created_at < p_before;
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function private.is_valid_order_consult_request(text, text, text, text, timestamptz),
  private.create_shop_consult_order(uuid, uuid, text, text, text, text, text, text, numeric, jsonb, text, text, time, text, text),
  public.create_shop_consult_order(uuid, uuid, text, text, text, text, text, text, numeric, jsonb, text, text, time, text, text),
  public.purge_order_consult_requests(timestamptz)
from public, anon, authenticated, service_role;

grant execute on function
  private.create_shop_consult_order(uuid, uuid, text, text, text, text, text, text, numeric, jsonb, text, text, time, text, text),
  public.create_shop_consult_order(uuid, uuid, text, text, text, text, text, text, numeric, jsonb, text, text, time, text, text),
  public.purge_order_consult_requests(timestamptz)
to service_role;

-- 되돌리기
-- 1. 상담 주문 접수와 앱의 파기 cron 호출을 중지한다.
-- 2. 트랜잭션을 시작하고 public.create_shop_consult_order와 private.create_shop_consult_order를
--    공개 함수부터 차례로 제거한다. p_birth_date는 text이며 인자 순서는 위 권한 선언과 같다.
-- 3. public.purge_order_consult_requests(timestamptz)를 제거한다.
-- 4. public.order_consult_requests 표를 제거한다. 주의: 저장된 상담 정보가 모두 지워진다.
-- 5. private.is_valid_order_consult_request(text, text, text, text, timestamptz)를 제거하고 커밋한다.
