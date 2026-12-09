-- 부분 환불 대기와 반영이 끝난 상담권은 새 질문에 사용할 수 없다.
alter table public.saju_chat_passes
  drop constraint saju_chat_passes_payment_status_check,
  drop constraint saju_chat_passes_paid_check,
  add constraint saju_chat_passes_payment_status_check check (
    payment_status in ('pending', 'paid', 'cancelled', 'refunded', 'refund_pending', 'partially_refunded')
  ),
  add constraint saju_chat_passes_paid_check check (
    payment_status not in ('paid', 'refund_pending', 'partially_refunded')
    or (paid_at is not null and expires_at is not null)
  );

-- 주문과 같은 보관 기간을 적용한다. 검토자 ID는 탈퇴와 별개로 기록한다.
create table public.saju_chat_partial_refunds (
  id uuid primary key,
  order_id uuid not null references public.saju_chat_orders (id) on delete cascade,
  reviewed_by uuid not null,
  received_at timestamptz not null check (pg_catalog.isfinite(received_at)),
  eligibility_basis text not null check (eligibility_basis ~ '[^[:space:]]'),
  questions_to_revoke integer check (questions_to_revoke > 0),
  expected_amount integer check (expected_amount > 0),
  portone_cancellation_id text unique check (portone_cancellation_id ~ '[^[:space:]]'),
  applied_at timestamptz,
  voided_at timestamptz,
  created_at timestamptz not null default pg_catalog.now(),
  check ((questions_to_revoke is null) = (expected_amount is null)),
  check ((applied_at is null) = (portone_cancellation_id is null)),
  check (applied_at is null or (expected_amount is not null and voided_at is null))
);

create index saju_chat_partial_refunds_order_id_idx
on public.saju_chat_partial_refunds (order_id);

create unique index saju_chat_partial_refunds_active_order_idx
on public.saju_chat_partial_refunds (order_id) where voided_at is null;

alter table public.saju_chat_partial_refunds enable row level security;

create policy saju_chat_partial_refunds_service_role
on public.saju_chat_partial_refunds
for all to service_role
using (true) with check (true);

revoke all on public.saju_chat_partial_refunds from public, anon, authenticated, service_role;
grant select, insert, update on public.saju_chat_partial_refunds to service_role;

create function public.prepare_saju_chat_partial_refund(
  p_order_id uuid,
  p_refund_id uuid,
  p_admin_id uuid,
  p_received_at timestamptz,
  p_eligibility_basis text
)
returns public.saju_chat_partial_refunds
language plpgsql
security invoker
set search_path = ''
as $$
declare
  chat_order public.saju_chat_orders%rowtype;
  issued_pass public.saju_chat_passes%rowtype;
  refund public.saju_chat_partial_refunds%rowtype;
  remaining_questions integer;
  refund_amount integer;
begin
  -- 발급·전액 환불과 같은 주문 잠금으로 한 주문의 처리를 직렬화한다.
  select * into chat_order
  from public.saju_chat_orders
  where id = p_order_id
  for no key update;

  if not found or p_refund_id is null then
    raise exception 'PARTIAL_REFUND_INVALID_STATE';
  end if;

  select * into refund
  from public.saju_chat_partial_refunds
  where id = p_refund_id;

  if refund.order_id is distinct from p_order_id and refund.id is not null then
    raise exception 'PARTIAL_REFUND_INVALID_STATE';
  end if;

  if refund.voided_at is not null or refund.expected_amount is not null then
    return refund;
  end if;

  -- 기간 파기가 상담권을 먼저 잠글 수 있으므로, 겹치면 55P03으로 재시도한다.
  select * into issued_pass
  from public.saju_chat_passes
  where order_id = p_order_id
  for no key update nowait;

  if not found or chat_order.payment_status <> 'paid'
    or issued_pass.payment_id is distinct from chat_order.payment_id
    or issued_pass.amount is distinct from chat_order.amount
    or issued_pass.payment_status <> (case when refund.id is null then 'paid' else 'refund_pending' end)
  then
    raise exception 'PARTIAL_REFUND_INVALID_STATE';
  end if;

  if refund.id is null then
    insert into public.saju_chat_partial_refunds (
      id, order_id, reviewed_by, received_at, eligibility_basis
    ) values (
      p_refund_id, p_order_id, p_admin_id, p_received_at, p_eligibility_basis
    )
    on conflict do nothing
    returning * into refund;

    if not found then
      raise exception 'PARTIAL_REFUND_INVALID_STATE';
    end if;

    update public.saju_chat_passes
    set payment_status = 'refund_pending'
    where id = issued_pass.id;
  end if;

  -- 이미 차감한 질문은 답변 저장이나 횟수 복구가 끝날 때까지 기다린다.
  if exists (
    select 1 from public.saju_chat_pass_uses
    where pass_id = issued_pass.id and status = 'consumed'
  ) then
    return refund;
  end if;

  -- 사용 수에는 차감 기록을 만들기 전 제공한 답변도 포함된다.
  remaining_questions := issued_pass.questions_total - issued_pass.questions_used;

  if issued_pass.questions_used in (0, issued_pass.questions_total) then
    update public.saju_chat_passes
    set payment_status = 'paid'
    where id = issued_pass.id;

    update public.saju_chat_partial_refunds
    set voided_at = pg_catalog.now()
    where id = refund.id
    returning * into refund;

    return refund;
  end if;

  refund_amount := chat_order.amount::bigint * remaining_questions / issued_pass.questions_total;

  update public.saju_chat_partial_refunds
  set questions_to_revoke = remaining_questions, expected_amount = refund_amount
  where id = refund.id
  returning * into refund;

  return refund;
end;
$$;

-- 포트원에서 확인한 단일 취소가 준비된 금액과 일치할 때만 반영한다.
create function public.apply_saju_chat_partial_refund(
  p_refund_id uuid,
  p_payment_id text,
  p_cancellation_id text,
  p_cancelled_amount integer,
  p_cancelled_total integer
)
returns public.saju_chat_partial_refunds
language plpgsql
security invoker
set search_path = ''
as $$
declare
  chat_order public.saju_chat_orders%rowtype;
  refund public.saju_chat_partial_refunds%rowtype;
begin
  select * into chat_order
  from public.saju_chat_orders
  where id = (
    select order_id from public.saju_chat_partial_refunds where id = p_refund_id
  )
  for no key update;

  if not found then
    raise exception 'PARTIAL_REFUND_INVALID_STATE';
  end if;

  select * into refund
  from public.saju_chat_partial_refunds
  where id = p_refund_id and order_id = chat_order.id;

  if not found or refund.expected_amount is null or refund.voided_at is not null then
    raise exception 'PARTIAL_REFUND_INVALID_STATE';
  end if;

  if chat_order.payment_id is distinct from p_payment_id
    or p_cancellation_id is null or p_cancellation_id !~ '[^[:space:]]'
    or refund.expected_amount is distinct from p_cancelled_amount
    or refund.expected_amount is distinct from p_cancelled_total
    or (refund.applied_at is not null and refund.portone_cancellation_id is distinct from p_cancellation_id)
  then
    raise exception 'PARTIAL_REFUND_PAYMENT_MISMATCH';
  end if;

  if refund.applied_at is not null then
    return refund;
  end if;

  perform id
  from public.saju_chat_passes
  where order_id = chat_order.id and payment_status = 'refund_pending'
    and payment_id = chat_order.payment_id and amount = chat_order.amount
  for no key update nowait;

  if not found or chat_order.payment_status <> 'paid' then
    raise exception 'PARTIAL_REFUND_INVALID_STATE';
  end if;

  begin
    update public.saju_chat_partial_refunds
    set applied_at = pg_catalog.now(), portone_cancellation_id = p_cancellation_id
    where id = refund.id
    returning * into refund;
  exception when unique_violation then
    raise exception 'PARTIAL_REFUND_PAYMENT_MISMATCH';
  end;

  update public.saju_chat_passes
  set payment_status = 'partially_refunded'
  where order_id = chat_order.id;

  return refund;
end;
$$;

create function public.void_saju_chat_partial_refund(p_refund_id uuid)
returns public.saju_chat_partial_refunds
language plpgsql
security invoker
set search_path = ''
as $$
declare
  chat_order public.saju_chat_orders%rowtype;
  refund public.saju_chat_partial_refunds%rowtype;
begin
  select * into chat_order
  from public.saju_chat_orders
  where id = (
    select order_id from public.saju_chat_partial_refunds where id = p_refund_id
  )
  for no key update;

  if not found then
    raise exception 'PARTIAL_REFUND_INVALID_STATE';
  end if;

  select * into refund
  from public.saju_chat_partial_refunds
  where id = p_refund_id and order_id = chat_order.id;

  if not found or refund.applied_at is not null then
    raise exception 'PARTIAL_REFUND_INVALID_STATE';
  end if;

  if refund.voided_at is not null then
    return refund;
  end if;

  perform id
  from public.saju_chat_passes
  where order_id = chat_order.id and payment_status = 'refund_pending'
  for no key update nowait;

  if not found or chat_order.payment_status <> 'paid' then
    raise exception 'PARTIAL_REFUND_INVALID_STATE';
  end if;

  update public.saju_chat_passes
  set payment_status = 'paid'
  where order_id = chat_order.id;

  update public.saju_chat_partial_refunds
  set voided_at = pg_catalog.now()
  where id = refund.id
  returning * into refund;

  return refund;
end;
$$;

revoke all on function
  public.prepare_saju_chat_partial_refund(uuid, uuid, uuid, timestamptz, text),
  public.apply_saju_chat_partial_refund(uuid, text, text, integer, integer),
  public.void_saju_chat_partial_refund(uuid)
from public, anon, authenticated, service_role;

grant execute on function
  public.prepare_saju_chat_partial_refund(uuid, uuid, uuid, timestamptz, text),
  public.apply_saju_chat_partial_refund(uuid, text, text, integer, integer),
  public.void_saju_chat_partial_refund(uuid)
to service_role;

-- PG의 전액 환불을 확인한 서버가 호출한다. 금액은 주문과 같은 통화 단위다.
create or replace function public.apply_saju_chat_full_refund(
  p_order_id uuid,
  p_payment_id text,
  p_refunded_amount integer
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  chat_order public.saju_chat_orders%rowtype;
  issued_pass public.saju_chat_passes%rowtype;
begin
  -- 발급 함수와 같은 주문 잠금을 잡은 뒤 연결된 상담권을 찾는다.
  select * into chat_order
  from public.saju_chat_orders
  where id = p_order_id
  for no key update;

  if not found then
    raise exception 'SAJU_CHAT_ORDER_NOT_FOUND';
  end if;

  if chat_order.payment_id is distinct from p_payment_id
    or chat_order.amount is distinct from p_refunded_amount
  then
    raise exception 'SAJU_CHAT_REFUND_PAYMENT_MISMATCH';
  end if;

  if chat_order.payment_status not in ('paid', 'refunded') then
    raise exception 'SAJU_CHAT_ORDER_NOT_PAID';
  end if;

  -- 보관 기간 정리가 상담권을 먼저 잠글 수 있다. 잠금이 겹치면 55P03으로 중단해 재시도한다.
  select * into issued_pass
  from public.saju_chat_passes
  where order_id = chat_order.id
  for no key update nowait;

  if found then
    -- 허용 상태를 두 가지로 유지해 부분 환불 대기와 완료를 모두 차단한다.
    if issued_pass.payment_id is distinct from chat_order.payment_id
      or issued_pass.amount is distinct from chat_order.amount
      or issued_pass.payment_status not in ('paid', 'refunded')
    then
      raise exception 'SAJU_CHAT_REFUND_PASS_MISMATCH';
    end if;

    update public.saju_chat_passes
    set payment_status = 'refunded'
    where id = issued_pass.id and payment_status = 'paid';
  end if;

  -- 미발급 주문에도 환불을 남겨 이후 발급을 막는다.
  update public.saju_chat_orders
  set payment_status = 'refunded'
  where id = chat_order.id and payment_status = 'paid';
end;
$$;
