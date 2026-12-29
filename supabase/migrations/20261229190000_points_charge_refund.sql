create function private.normalize_point_charge_bank_reference(p_reference text)
returns text
language sql
immutable
strict
set search_path = ''
as $$
  select case
    when pg_catalog.char_length(p_reference) between 1 and 120
      and p_reference collate pg_catalog."C" !~ U&'[[:cntrl:]\007F-\009F\2028\2029]'
    then nullif(pg_catalog.btrim(
      p_reference, U&'\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\202F\205F\3000'
    ), '')
  end;
$$;

create table public.point_charge_refunds (
  id uuid primary key,
  order_id uuid not null references public.point_charge_orders (id),
  refund_amount integer not null check (refund_amount > 0),
  paid_points integer not null check (paid_points > 0),
  bonus_deducted integer not null check (bonus_deducted >= 0),
  bonus_revoked integer not null check (bonus_revoked >= 0),
  status text not null default 'pending',
  reason text not null check (reason ~ '[^[:space:]]'),
  bank_reference text collate pg_catalog."C" unique,
  -- 처리 당시 관리자 ID를 보존한다. 관리자 탈퇴로 장부가 바뀌지 않는다.
  requested_by uuid not null,
  completed_by uuid,
  created_at timestamptz not null,
  completed_at timestamptz,
  cancelled_at timestamptz,
  updated_at timestamptz not null,
  constraint point_charge_refunds_timestamps_check check (
    pg_catalog.isfinite(created_at) and pg_catalog.isfinite(updated_at)
    and updated_at >= created_at
  ),
  constraint point_charge_refunds_status_check check (
    case status
      when 'pending' then
        bank_reference is null and completed_by is null and completed_at is null and cancelled_at is null
      when 'completed' then
        bank_reference is not null
        and bank_reference is not distinct from private.normalize_point_charge_bank_reference(bank_reference)
        and completed_by is not null and completed_at is not null
        and completed_at between created_at and updated_at and cancelled_at is null
      when 'cancelled' then
        bank_reference is null and completed_by is null and completed_at is null
        and cancelled_at is not null and cancelled_at between created_at and updated_at
      else false
    end
  )
);

create index point_charge_refunds_order_idx on public.point_charge_refunds (order_id);
create unique index point_charge_refunds_pending_uidx
  on public.point_charge_refunds (order_id) where status = 'pending';

alter table public.point_charge_refunds enable row level security;
create policy point_charge_refunds_service_read on public.point_charge_refunds
  for select to service_role using (true);
revoke all on public.point_charge_refunds from public, anon, authenticated, service_role;
grant select on public.point_charge_refunds to service_role;

alter table public.point_transactions
  drop constraint point_transactions_type_check,
  add constraint point_transactions_type_check
    check (type in ('grant', 'spend', 'restore', 'revoke', 'expire', 'refund', 'refund_cancel')),
  add constraint point_transactions_charge_refund_ref_check check (
    type not in ('refund', 'refund_cancel')
    or (ref_type is not null and ref_type = 'point_charge' and ref_id is not null)
  );

create function private.point_charge_refund_account(p_order_id uuid)
returns uuid
language sql
stable
set search_path = ''
as $$
  -- 탈퇴하면 두 user_id는 null이 되지만 주문에 대한 유상 지급은 장부에 남는다.
  select t.account_id
  from public.point_transactions t
  where t.type = 'grant' and t.ref_type = 'point_charge' and t.ref_id = p_order_id and t.paid_amount > 0;
$$;

create function private.lock_point_charge_refund_order(p_order_id uuid)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_account_id uuid;
begin
  -- 탈퇴를 기다리다 회원 행이 없어져도 주문을 다시 읽어 계속한다.
  perform 1 from auth.users u join public.point_charge_orders o on o.user_id = u.id
  where o.id = p_order_id for key share of u;

  perform 1 from public.point_charge_orders o
  where o.id = p_order_id and o.payment_status = 'paid' and o.payment_method = 'bank_transfer'
  for no key update;
  if not found then
    raise exception 'POINT_CHARGE_REFUND_INVALID_STATE';
  end if;

  v_account_id := private.point_charge_refund_account(p_order_id);
  perform 1 from public.point_accounts a where a.id = v_account_id for update;
  return v_account_id;
end;
$$;

-- 법률 확인 뒤 금액 규칙을 바꿀 때 견적과 준비가 함께 바뀌는 지점이다.
create function private.calculate_point_charge_refund(p_order_id uuid, p_at timestamptz)
returns table (
  refund_amount integer, paid_points integer, bonus_deducted integer, bonus_revoked integer, lot_ids uuid[]
)
language sql
stable
set search_path = ''
as $$
  with recursive lot_tree(lot_id) as (
    select tl.lot_id
    from public.point_transactions t
    join public.point_transaction_lots tl on tl.transaction_id = t.id
    where t.type = 'grant' and t.ref_type = 'point_charge' and t.ref_id = p_order_id
      and t.account_id = private.point_charge_refund_account(p_order_id)
    union
    select tl.lot_id
    from lot_tree parent
    join public.point_transaction_lots tl on tl.source_lot_id = parent.lot_id
    join public.point_transactions t on t.id = tl.transaction_id
    where t.type in ('restore', 'refund_cancel')
  ), lots as (
    select l.id, l.kind, l.remaining, l.remaining > 0 and l.expires_at > p_at as available
    from lot_tree
    join public.point_lots l on l.id = lot_tree.lot_id
  ), balances as (
    select coalesce(sum(l.remaining) filter (where l.available and l.kind = 'paid'), 0) as paid,
      coalesce(sum(l.remaining) filter (where l.available and l.kind = 'free'), 0) as free,
      array_agg(l.id order by l.id) filter (where l.available) as ids
    from lots l
  ), bonus_use as (
    -- 대체 묶음의 restore도 되돌림으로 센다. 만료, 관리자 회수, 환불 자체는 사용이 아니다.
    select coalesce(sum(case t.type when 'spend' then tl.amount else -tl.amount end), 0) as used
    from lots l
    join public.point_transaction_lots tl on tl.lot_id = l.id
    join public.point_transactions t on t.id = tl.transaction_id
    where l.kind = 'free' and t.type in ('spend', 'restore')
  ), prior as (
    select coalesce(sum(r.bonus_deducted), 0) as deducted
    from public.point_charge_refunds r
    where r.order_id = p_order_id and r.status = 'completed'
  ), deduction as (
    select greatest(bonus_use.used - prior.deducted, 0) as amount from bonus_use cross join prior
  )
  select (b.paid - d.amount)::integer, b.paid::integer, d.amount::integer, b.free::integer, b.ids
  from balances b cross join deduction d;
$$;

create function public.get_point_charge_refund_quote(p_order_id uuid)
returns table (refund_amount integer, paid_points integer, bonus_deducted integer, bonus_revoked integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_order_id is null then
    raise exception 'POINT_INVALID_INPUT';
  end if;
  if not exists (
    select 1 from public.point_charge_orders o
    where o.id = p_order_id and o.payment_status = 'paid' and o.payment_method = 'bank_transfer'
  ) then
    raise exception 'POINT_CHARGE_REFUND_INVALID_STATE';
  end if;
  return query select q.refund_amount, q.paid_points, q.bonus_deducted, q.bonus_revoked
  from private.calculate_point_charge_refund(p_order_id, pg_catalog.statement_timestamp()) q;
end;
$$;

create function public.prepare_point_charge_refund(
  p_refund_id uuid, p_order_id uuid, p_admin_id uuid, p_expected_amount integer, p_reason text
)
returns table (
  refund_id uuid, refund_amount integer, paid_points integer, bonus_deducted integer,
  bonus_revoked integer, replayed boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account_id uuid;
  v_refund public.point_charge_refunds%rowtype;
  v_quote record;
  v_now timestamptz;
  v_tx_id uuid;
begin
  if not exists (select 1 from public.profiles p where p.id = p_admin_id and p.role = 'admin') then
    raise insufficient_privilege using message = 'POINT_ADMIN_REQUIRED';
  end if;
  if p_refund_id is null or p_order_id is null or p_expected_amount is null
    or p_reason is null or p_reason !~ '[^[:space:]]'
  then
    raise exception 'POINT_INVALID_INPUT';
  end if;

  v_account_id := private.lock_point_charge_refund_order(p_order_id);
  select r.* into v_refund from public.point_charge_refunds r where r.id = p_refund_id;
  if found then
    if v_refund.order_id <> p_order_id or v_refund.requested_by <> p_admin_id
      or v_refund.refund_amount <> p_expected_amount or v_refund.reason <> p_reason
    then
      raise exception 'POINT_REQUEST_CONFLICT';
    end if;
    -- 원래 준비 결과를 돌려줄 뿐, 다시 포인트를 묶거나 송금을 요청하지 않는다.
    return query select v_refund.id, v_refund.refund_amount, v_refund.paid_points,
      v_refund.bonus_deducted, v_refund.bonus_revoked, true;
    return;
  end if;
  if exists (
    select 1 from public.point_charge_refunds r where r.order_id = p_order_id and r.status = 'pending'
  ) then
    raise exception 'POINT_CHARGE_REFUND_INVALID_STATE';
  end if;

  v_now := pg_catalog.clock_timestamp();
  select q.* into v_quote from private.calculate_point_charge_refund(p_order_id, v_now) q;
  if v_quote.refund_amount <> p_expected_amount then
    raise exception 'POINT_CHARGE_REFUND_CHANGED';
  end if;
  if v_quote.refund_amount <= 0 then
    raise exception 'POINT_CHARGE_REFUND_NOTHING';
  end if;

  insert into public.point_charge_refunds as r (
    id, order_id, refund_amount, paid_points, bonus_deducted, bonus_revoked,
    reason, requested_by, created_at, updated_at
  ) values (
    p_refund_id, p_order_id, v_quote.refund_amount, v_quote.paid_points, v_quote.bonus_deducted,
    v_quote.bonus_revoked, p_reason, p_admin_id, v_now, v_now
  ) on conflict (id) do nothing returning r.* into v_refund;
  if not found then
    raise exception 'POINT_REQUEST_CONFLICT';
  end if;

  -- 송금액이 아니라 견적에 사용한 유상 묶음 전체와 남은 보너스를 뺀다.
  insert into public.point_transactions (
    account_id, type, paid_amount, free_amount, reason, ref_type, ref_id, request_key, created_by, created_at
  ) values (
    v_account_id, 'refund', v_refund.paid_points, v_refund.bonus_revoked, p_reason, 'point_charge',
    p_order_id, 'point_charge_refund:' || p_refund_id, p_admin_id, v_now
  ) on conflict (request_key) do nothing returning id into v_tx_id;
  if not found then
    raise exception 'POINT_REQUEST_CONFLICT';
  end if;
  insert into public.point_transaction_lots (transaction_id, lot_id, amount)
  select v_tx_id, l.id, l.remaining from public.point_lots l where l.id = any(v_quote.lot_ids);
  update public.point_lots l set remaining = 0 where l.id = any(v_quote.lot_ids);

  return query select v_refund.id, v_refund.refund_amount, v_refund.paid_points,
    v_refund.bonus_deducted, v_refund.bonus_revoked, false;
end;
$$;

create function public.complete_point_charge_refund(
  p_refund_id uuid, p_admin_id uuid, p_bank_reference text, p_refunded_amount integer
)
returns table (refund_id uuid, completed_at timestamptz, replayed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_refund public.point_charge_refunds%rowtype;
  v_order_id uuid;
  v_reference text := private.normalize_point_charge_bank_reference(p_bank_reference);
  v_now timestamptz;
begin
  if not exists (select 1 from public.profiles p where p.id = p_admin_id and p.role = 'admin') then
    raise insufficient_privilege using message = 'POINT_ADMIN_REQUIRED';
  end if;
  if p_refund_id is null or v_reference is null or p_refunded_amount is null or p_refunded_amount <= 0 then
    raise exception 'POINT_INVALID_INPUT';
  end if;

  select r.order_id into v_order_id from public.point_charge_refunds r where r.id = p_refund_id;
  perform private.lock_point_charge_refund_order(v_order_id);
  select r.* into strict v_refund from public.point_charge_refunds r where r.id = p_refund_id;
  if v_refund.status = 'completed' then
    if v_refund.bank_reference <> v_reference or v_refund.refund_amount <> p_refunded_amount then
      raise exception 'POINT_REQUEST_CONFLICT';
    end if;
    return query select v_refund.id, v_refund.completed_at, true;
    return;
  end if;
  if v_refund.status <> 'pending' then
    raise exception 'POINT_CHARGE_REFUND_INVALID_STATE';
  end if;
  if v_refund.refund_amount <> p_refunded_amount then
    raise exception 'POINT_CHARGE_REFUND_CHANGED';
  end if;

  v_now := greatest(pg_catalog.clock_timestamp(), v_refund.created_at);
  begin
    update public.point_charge_refunds r
    set status = 'completed', bank_reference = v_reference, completed_by = p_admin_id,
      completed_at = v_now, updated_at = v_now
    where r.id = p_refund_id;
  exception when unique_violation then
    raise exception 'POINT_REQUEST_CONFLICT';
  end;
  return query select p_refund_id, v_now, false;
end;
$$;

create function public.cancel_point_charge_refund(p_refund_id uuid, p_admin_id uuid)
returns table (refund_id uuid, restored_points integer, replayed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_refund public.point_charge_refunds%rowtype;
  v_order_id uuid;
  v_account_id uuid;
  v_refund_tx_id uuid;
  v_cancel_tx_id uuid;
  v_total integer;
  v_now timestamptz;
begin
  if not exists (select 1 from public.profiles p where p.id = p_admin_id and p.role = 'admin') then
    raise insufficient_privilege using message = 'POINT_ADMIN_REQUIRED';
  end if;
  if p_refund_id is null then
    raise exception 'POINT_INVALID_INPUT';
  end if;

  select r.order_id into v_order_id from public.point_charge_refunds r where r.id = p_refund_id;
  v_account_id := private.lock_point_charge_refund_order(v_order_id);
  select r.* into strict v_refund from public.point_charge_refunds r where r.id = p_refund_id;
  v_total := v_refund.paid_points + v_refund.bonus_revoked;
  if v_refund.status = 'cancelled' then
    return query select p_refund_id, v_total, true;
    return;
  end if;
  if v_refund.status <> 'pending' then
    raise exception 'POINT_CHARGE_REFUND_INVALID_STATE';
  end if;

  select t.id into strict v_refund_tx_id from public.point_transactions t
  where t.request_key = 'point_charge_refund:' || p_refund_id and t.type = 'refund'
    and t.account_id = v_account_id and t.ref_type = 'point_charge' and t.ref_id = v_order_id;
  v_now := greatest(pg_catalog.clock_timestamp(), v_refund.created_at);
  perform private.check_point_credit(v_account_id, v_total, v_now);

  insert into public.point_transactions (
    account_id, type, paid_amount, free_amount, reason, ref_type, ref_id, request_key, created_by, created_at
  ) values (
    v_account_id, 'refund_cancel', v_refund.paid_points, v_refund.bonus_revoked, '포인트 충전 환불 취소',
    'point_charge', v_order_id, 'point_charge_refund_cancel:' || p_refund_id, p_admin_id, v_now
  ) on conflict (request_key) do nothing returning id into v_cancel_tx_id;
  if not found then
    raise exception 'POINT_REQUEST_CONFLICT';
  end if;

  -- 만료된 원본의 다른 포인트가 살아나지 않도록 되돌릴 양만 대체 묶음에 넣는다.
  with allocation as (
    select l.id, l.kind, tl.amount,
      case when l.expires_at <= v_now then pg_catalog.gen_random_uuid() end as replacement_id
    from public.point_transaction_lots tl
    join public.point_lots l on l.id = tl.lot_id
    where tl.transaction_id = v_refund_tx_id
  ), kept as (
    update public.point_lots l set remaining = l.remaining + a.amount
    from allocation a where l.id = a.id and a.replacement_id is null
    returning l.id, a.amount
  ), replaced as (
    insert into public.point_lots (id, account_id, kind, amount, remaining, expires_at, created_at)
    select a.replacement_id, v_account_id, a.kind, a.amount, a.amount, v_now + interval '30 days', v_now
    from allocation a where a.replacement_id is not null
    returning id
  )
  insert into public.point_transaction_lots (transaction_id, lot_id, source_lot_id, amount)
  select v_cancel_tx_id, k.id, null::uuid, k.amount from kept k
  union all
  select v_cancel_tx_id, r.id, a.id, a.amount from replaced r join allocation a on a.replacement_id = r.id;

  update public.point_charge_refunds r
  set status = 'cancelled', cancelled_at = v_now, updated_at = v_now
  where r.id = p_refund_id;
  return query select p_refund_id, v_total, false;
end;
$$;

revoke all on function private.normalize_point_charge_bank_reference(text),
  private.point_charge_refund_account(uuid), private.lock_point_charge_refund_order(uuid),
  private.calculate_point_charge_refund(uuid, timestamptz)
from public, anon, authenticated, service_role;

revoke all on function public.get_point_charge_refund_quote(uuid),
  public.prepare_point_charge_refund(uuid, uuid, uuid, integer, text),
  public.complete_point_charge_refund(uuid, uuid, text, integer),
  public.cancel_point_charge_refund(uuid, uuid)
from public, anon, authenticated, service_role;
grant execute on function public.get_point_charge_refund_quote(uuid),
  public.prepare_point_charge_refund(uuid, uuid, uuid, integer, text),
  public.complete_point_charge_refund(uuid, uuid, text, integer),
  public.cancel_point_charge_refund(uuid, uuid)
to service_role;

-- 환불 작업을 멈춘 뒤 실행한다. 잠금 뒤 기록을 검사해 준비 중인 환불도 보존한다.
-- BEGIN ROLLBACK SQL
-- begin;
-- set local lock_timeout = '5s';
-- lock table public.point_charge_orders, public.point_transactions, public.point_charge_refunds
--   in access exclusive mode;
-- do $guard$
-- begin
--   if exists (select 1 from public.point_charge_refunds)
--     or exists (select 1 from public.point_transactions where type in ('refund', 'refund_cancel'))
--   then
--     raise exception 'POINT_CHARGE_REFUND_ROLLBACK_HAS_HISTORY';
--   end if;
-- end;
-- $guard$;
-- drop function public.get_point_charge_refund_quote(uuid),
--   public.prepare_point_charge_refund(uuid, uuid, uuid, integer, text),
--   public.complete_point_charge_refund(uuid, uuid, text, integer),
--   public.cancel_point_charge_refund(uuid, uuid);
-- drop function private.calculate_point_charge_refund(uuid, timestamptz),
--   private.lock_point_charge_refund_order(uuid), private.point_charge_refund_account(uuid);
-- drop table public.point_charge_refunds;
-- drop function private.normalize_point_charge_bank_reference(text);
-- alter table public.point_transactions
--   drop constraint point_transactions_charge_refund_ref_check,
--   drop constraint point_transactions_type_check,
--   add constraint point_transactions_type_check
--     check (type in ('grant', 'spend', 'restore', 'revoke', 'expire'));
-- commit;
-- END ROLLBACK SQL
