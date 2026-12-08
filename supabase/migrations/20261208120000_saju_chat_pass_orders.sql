-- 포트원 검증을 마친 서버가 결제 정보를 저장한 뒤 별도 호출로 상담권을 발급한다.
create table public.saju_chat_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  request_key text not null unique check (btrim(request_key) <> ''),
  payment_id text not null unique check (btrim(payment_id) <> ''),
  amount integer not null check (amount > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  payment_status text not null default 'pending'
    check (payment_status in ('pending', 'paid', 'cancelled', 'refunded')),
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint saju_chat_orders_paid_at_check check (
    (payment_status in ('paid', 'refunded') and paid_at is not null and isfinite(paid_at))
    or (payment_status in ('pending', 'cancelled') and paid_at is null)
  )
);

create index saju_chat_orders_user_id_idx
on public.saju_chat_orders (user_id);

create index saju_chat_orders_unpaid_created_at_idx
on public.saju_chat_orders (created_at) where paid_at is null;

create index saju_chat_orders_paid_at_idx
on public.saju_chat_orders (paid_at) where paid_at is not null;

create trigger saju_chat_orders_set_updated_at
before update on public.saju_chat_orders
for each row execute function private.set_updated_at();

alter table public.saju_chat_orders enable row level security;

create policy saju_chat_orders_service_role
on public.saju_chat_orders
for all to service_role
using (true) with check (true);

revoke all on public.saju_chat_orders from public, anon, authenticated, service_role;
grant select, insert, update on public.saju_chat_orders to service_role;

-- 기존 상담권은 order_id가 null인 채로 사용한다.
alter table public.saju_chat_passes
add column order_id uuid unique references public.saju_chat_orders (id) on delete cascade;

create function public.issue_saju_chat_pass(p_order_id uuid)
returns public.saju_chat_passes
language plpgsql
security definer
set search_path = ''
as $$
declare
  member_id uuid;
  chat_order public.saju_chat_orders%rowtype;
  issued_pass public.saju_chat_passes%rowtype;
begin
  -- 탈퇴와 같은 순서로 회원을 먼저 잠가 주문의 회원 연결 해제와 충돌하지 않게 한다.
  select member.id into member_id
  from auth.users as member
  where member.id = (
    select chat_order_owner.user_id
    from public.saju_chat_orders as chat_order_owner
    where chat_order_owner.id = p_order_id
  )
  for key share;

  -- 주문 단위로 발급을 직렬화하고, 잠금을 잡은 뒤 결제와 회원 상태를 확인한다.
  select * into chat_order
  from public.saju_chat_orders
  where id = p_order_id
  for no key update;

  if not found then
    raise exception 'SAJU_CHAT_ORDER_NOT_FOUND';
  end if;

  if chat_order.payment_status <> 'paid' then
    raise exception 'SAJU_CHAT_ORDER_NOT_PAID';
  end if;

  if member_id is null or chat_order.user_id is distinct from member_id then
    raise exception 'SAJU_CHAT_ORDER_NO_MEMBER';
  end if;

  if chat_order.amount <> 9900 or chat_order.currency <> 'KRW' then
    raise exception 'SAJU_CHAT_ORDER_INVALID_PAYMENT';
  end if;

  select * into issued_pass
  from public.saju_chat_passes
  where order_id = chat_order.id;

  if found then
    return issued_pass;
  end if;

  insert into public.saju_chat_passes (
    order_id, user_id, amount, questions_total, payment_status, payment_id, paid_at, expires_at
  )
  values (
    chat_order.id, member_id, chat_order.amount, 10, 'paid', chat_order.payment_id,
    chat_order.paid_at, chat_order.paid_at + interval '336 hours'
  )
  returning * into issued_pass;

  return issued_pass;
end;
$$;

revoke all on function public.issue_saju_chat_pass(uuid)
from public, anon, authenticated, service_role;
grant execute on function public.issue_saju_chat_pass(uuid) to service_role;

create or replace function public.purge_saju_chat_retention(
  p_now timestamptz default pg_catalog.now()
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  chat_threads_deleted integer := 0;
  unpaid_passes_deleted integer := 0;
  old_passes_deleted integer := 0;
  free_attempts_deleted integer := 0;
begin
  delete from public.saju_chat_threads
  where last_used_at < p_now - interval '1 year';
  get diagnostics chat_threads_deleted = row_count;

  delete from public.saju_chat_passes
  where payment_status in ('pending', 'cancelled')
    and paid_at is null
    and created_at < p_now - interval '30 days';
  get diagnostics unpaid_passes_deleted = row_count;

  delete from public.saju_chat_passes
  where paid_at < p_now - interval '5 years';
  get diagnostics old_passes_deleted = row_count;

  delete from public.saju_chat_free_attempts
  where created_at < p_now - interval '24 hours';
  get diagnostics free_attempts_deleted = row_count;

  -- 발급 실패로 상담권이 없는 주문도 같은 보관 기간을 적용한다.
  delete from public.saju_chat_orders
  where paid_at is null
    and created_at < p_now - interval '30 days';

  delete from public.saju_chat_orders
  where paid_at < p_now - interval '5 years';

  return pg_catalog.jsonb_build_object(
    'chat_threads_deleted', chat_threads_deleted,
    'unpaid_passes_deleted', unpaid_passes_deleted,
    'old_passes_deleted', old_passes_deleted,
    'free_attempts_deleted', free_attempts_deleted
  );
end;
$$;

revoke all on function public.purge_saju_chat_retention(timestamptz)
from public, anon, authenticated;
grant execute on function public.purge_saju_chat_retention(timestamptz) to service_role;
