-- 1포인트 = 1원. 잔액은 미만료 묶음의 remaining으로 계산한다.
create table public.point_accounts (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  user_id uuid unique references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.point_lots (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  account_id uuid not null references public.point_accounts (id),
  kind text not null check (kind in ('paid', 'free')),
  amount integer not null check (amount > 0),
  remaining integer not null check (remaining between 0 and amount),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table public.point_transactions (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  account_id uuid not null references public.point_accounts (id),
  type text not null check (type in ('grant', 'spend', 'restore', 'revoke', 'expire')),
  paid_amount integer not null check (paid_amount >= 0),
  free_amount integer not null check (free_amount >= 0),
  reason text not null check (reason ~ '[^[:space:]]'),
  ref_type text,
  ref_id uuid,
  source_transaction_id uuid references public.point_transactions (id),
  request_key text unique not null,
  -- 처리 당시 관리자 식별자다. 관리자 탈퇴도 거래 행을 고치지 않는다.
  created_by uuid,
  created_at timestamptz not null default now(),
  check (paid_amount::bigint + free_amount >= 1),
  check (
    (ref_type is null and ref_id is null)
    or (ref_type is not null and ref_type = 'signup' and ref_id is null)
    or (
      ref_type is not null
      and ref_type in ('reservation', 'saju_order', 'saju_chat_order', 'point_charge', 'review')
      and ref_id is not null
    )
  ),
  check (
    (type = 'restore' and source_transaction_id is not null)
    or (type <> 'restore' and source_transaction_id is null)
  ),
  check (
    type <> 'grant' or paid_amount = 0
    or (ref_type is not null and ref_type = 'point_charge' and free_amount = 0)
  ),
  check (
    type <> 'spend'
    or (ref_type is not null and ref_type in ('reservation', 'saju_order', 'saju_chat_order'))
  ),
  check (type <> 'revoke' or paid_amount = 0)
);

create table public.point_transaction_lots (
  transaction_id uuid not null references public.point_transactions (id),
  lot_id uuid not null references public.point_lots (id),
  source_lot_id uuid references public.point_lots (id),
  amount integer not null check (amount > 0),
  primary key (transaction_id, lot_id),
  check (source_lot_id is null or (source_lot_id is not null and source_lot_id <> lot_id))
);

create index point_lots_account_order_idx
  on public.point_lots (account_id, kind, (case when kind = 'free' then expires_at end), created_at, id);
create index point_lots_expiry_idx
  on public.point_lots (expires_at, id) where remaining > 0;
create index point_transactions_account_history_idx
  on public.point_transactions (account_id, created_at desc, id);
create index point_transactions_ref_idx
  on public.point_transactions (ref_type, ref_id) where ref_id is not null;
create index point_transactions_source_idx
  on public.point_transactions (source_transaction_id) where source_transaction_id is not null;
-- 후기 참조는 후기 행이 아니라 예약이다. 요청 키를 바꿔도 같은 예약에 다시 지급할 수 없다.
create unique index point_transactions_review_grant_uidx
  on public.point_transactions (ref_id) where type = 'grant' and ref_type = 'review';
create unique index point_transactions_signup_grant_uidx
  on public.point_transactions (account_id) where type = 'grant' and ref_type = 'signup';
create unique index point_transactions_charge_grant_uidx
  on public.point_transactions (ref_id, (paid_amount > 0)) where type = 'grant' and ref_type = 'point_charge';
create unique index point_transactions_spend_uidx
  on public.point_transactions (ref_type, ref_id) where type = 'spend';
create index point_transaction_lots_lot_idx
  on public.point_transaction_lots (lot_id);
create index point_transaction_lots_source_idx
  on public.point_transaction_lots (source_lot_id) where source_lot_id is not null;

alter table public.point_accounts enable row level security;
alter table public.point_lots enable row level security;
alter table public.point_transactions enable row level security;
alter table public.point_transaction_lots enable row level security;

create policy point_accounts_service_read on public.point_accounts
  for select to service_role using (true);
create policy point_lots_service_read on public.point_lots
  for select to service_role using (true);
create policy point_transactions_service_read on public.point_transactions
  for select to service_role using (true);
create policy point_transaction_lots_service_read on public.point_transaction_lots
  for select to service_role using (true);

revoke all on public.point_accounts, public.point_lots, public.point_transactions,
  public.point_transaction_lots from public, anon, authenticated, service_role;
grant select on public.point_accounts, public.point_lots, public.point_transactions,
  public.point_transaction_lots to service_role;

create function private.lock_point_account(p_user_id uuid, p_create boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account_id uuid;
begin
  -- 탈퇴의 auth.users 삭제와 같은 순서다. 예약·주문·문의는 여기서 잠그지 않는다.
  perform 1 from auth.users u where u.id = p_user_id for key share;
  if not found then
    raise exception 'POINT_MEMBER_NOT_FOUND';
  end if;

  if p_create then
    insert into public.point_accounts (user_id) values (p_user_id)
    on conflict (user_id) do nothing;
  end if;

  select a.id into v_account_id
  from public.point_accounts a where a.user_id = p_user_id for update;
  return v_account_id;
end;
$$;

create function private.point_existing_request(
  p_request_key text,
  p_account_id uuid,
  p_type text,
  p_amount integer,
  p_reason text,
  p_admin_id uuid,
  p_ref_type text default null,
  p_ref_id uuid default null,
  p_source_transaction_id uuid default null,
  p_kind text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tx public.point_transactions%rowtype;
begin
  -- 만료 키는 작업자 전용이다. B-tree 키의 바이트 한도보다 작게 받는다.
  if p_request_key is null or p_request_key !~ '[^[:space:]]'
    or pg_catalog.octet_length(p_request_key) > 2000
    or pg_catalog.left(p_request_key, 7) = 'expire:'
  then
    raise exception 'POINT_INVALID_INPUT';
  end if;

  select t.* into v_tx from public.point_transactions t where t.request_key = p_request_key;
  if not found then
    return null;
  end if;
  if v_tx.account_id is distinct from p_account_id or v_tx.type is distinct from p_type
    or v_tx.paid_amount::bigint + v_tx.free_amount is distinct from p_amount
    or v_tx.reason is distinct from p_reason or v_tx.created_by is distinct from p_admin_id
    or v_tx.ref_type is distinct from p_ref_type or v_tx.ref_id is distinct from p_ref_id
    or v_tx.source_transaction_id is distinct from p_source_transaction_id
    or (p_type = 'grant' and not exists (
      select 1
      from public.point_transaction_lots tl
      join public.point_lots l on l.id = tl.lot_id
      where tl.transaction_id = v_tx.id and l.kind = p_kind
    ))
  then
    raise exception 'POINT_REQUEST_CONFLICT';
  end if;
  return v_tx.id;
end;
$$;

create function private.check_point_credit(p_account_id uuid, p_amount integer, p_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- 합계도 get_point_summary의 integer 반환 범위 안에 있어야 한다.
  if (
    select coalesce(sum(l.remaining), 0) + p_amount
    from public.point_lots l
    where l.account_id = p_account_id and l.expires_at > p_at and l.remaining > 0
  ) > 2147483647 then
    raise exception 'POINT_INVALID_INPUT';
  end if;
end;
$$;

create function public.grant_points(
  p_user_id uuid,
  p_kind text,
  p_amount integer,
  p_expires_at timestamptz,
  p_reason text,
  p_request_key text,
  p_admin_id uuid,
  p_ref_type text default null,
  p_ref_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account_id uuid;
  v_tx_id uuid;
  v_lot_id uuid;
  v_now timestamptz;
begin
  if p_user_id is null then
    raise exception 'POINT_INVALID_INPUT';
  end if;
  v_account_id := private.lock_point_account(p_user_id, true);
  v_tx_id := private.point_existing_request(
    p_request_key, v_account_id, 'grant', p_amount, p_reason, p_admin_id,
    p_ref_type, p_ref_id, null, p_kind
  );
  if v_tx_id is not null then
    return v_tx_id;
  end if;

  v_now := pg_catalog.clock_timestamp();
  if p_kind is null or p_kind not in ('paid', 'free')
    or p_amount is null or p_amount not between 1 and 1000000
    or p_expires_at is null or not pg_catalog.isfinite(p_expires_at) or p_expires_at <= v_now
    or p_reason is null or p_reason !~ '[^[:space:]]'
    or (p_kind = 'paid' and p_ref_type is distinct from 'point_charge')
    or (p_ref_type is not null and p_ref_type not in (
      'reservation', 'saju_order', 'saju_chat_order', 'point_charge', 'signup', 'review'
    ))
    or ((p_ref_type is null or p_ref_type = 'signup') and p_ref_id is not null)
    or (p_ref_type is not null and p_ref_type <> 'signup' and p_ref_id is null)
  then
    raise exception 'POINT_INVALID_INPUT';
  end if;
  perform private.check_point_credit(v_account_id, p_amount, v_now);

  insert into public.point_transactions (
    account_id, type, paid_amount, free_amount, reason, ref_type, ref_id, request_key, created_by, created_at
  ) values (
    v_account_id, 'grant', case when p_kind = 'paid' then p_amount else 0 end,
    case when p_kind = 'free' then p_amount else 0 end, p_reason, p_ref_type, p_ref_id,
    p_request_key, p_admin_id, v_now
  )
  on conflict do nothing returning id into v_tx_id;
  if v_tx_id is null then
    raise exception 'POINT_REQUEST_CONFLICT';
  end if;
  insert into public.point_lots (account_id, kind, amount, remaining, expires_at, created_at)
  values (v_account_id, p_kind, p_amount, p_amount, p_expires_at, v_now)
  returning id into v_lot_id;
  insert into public.point_transaction_lots (transaction_id, lot_id, amount)
  values (v_tx_id, v_lot_id, p_amount);
  return v_tx_id;
end;
$$;

create function private.take_points(
  p_user_id uuid,
  p_amount integer,
  p_type text,
  p_reason text,
  p_request_key text,
  p_admin_id uuid,
  p_ref_type text,
  p_ref_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account_id uuid;
  v_tx_id uuid;
  v_now timestamptz;
  v_taken bigint;
begin
  if p_user_id is null then
    raise exception 'POINT_INVALID_INPUT';
  end if;
  v_account_id := private.lock_point_account(p_user_id, false);
  v_tx_id := private.point_existing_request(
    p_request_key, v_account_id, p_type, p_amount, p_reason, p_admin_id, p_ref_type, p_ref_id
  );
  if v_tx_id is not null then
    return v_tx_id;
  end if;
  if p_amount is null or p_amount not between 1 and 1000000
    or p_reason is null or p_reason !~ '[^[:space:]]'
    or (p_type = 'spend' and (
      p_ref_type is null or p_ref_type not in ('reservation', 'saju_order', 'saju_chat_order')
      or p_ref_id is null
    ))
  then
    raise exception 'POINT_INVALID_INPUT';
  end if;
  v_now := pg_catalog.clock_timestamp();

  with candidates as (
    select l.id, l.kind, l.remaining, sum(l.remaining) over (
      order by l.kind, case when l.kind = 'free' then l.expires_at end, l.created_at, l.id
      rows unbounded preceding
    ) - l.remaining as already_taken
    from public.point_lots l
    where l.account_id = v_account_id and l.remaining > 0 and l.expires_at > v_now
      and (p_type = 'spend' or l.kind = 'free')
  ), allocation as (
    select c.id, c.kind, least(c.remaining, p_amount - c.already_taken)::integer as amount
    from candidates c where c.already_taken < p_amount
  ), totals as (
    select coalesce(sum(a.amount) filter (where a.kind = 'paid'), 0) as paid,
      coalesce(sum(a.amount) filter (where a.kind = 'free'), 0) as free
    from allocation a
  ), new_tx as (
    insert into public.point_transactions (
      account_id, type, paid_amount, free_amount, reason, ref_type, ref_id, request_key, created_by, created_at
    )
    select v_account_id, p_type, t.paid, t.free, p_reason, p_ref_type, p_ref_id,
      p_request_key, p_admin_id, v_now
    from totals t where t.paid + t.free = p_amount
    on conflict do nothing returning id
  ), used as (
    update public.point_lots l set remaining = l.remaining - a.amount
    from allocation a cross join new_tx t where l.id = a.id
    returning t.id as transaction_id, l.id as lot_id, a.amount
  ), linked as (
    insert into public.point_transaction_lots (transaction_id, lot_id, amount)
    select u.transaction_id, u.lot_id, u.amount from used u
  )
  select (select t.id from new_tx t), paid + free into v_tx_id, v_taken from totals;

  if v_taken < p_amount then
    raise exception 'POINT_BALANCE_INSUFFICIENT';
  end if;
  if v_tx_id is null then
    raise exception 'POINT_REQUEST_CONFLICT';
  end if;
  return v_tx_id;
end;
$$;

create function public.spend_points(
  p_user_id uuid, p_amount integer, p_ref_type text, p_ref_id uuid, p_request_key text
)
returns uuid
language sql
security definer
set search_path = ''
as $$
  select private.take_points(p_user_id, p_amount, 'spend', 'spend', p_request_key, null, p_ref_type, p_ref_id);
$$;

create function public.revoke_points(
  p_user_id uuid, p_amount integer, p_reason text, p_request_key text, p_admin_id uuid
)
returns uuid
language sql
security definer
set search_path = ''
as $$
  select private.take_points(p_user_id, p_amount, 'revoke', p_reason, p_request_key, p_admin_id, null, null);
$$;

create function public.restore_points(
  p_spend_id uuid, p_amount integer, p_reason text, p_request_key text, p_admin_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_spend public.point_transactions%rowtype;
  v_user_id uuid;
  v_tx_id uuid;
  v_now timestamptz;
  v_restored bigint;
begin
  if p_spend_id is null then
    raise exception 'POINT_INVALID_INPUT';
  end if;
  select s.* into v_spend from public.point_transactions s
  where s.id = p_spend_id and s.type = 'spend';
  if not found then
    raise exception 'POINT_SPEND_NOT_FOUND';
  end if;
  select a.user_id into v_user_id from public.point_accounts a where a.id = v_spend.account_id;
  if v_user_id is not null then
    -- 기다리는 사이 탈퇴했다면 계정은 여전히 남는다.
    perform 1 from auth.users u where u.id = v_user_id for key share;
  end if;
  perform 1 from public.point_accounts a where a.id = v_spend.account_id for update;

  v_tx_id := private.point_existing_request(
    p_request_key, v_spend.account_id, 'restore', p_amount, p_reason, p_admin_id,
    v_spend.ref_type, v_spend.ref_id, p_spend_id
  );
  if v_tx_id is not null then
    return v_tx_id;
  end if;
  if p_amount is null or p_amount not between 1 and 1000000
    or p_reason is null or p_reason !~ '[^[:space:]]'
  then
    raise exception 'POINT_INVALID_INPUT';
  end if;
  select coalesce(sum(t.paid_amount::bigint + t.free_amount), 0) into v_restored
  from public.point_transactions t where t.source_transaction_id = p_spend_id;
  if v_restored + p_amount > v_spend.paid_amount::bigint + v_spend.free_amount then
    raise exception 'POINT_RESTORE_EXCEEDED';
  end if;
  v_now := pg_catalog.clock_timestamp();
  perform private.check_point_credit(v_spend.account_id, p_amount, v_now);

  with restored as (
    select coalesce(tl.source_lot_id, tl.lot_id) as original_id, sum(tl.amount) as amount
    from public.point_transactions t
    join public.point_transaction_lots tl on tl.transaction_id = t.id
    where t.source_transaction_id = p_spend_id
    group by coalesce(tl.source_lot_id, tl.lot_id)
  ), candidates as (
    select l.id, l.kind, l.expires_at, tl.amount - coalesce(r.amount, 0) as available,
      coalesce(sum(tl.amount - coalesce(r.amount, 0)) over (
        order by l.kind desc, (case when l.kind = 'free' then l.expires_at end) desc,
          l.created_at desc, l.id desc
        rows between unbounded preceding and 1 preceding
      ), 0) as already_restored
    from public.point_transaction_lots tl
    join public.point_lots l on l.id = tl.lot_id
    left join restored r on r.original_id = l.id
    where tl.transaction_id = p_spend_id and tl.amount > coalesce(r.amount, 0)
  ), allocation as (
    select c.id, c.kind, least(c.available, p_amount - c.already_restored)::integer as amount,
      case when c.expires_at <= v_now then pg_catalog.gen_random_uuid() end as replacement_id
    from candidates c where c.already_restored < p_amount
  ), totals as (
    select coalesce(sum(a.amount) filter (where a.kind = 'paid'), 0) as paid,
      coalesce(sum(a.amount) filter (where a.kind = 'free'), 0) as free
    from allocation a
  ), new_tx as (
    insert into public.point_transactions (
      account_id, type, paid_amount, free_amount, reason, ref_type, ref_id,
      source_transaction_id, request_key, created_by, created_at
    )
    select v_spend.account_id, 'restore', t.paid, t.free, p_reason, v_spend.ref_type, v_spend.ref_id,
      p_spend_id, p_request_key, p_admin_id, v_now
    from totals t where t.paid + t.free = p_amount
    on conflict (request_key) do nothing returning id
  ), kept as (
    update public.point_lots l set remaining = l.remaining + a.amount
    from allocation a cross join new_tx t
    where l.id = a.id and a.replacement_id is null
    returning l.id, a.amount
  ), replaced as (
    insert into public.point_lots (id, account_id, kind, amount, remaining, expires_at, created_at)
    select a.replacement_id, v_spend.account_id, a.kind, a.amount, a.amount,
      v_now + interval '30 days', v_now
    from allocation a cross join new_tx t where a.replacement_id is not null
    returning id
  ), linked as (
    insert into public.point_transaction_lots (transaction_id, lot_id, source_lot_id, amount)
    select t.id, k.id, null::uuid, k.amount from new_tx t cross join kept k
    union all
    select t.id, r.id, a.id, a.amount
    from new_tx t cross join replaced r join allocation a on a.replacement_id = r.id
  )
  select id into v_tx_id from new_tx;
  if v_tx_id is null then
    raise exception 'POINT_REQUEST_CONFLICT';
  end if;
  return v_tx_id;
end;
$$;

create function public.get_point_summary(p_user_id uuid)
returns table(paid_balance integer, free_balance integer, expiring_amount integer, next_expires_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(l.remaining) filter (where l.kind = 'paid'), 0)::integer,
    coalesce(sum(l.remaining) filter (where l.kind = 'free'), 0)::integer,
    coalesce(sum(l.remaining) filter (
      where l.expires_at <= pg_catalog.statement_timestamp() + interval '30 days'
    ), 0)::integer,
    min(l.expires_at)
  from public.point_accounts a
  join public.point_lots l on l.account_id = a.id
  where a.user_id = p_user_id and l.remaining > 0 and l.expires_at > pg_catalog.statement_timestamp();
$$;

create function public.expire_points(p_limit integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_count integer := 0;
  v_candidate record;
  v_lot public.point_lots%rowtype;
  v_tx_id uuid;
begin
  if p_limit is null or p_limit < 1 then
    raise exception 'POINT_INVALID_INPUT';
  end if;
  for v_candidate in
    select l.id, l.account_id, a.user_id
    from public.point_lots l join public.point_accounts a on a.id = l.account_id
    where l.remaining > 0 and l.expires_at <= v_now
    order by l.expires_at, l.id limit p_limit
  loop
    -- 바쁜 회원은 건너뛰고 다음 실행에서 다시 고른다. 탈퇴한 계정에는 회원 행이 없다.
    if v_candidate.user_id is not null then
      perform 1 from auth.users u where u.id = v_candidate.user_id for key share skip locked;
      if not found then
        continue;
      end if;
    end if;
    perform 1 from public.point_accounts a
    where a.id = v_candidate.account_id and a.user_id is not distinct from v_candidate.user_id
    for update skip locked;
    if not found then
      continue;
    end if;
    select l.* into v_lot from public.point_lots l
    where l.id = v_candidate.id and l.remaining > 0 and l.expires_at <= v_now;
    if not found then
      continue;
    end if;

    insert into public.point_transactions (
      account_id, type, paid_amount, free_amount, reason, request_key, created_at
    ) values (
      v_lot.account_id, 'expire', case when v_lot.kind = 'paid' then v_lot.remaining else 0 end,
      case when v_lot.kind = 'free' then v_lot.remaining else 0 end, 'expire', 'expire:' || v_lot.id, v_now
    ) returning id into v_tx_id;
    insert into public.point_transaction_lots (transaction_id, lot_id, amount)
    values (v_tx_id, v_lot.id, v_lot.remaining);
    update public.point_lots set remaining = 0 where id = v_lot.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

create function public.find_point_member(p_email text)
returns table(user_id uuid, name text, email text)
language sql
stable
security definer
set search_path = ''
as $$
  with lookup as (
    select pg_catalog.lower(pg_catalog.regexp_replace(p_email, '^[[:space:]]+|[[:space:]]+$', '', 'g')) as email
  )
  select u.id, p.name, u.email::text
  from lookup
  join auth.users u on pg_catalog.lower(pg_catalog.regexp_replace(
    u.email, '^[[:space:]]+|[[:space:]]+$', '', 'g'
  )) = lookup.email
  join public.profiles p on p.id = u.id
  where lookup.email is not null and lookup.email <> '';
$$;

revoke all on function private.lock_point_account(uuid, boolean),
  private.point_existing_request(text, uuid, text, integer, text, uuid, text, uuid, uuid, text),
  private.check_point_credit(uuid, integer, timestamptz),
  private.take_points(uuid, integer, text, text, text, uuid, text, uuid)
from public, anon, authenticated, service_role;

revoke all on function public.grant_points(uuid, text, integer, timestamptz, text, text, uuid, text, uuid),
  public.spend_points(uuid, integer, text, uuid, text),
  public.restore_points(uuid, integer, text, text, uuid),
  public.revoke_points(uuid, integer, text, text, uuid),
  public.get_point_summary(uuid), public.expire_points(integer), public.find_point_member(text)
from public, anon, authenticated, service_role;
grant execute on function public.grant_points(uuid, text, integer, timestamptz, text, text, uuid, text, uuid),
  public.spend_points(uuid, integer, text, uuid, text),
  public.restore_points(uuid, integer, text, text, uuid),
  public.revoke_points(uuid, integer, text, text, uuid),
  public.get_point_summary(uuid), public.expire_points(integer), public.find_point_member(text)
to service_role;

-- 포인트 호출을 중지한 뒤 실행한다. 잠금 뒤 재검사하여 새 내역이 끼어들지 못하게 한다.
-- BEGIN ROLLBACK SQL
-- begin;
-- set local lock_timeout = '5s';
-- lock table public.point_accounts, public.point_lots, public.point_transactions,
--   public.point_transaction_lots in access exclusive mode;
-- do $guard$
-- begin
--   if exists (select 1 from public.point_transactions)
--     or exists (select 1 from public.point_lots) then
--     raise exception 'POINT_LEDGER_ROLLBACK_HAS_HISTORY';
--   end if;
-- end;
-- $guard$;
-- drop function public.find_point_member(text), public.expire_points(integer), public.get_point_summary(uuid),
--   public.revoke_points(uuid, integer, text, text, uuid), public.restore_points(uuid, integer, text, text, uuid),
--   public.spend_points(uuid, integer, text, uuid, text),
--   public.grant_points(uuid, text, integer, timestamptz, text, text, uuid, text, uuid);
-- drop function private.take_points(uuid, integer, text, text, text, uuid, text, uuid),
--   private.check_point_credit(uuid, integer, timestamptz),
--   private.point_existing_request(text, uuid, text, integer, text, uuid, text, uuid, uuid, text),
--   private.lock_point_account(uuid, boolean);
-- drop table public.point_transaction_lots, public.point_transactions, public.point_lots, public.point_accounts;
-- commit;
-- END ROLLBACK SQL
