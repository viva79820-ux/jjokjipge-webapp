-- 결과지 무통장입금의 기한, 입금 확인, 자동 취소를 추가한다.
alter table public.saju_orders
  add column depositor_name text,
  add column deposit_due_at timestamptz,
  add column deposit_confirmed_by uuid,
  add constraint saju_orders_deposit_due_at_check check (
    payment_method <> 'bank_transfer'
    or deposit_due_at is null
    or (
      pg_catalog.isfinite(deposit_due_at)
      and deposit_due_at > created_at
      and deposit_due_at <= created_at + interval '24 hours'
    )
  ),
  add constraint saju_orders_depositor_name_check check (
    payment_method <> 'bank_transfer' or deposit_due_at is null
    or (depositor_name is not null and depositor_name ~ '[^[:space:]]')
    or (
      depositor_name is null and (
        payment_status = 'cancelled'
        or (payment_status in ('paid', 'refunded') and personal_purged_at is not null)
      )
    )
  ),
  add constraint saju_orders_deposit_payment_check check (
    case
      when payment_method <> 'bank_transfer' then
        pg_catalog.num_nonnulls(depositor_name, deposit_due_at, deposit_confirmed_by) = 0
      when deposit_due_at is null then
        depositor_name is null
        and (deposit_confirmed_by is null or payment_status in ('paid', 'refunded'))
      else
        payment_id is null and case
          when payment_status in ('paid', 'refunded') then
            deposit_confirmed_by is not null
            and paid_at is not null and pg_catalog.isfinite(paid_at)
            and expires_at is not null and pg_catalog.isfinite(expires_at)
          else deposit_confirmed_by is null and paid_at is null
        end
    end
  );

-- 기존 무통장 주문은 기한 없이 보관·파기할 수 있다. 새 무통장 주문과 수단 전환에는 기한이 필수다.
create function private.require_saju_order_deposit_due_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.payment_method = 'bank_transfer' and new.deposit_due_at is null then
    if tg_op = 'INSERT'
      or old.payment_method <> 'bank_transfer'
      or old.deposit_due_at is not null
    then
      raise check_violation using
        message = 'SAJU_ORDER_DEPOSIT_DUE_REQUIRED',
        constraint = 'saju_orders_deposit_due_at_check';
    end if;
  end if;
  return new;
end;
$$;

create trigger saju_orders_require_deposit_due_at
before insert or update of payment_method, deposit_due_at on public.saju_orders
for each row execute function private.require_saju_order_deposit_due_at();

create index saju_orders_pending_deposit_due_at_idx
on public.saju_orders (deposit_due_at)
where payment_method = 'bank_transfer' and payment_status = 'pending'
  and deposit_due_at is not null;

create function public.confirm_saju_order_deposit(p_order_id uuid, p_admin_id uuid)
returns table(order_id uuid, payment_status text, newly_paid boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_order public.saju_orders%rowtype;
  confirmed_at timestamptz;
begin
  if not exists (
    select 1 from public.profiles
    where id = p_admin_id and role = 'admin'
  ) then
    raise insufficient_privilege using message = 'SAJU_ORDER_INVALID_ADMIN';
  end if;

  select * into target_order
  from public.saju_orders
  where id = p_order_id
  for no key update;

  if not found then
    raise exception 'SAJU_ORDER_NOT_FOUND';
  end if;

  if target_order.payment_method <> 'bank_transfer' then
    raise exception 'SAJU_ORDER_INVALID_PAYMENT';
  end if;

  if target_order.payment_status = 'paid' then
    return query select target_order.id, target_order.payment_status, false;
    return;
  end if;

  if target_order.payment_status <> 'pending' then
    raise exception 'SAJU_ORDER_NOT_PENDING';
  end if;

  -- 기한이 지났어도 자동 취소 전까지는 실제 입금을 확인할 수 있다.
  confirmed_at := pg_catalog.clock_timestamp();
  update public.saju_orders as orders
  set payment_status = 'paid',
    paid_at = confirmed_at,
    expires_at = ((confirmed_at at time zone 'Asia/Seoul') + interval '1 year') at time zone 'Asia/Seoul',
    deposit_confirmed_by = p_admin_id
  where orders.id = target_order.id;

  return query select target_order.id, 'paid'::text, true;
end;
$$;

create function public.expire_saju_order_deposits(p_now timestamptz)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  cancelled_count integer;
begin
  if p_now is null or not pg_catalog.isfinite(p_now) then
    raise exception 'SAJU_ORDER_INVALID_EXPIRY_TIME';
  end if;

  update public.saju_orders
  set payment_status = 'cancelled'
  where payment_method = 'bank_transfer' and payment_status = 'pending'
    and deposit_due_at <= p_now - interval '72 hours';
  get diagnostics cancelled_count = row_count;
  return cancelled_count;
end;
$$;

revoke all on function private.require_saju_order_deposit_due_at(),
  public.confirm_saju_order_deposit(uuid, uuid), public.expire_saju_order_deposits(timestamptz)
from public, anon, authenticated;

grant execute on function private.require_saju_order_deposit_due_at(),
  public.confirm_saju_order_deposit(uuid, uuid), public.expire_saju_order_deposits(timestamptz)
to service_role;

-- 매일 한 번 서버가 호출한다. 개인정보 본문은 남기지 않고 건수만 돌려준다.
-- 소유자 권한으로 지운다. service_role에는 주문 delete 권한이 없다.
create or replace function public.purge_saju_retention(
  p_now timestamptz default pg_catalog.now()
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  lookup_attempts_deleted integer := 0;
  unpaid_orders_deleted integer := 0;
  personal_purged integer := 0;
  old_orders_deleted integer := 0;
begin
  delete from public.saju_lookup_attempts
  where created_at < p_now - interval '24 hours';
  get diagnostics lookup_attempts_deleted = row_count;

  delete from public.saju_orders
  where paid_at is null
    and created_at < p_now - interval '30 days';
  get diagnostics unpaid_orders_deleted = row_count;

  delete from public.saju_reports as report
  using public.saju_orders as expired_order
  where report.order_id = expired_order.id
    and expired_order.paid_at is not null
    and expired_order.expires_at <= p_now
    and expired_order.personal_purged_at is null;

  update public.saju_orders
  set
    gender = null,
    birth_input = null,
    chart = null,
    chart_version = null,
    depositor_name = null,
    personal_purged_at = p_now
  where paid_at is not null
    and expires_at <= p_now
    and personal_purged_at is null;
  get diagnostics personal_purged = row_count;

  delete from public.saju_orders
  where paid_at < p_now - interval '5 years';
  get diagnostics old_orders_deleted = row_count;

  return pg_catalog.jsonb_build_object(
    'lookup_attempts_deleted', lookup_attempts_deleted,
    'unpaid_orders_deleted', unpaid_orders_deleted,
    'personal_purged', personal_purged,
    'old_orders_deleted', old_orders_deleted
  );
end;
$$;

-- 되돌리기. 이 SQL은 추가한 세 칸의 값을 지운다. 이미 기록된 결제·취소 상태는 유지한다.
-- begin rollback sql
-- begin;
--
-- create or replace function public.purge_saju_retention(
--   p_now timestamptz default pg_catalog.now()
-- )
-- returns jsonb
-- language plpgsql
-- security definer
-- set search_path = ''
-- as $$
-- declare
--   lookup_attempts_deleted integer := 0;
--   unpaid_orders_deleted integer := 0;
--   personal_purged integer := 0;
--   old_orders_deleted integer := 0;
-- begin
--   delete from public.saju_lookup_attempts
--   where created_at < p_now - interval '24 hours';
--   get diagnostics lookup_attempts_deleted = row_count;
--
--   delete from public.saju_orders
--   where paid_at is null
--     and created_at < p_now - interval '30 days';
--   get diagnostics unpaid_orders_deleted = row_count;
--
--   delete from public.saju_reports as report
--   using public.saju_orders as expired_order
--   where report.order_id = expired_order.id
--     and expired_order.paid_at is not null
--     and expired_order.expires_at <= p_now
--     and expired_order.personal_purged_at is null;
--
--   update public.saju_orders
--   set
--     gender = null,
--     birth_input = null,
--     chart = null,
--     chart_version = null,
--     personal_purged_at = p_now
--   where paid_at is not null
--     and expires_at <= p_now
--     and personal_purged_at is null;
--   get diagnostics personal_purged = row_count;
--
--   delete from public.saju_orders
--   where paid_at < p_now - interval '5 years';
--   get diagnostics old_orders_deleted = row_count;
--
--   return pg_catalog.jsonb_build_object(
--     'lookup_attempts_deleted', lookup_attempts_deleted,
--     'unpaid_orders_deleted', unpaid_orders_deleted,
--     'personal_purged', personal_purged,
--     'old_orders_deleted', old_orders_deleted
--   );
-- end;
-- $$;
--
-- drop function public.confirm_saju_order_deposit(uuid, uuid);
-- drop function public.expire_saju_order_deposits(timestamptz);
-- drop trigger saju_orders_require_deposit_due_at on public.saju_orders;
-- drop function private.require_saju_order_deposit_due_at();
-- drop index public.saju_orders_pending_deposit_due_at_idx;
--
-- alter table public.saju_orders
--   drop constraint saju_orders_deposit_due_at_check,
--   drop constraint saju_orders_depositor_name_check,
--   drop constraint saju_orders_deposit_payment_check,
--   drop column depositor_name,
--   drop column deposit_due_at,
--   drop column deposit_confirmed_by;
-- commit;
-- end rollback sql
