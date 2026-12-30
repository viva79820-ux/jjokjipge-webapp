-- 결과지 주문과 같은 서울 날짜별 카운터를 쓰되, 충전 번호는 별도로 센다.
create table private.point_charge_order_counters (
  day date primary key,
  last_no integer not null check (last_no > 0)
);

alter table private.point_charge_order_counters enable row level security;
revoke all on private.point_charge_order_counters from public, anon, authenticated, service_role;

create function private.is_valid_point_charge_depositor_name(p_name text)
returns boolean
language sql
immutable
strict
set search_path = ''
as $$
  select pg_catalog.char_length(p_name) between 1 and 20
    and p_name = pg_catalog.btrim(
      p_name, U&'\0009\000A\000B\000C\000D\0020\0085\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'
    )
    and p_name collate pg_catalog."C" !~ U&'[[:cntrl:]\007F-\009F\2028\2029]'
    -- 공백과 폭이 없는 문자만으로는 입금자를 식별할 수 없다.
    and p_name collate pg_catalog."C" ~ (
      U&'[^[:space:]\00A0\00AD\034F\061C\115F\1160\1680\17B4-\17B5\180B-\180F\2000-\200F\2028-\202F'
      || U&'\205F-\206F\2800\3000\3164\FE00-\FE0F\FEFF\FFA0\FFF0-\FFF8'
      || U&'\+01BCA0-\+01BCA3\+01D173-\+01D17A\+0E0000-\+0E0FFF]'
    );
$$;

revoke all on function private.is_valid_point_charge_depositor_name(text)
from public, anon, authenticated, service_role;

create table public.point_charge_orders (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  order_no text unique not null constraint point_charge_orders_order_no_check
    check (
      order_no ~ '^P-[0-9]{8}-([0-9]{3}[1-9]|[0-9]{2}[1-9][0-9]|[0-9][1-9][0-9]{2}|[1-9][0-9]{3,9})$'
    ),
  request_key uuid unique not null,
  user_id uuid references auth.users (id) on delete set null,
  amount integer not null check (amount in (10000, 30000, 50000, 100000)),
  bonus_percent integer not null check (bonus_percent between 0 and 30),
  bonus_points integer not null check (bonus_points = amount * bonus_percent / 100),
  payment_method text not null default 'bank_transfer' check (payment_method = 'bank_transfer'),
  payment_status text not null default 'pending',
  depositor_name text not null check (private.is_valid_point_charge_depositor_name(depositor_name)),
  deposit_due_at timestamptz not null,
  paid_at timestamptz,
  -- 처리 당시 관리자 식별자를 보관한다. 관리자 탈퇴로 기록을 바꾸지 않는다.
  deposit_confirmed_by uuid,
  cancelled_at timestamptz,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  constraint point_charge_orders_timestamps_check check (
    pg_catalog.isfinite(created_at) and pg_catalog.isfinite(updated_at)
    and updated_at >= created_at
    and pg_catalog.isfinite(deposit_due_at)
    and deposit_due_at = created_at + interval '24 hours'
  ),
  constraint point_charge_orders_status_check check (
    case payment_status
      when 'pending' then
        paid_at is null and deposit_confirmed_by is null and cancelled_at is null
      when 'paid' then
        paid_at is not null and pg_catalog.isfinite(paid_at)
        and paid_at >= created_at and paid_at <= updated_at
        and paid_at < deposit_due_at + interval '72 hours'
        and deposit_confirmed_by is not null and cancelled_at is null
      when 'cancelled' then
        cancelled_at is not null and pg_catalog.isfinite(cancelled_at)
        and cancelled_at >= created_at and cancelled_at <= updated_at
        and paid_at is null and deposit_confirmed_by is null
      else false
    end
  )
);

create index point_charge_orders_user_id_idx on public.point_charge_orders (user_id);
create index point_charge_orders_pending_due_idx on public.point_charge_orders (deposit_due_at, id)
where payment_status = 'pending';

alter table public.point_charge_orders enable row level security;

create policy point_charge_orders_member_admin_read on public.point_charge_orders
for select to authenticated
using (user_id = (select auth.uid()) or (select private.is_admin()));

create policy point_charge_orders_service_read on public.point_charge_orders
for select to service_role using (true);

revoke all on public.point_charge_orders from public, anon, authenticated, service_role;

-- 관리자 세션도 authenticated를 쓰므로 민감한 두 칸은 서버에서만 읽는다.
grant select (
  id, order_no, user_id, amount, bonus_percent, bonus_points, payment_method, payment_status,
  depositor_name, deposit_due_at, paid_at, cancelled_at, created_at, updated_at
) on public.point_charge_orders to authenticated;
grant select on public.point_charge_orders to service_role;

create function public.create_point_charge_order(
  p_request_key uuid,
  p_user_id uuid,
  p_amount integer,
  p_expected_bonus_points integer,
  p_depositor_name text
)
returns table (
  order_id uuid, order_no text, amount integer, bonus_points integer,
  deposit_due_at timestamptz, replayed boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.point_charge_orders%rowtype;
  v_member_exists boolean;
  v_bonus_percent integer;
  v_bonus_points integer;
  v_created_at timestamptz;
  v_order_day date;
  v_next_no integer;
begin
  if p_request_key is null or p_user_id is null
    or p_amount is null or p_amount not in (10000, 30000, 50000, 100000)
    or p_expected_bonus_points is null or p_expected_bonus_points < 0
    or p_depositor_name is null or not private.is_valid_point_charge_depositor_name(p_depositor_name)
  then
    raise exception 'POINT_INVALID_INPUT';
  end if;

  perform 1 from auth.users u where u.id = p_user_id for key share;
  v_member_exists := found;

  -- 첫 요청이 아직 커밋되지 않았으면 설정 검사보다 재요청 판정을 먼저 한다.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('point_charge_order:' || p_request_key::text, 0)
  );
  select o.* into v_order from public.point_charge_orders o where o.request_key = p_request_key;
  if found then
    if v_order.user_id is distinct from p_user_id or v_order.amount <> p_amount then
      raise exception 'POINT_REQUEST_CONFLICT';
    end if;
    return query select v_order.id, v_order.order_no, v_order.amount,
      v_order.bonus_points, v_order.deposit_due_at, true;
    return;
  end if;

  if not v_member_exists then
    raise exception 'POINT_MEMBER_NOT_FOUND';
  end if;

  select s.value into v_bonus_percent
  from public.point_settings s where s.key = 'bonus_percent_' || p_amount::text
  for share;
  if not found then
    raise exception 'POINT_SETTINGS_MISSING_ROWS';
  end if;

  v_bonus_points := p_amount * v_bonus_percent / 100;
  if v_bonus_points <> p_expected_bonus_points then
    raise exception 'POINT_CHARGE_BONUS_CHANGED';
  end if;

  v_created_at := pg_catalog.clock_timestamp();
  v_order_day := (v_created_at at time zone 'Asia/Seoul')::date;
  insert into private.point_charge_order_counters as c (day, last_no)
  values (v_order_day, 1)
  on conflict (day) do update set last_no = c.last_no + 1
  returning last_no into v_next_no;

  insert into public.point_charge_orders as o (
    order_no, request_key, user_id, amount, bonus_percent, bonus_points,
    depositor_name, deposit_due_at, created_at, updated_at
  ) values (
    'P-' || pg_catalog.to_char(v_order_day, 'YYYYMMDD') || '-'
      || pg_catalog.lpad(v_next_no::text, greatest(4, pg_catalog.length(v_next_no::text)), '0'),
    p_request_key, p_user_id, p_amount, v_bonus_percent, v_bonus_points,
    p_depositor_name, v_created_at + interval '24 hours', v_created_at, v_created_at
  ) returning o.* into v_order;

  return query select v_order.id, v_order.order_no, v_order.amount,
    v_order.bonus_points, v_order.deposit_due_at, false;
end;
$$;

create function public.confirm_point_charge_deposit(p_order_id uuid, p_admin_id uuid)
returns table (order_id uuid, paid_points integer, bonus_points integer, replayed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.point_charge_orders%rowtype;
  v_paid_at timestamptz;
begin
  if not exists (select 1 from public.profiles p where p.id = p_admin_id and p.role = 'admin') then
    raise insufficient_privilege using message = 'POINT_ADMIN_REQUIRED';
  end if;

  -- 탈퇴와 같은 순서: 회원 → 주문 → grant_points 안의 포인트 계정.
  perform 1
  from auth.users u join public.point_charge_orders o on o.user_id = u.id
  where o.id = p_order_id
  for key share of u;
  if not found then
    raise exception 'POINT_CHARGE_INVALID_STATE';
  end if;

  select o.* into v_order from public.point_charge_orders o
  where o.id = p_order_id for no key update;
  if not found or v_order.user_id is null or v_order.payment_status = 'cancelled' then
    raise exception 'POINT_CHARGE_INVALID_STATE';
  end if;
  if v_order.payment_status = 'paid' then
    return query select v_order.id, v_order.amount, v_order.bonus_points, true;
    return;
  end if;

  v_paid_at := pg_catalog.clock_timestamp();
  if v_paid_at >= v_order.deposit_due_at + interval '72 hours' then
    raise exception 'POINT_CHARGE_INVALID_STATE';
  end if;

  update public.point_charge_orders o
  set payment_status = 'paid', paid_at = v_paid_at,
    deposit_confirmed_by = p_admin_id, updated_at = v_paid_at
  where o.id = v_order.id;

  perform public.grant_points(
    v_order.user_id, 'paid', v_order.amount,
    ((v_paid_at at time zone 'Asia/Seoul') + interval '5 years') at time zone 'Asia/Seoul',
    '무통장 포인트 충전', 'point_charge:paid:' || v_order.id, p_admin_id, 'point_charge', v_order.id
  );
  if v_order.bonus_points > 0 then
    perform public.grant_points(
      v_order.user_id, 'free', v_order.bonus_points,
      ((v_paid_at at time zone 'Asia/Seoul') + interval '1 year') at time zone 'Asia/Seoul',
      '포인트 충전 보너스', 'point_charge:free:' || v_order.id, p_admin_id, 'point_charge', v_order.id
    );
  end if;

  return query select v_order.id, v_order.amount, v_order.bonus_points, false;
end;
$$;

create function public.cancel_point_charge_order(p_order_id uuid, p_admin_id uuid)
returns table (order_id uuid, replayed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_cancelled_at timestamptz;
begin
  if not exists (select 1 from public.profiles p where p.id = p_admin_id and p.role = 'admin') then
    raise insufficient_privilege using message = 'POINT_ADMIN_REQUIRED';
  end if;

  -- 회원과 계정을 건드리지 않으므로 탈퇴한 회원의 주문도 취소할 수 있다.
  select o.payment_status into v_status
  from public.point_charge_orders o where o.id = p_order_id for no key update;
  if not found or v_status = 'paid' then
    raise exception 'POINT_CHARGE_INVALID_STATE';
  end if;
  if v_status = 'cancelled' then
    return query select p_order_id, true;
    return;
  end if;

  v_cancelled_at := pg_catalog.clock_timestamp();
  update public.point_charge_orders o
  set payment_status = 'cancelled', cancelled_at = v_cancelled_at, updated_at = v_cancelled_at
  where o.id = p_order_id;
  return query select p_order_id, false;
end;
$$;

create function public.expire_point_charge_orders(p_now timestamptz)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cancelled_count integer;
begin
  if p_now is null or not pg_catalog.isfinite(p_now) then
    raise exception 'POINT_INVALID_INPUT';
  end if;

  -- 확인·탈퇴가 잠근 주문은 다음 실행에서 다시 검사한다.
  with due as (
    select o.id from public.point_charge_orders o
    where o.payment_status = 'pending' and o.deposit_due_at <= p_now - interval '72 hours'
    order by o.deposit_due_at, o.id
    for no key update skip locked
  )
  update public.point_charge_orders o
  set payment_status = 'cancelled', cancelled_at = p_now, updated_at = p_now
  from due where o.id = due.id;
  get diagnostics v_cancelled_count = row_count;
  return v_cancelled_count;
end;
$$;

revoke all on function
  public.create_point_charge_order(uuid, uuid, integer, integer, text),
  public.confirm_point_charge_deposit(uuid, uuid),
  public.cancel_point_charge_order(uuid, uuid),
  public.expire_point_charge_orders(timestamptz)
from public, anon, authenticated, service_role;

grant execute on function
  public.create_point_charge_order(uuid, uuid, integer, integer, text),
  public.confirm_point_charge_deposit(uuid, uuid),
  public.cancel_point_charge_order(uuid, uuid),
  public.expire_point_charge_orders(timestamptz)
to service_role;

-- 되돌리기: 탈퇴한 회원의 주문이나 취소된 주문까지 하나라도 있으면 중단한다.
-- BEGIN ROLLBACK SQL
-- begin;
-- lock table public.point_charge_orders in access exclusive mode;
-- do $guard$
-- begin
--   if exists (select 1 from public.point_charge_orders) then
--     raise exception 'POINT_CHARGE_ROLLBACK_HAS_ORDERS';
--   end if;
-- end;
-- $guard$;
-- drop function public.create_point_charge_order(uuid, uuid, integer, integer, text);
-- drop function public.confirm_point_charge_deposit(uuid, uuid);
-- drop function public.cancel_point_charge_order(uuid, uuid);
-- drop function public.expire_point_charge_orders(timestamptz);
-- drop table public.point_charge_orders, private.point_charge_order_counters;
-- drop function private.is_valid_point_charge_depositor_name(text);
-- commit;
-- END ROLLBACK SQL
