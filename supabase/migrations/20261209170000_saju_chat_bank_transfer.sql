-- 상담권 무통장입금과 송금 환불 기록을 추가한다.
alter table public.saju_chat_orders
  alter column payment_id drop not null,
  add column payment_method text not null default 'portone_test',
  add column depositor_name text,
  add column deposit_due_at timestamptz,
  add column character_key text,
  add column deposit_confirmed_by uuid,
  add constraint saju_chat_orders_character_key_fkey
    foreign key (character_key) references public.saju_characters (key),
  add constraint saju_chat_orders_payment_method_check check (
    (payment_method = 'portone_test' and payment_id is not null)
    or (
      payment_method = 'bank_transfer' and payment_id is null
      and depositor_name is not null and depositor_name ~ '[^[:space:]]'
      and deposit_due_at is not null and character_key is not null
      and (deposit_confirmed_by is not null) = (payment_status in ('paid', 'refunded'))
    )
  ),
  add constraint saju_chat_orders_deposit_due_at_check check (
    payment_method <> 'bank_transfer' or (
      pg_catalog.isfinite(deposit_due_at)
      and deposit_due_at > created_at
      and deposit_due_at <= created_at + interval '24 hours'
    )
  );

create index saju_chat_orders_pending_deposit_due_at_idx
on public.saju_chat_orders (deposit_due_at)
where payment_method = 'bank_transfer' and payment_status = 'pending';

-- 기존 주문 외래키의 cascade로 송금 기록도 결제일 기준 5년 보관 후 함께 지운다.
alter table public.saju_chat_partial_refunds
  add column refund_kind text not null default 'partial',
  add column bank_refund_reference text,
  add column applied_by uuid,
  drop constraint saju_chat_partial_refunds_check1,
  drop constraint saju_chat_partial_refunds_questions_to_revoke_check,
  add constraint saju_chat_partial_refunds_refund_kind_check
    check (refund_kind in ('partial', 'full')),
  add constraint saju_chat_partial_refunds_questions_to_revoke_check check (
    questions_to_revoke > 0 or (refund_kind = 'full' and questions_to_revoke = 0)
  ),
  add constraint saju_chat_partial_refunds_bank_refund_reference_key
    unique (bank_refund_reference),
  add constraint saju_chat_partial_refunds_payment_evidence_check check (
    (applied_at is null and pg_catalog.num_nonnulls(portone_cancellation_id, bank_refund_reference) = 0)
    or (
      applied_at is not null
      and pg_catalog.num_nonnulls(portone_cancellation_id, bank_refund_reference) = 1
      and (bank_refund_reference is null or (
        bank_refund_reference ~ '[^[:space:]]'
        and bank_refund_reference = pg_catalog.btrim(bank_refund_reference)
        and applied_by is not null
      ))
    )
  );

create function private.check_saju_chat_refund_payment_method()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  order_method text;
begin
  -- 환불 기록을 직접 쓰는 경우에도 주문의 결제 수단 변경과 겹치지 않게 한다.
  select payment_method into order_method
  from public.saju_chat_orders
  where id = new.order_id
  for share nowait;

  if (order_method is distinct from 'bank_transfer'
      and (new.refund_kind = 'full' or new.bank_refund_reference is not null))
    or (order_method is distinct from 'portone_test' and new.portone_cancellation_id is not null)
  then
    raise check_violation using
      message = 'SAJU_CHAT_REFUND_PAYMENT_METHOD_MISMATCH',
      constraint = 'saju_chat_refund_payment_method_check';
  end if;

  return new;
end;
$$;

create trigger saju_chat_refund_payment_method_check
before insert or update of order_id, refund_kind, bank_refund_reference, portone_cancellation_id
on public.saju_chat_partial_refunds
for each row execute function private.check_saju_chat_refund_payment_method();

create function private.check_saju_chat_order_payment_method_change()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.saju_chat_partial_refunds where order_id = old.id
  ) then
    raise check_violation using
      message = 'SAJU_CHAT_REFUND_PAYMENT_METHOD_MISMATCH',
      constraint = 'saju_chat_order_payment_method_change_check';
  end if;

  return new;
end;
$$;

create trigger saju_chat_order_payment_method_change_check
before update of payment_method on public.saju_chat_orders
for each row
when (old.payment_method is distinct from new.payment_method)
execute function private.check_saju_chat_order_payment_method_change();

create or replace function public.issue_saju_chat_pass(p_order_id uuid)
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

  if issued_pass.payment_status = 'refund_pending' or exists (
    select 1 from public.saju_chat_partial_refunds
    where order_id = chat_order.id and voided_at is null
      and (applied_at is null or issued_pass.id is null)
  ) then
    raise exception 'SAJU_CHAT_ORDER_REFUND_LOCKED';
  end if;

  if issued_pass.id is not null then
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

create function public.confirm_saju_chat_order_deposit(p_order_id uuid, p_admin_id uuid)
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
  if p_admin_id is null then
    raise exception 'SAJU_CHAT_ORDER_INVALID_ADMIN';
  end if;

  -- 발급 및 회원 탈퇴와 같은 순서로 회원부터 잠근다.
  select member.id into member_id
  from auth.users as member
  where member.id = (
    select user_id from public.saju_chat_orders where id = p_order_id
  )
  for key share;

  select * into chat_order
  from public.saju_chat_orders
  where id = p_order_id
  for no key update;

  if not found then
    raise exception 'SAJU_CHAT_ORDER_NOT_FOUND';
  end if;

  if chat_order.payment_method <> 'bank_transfer'
    or chat_order.amount <> 9900 or chat_order.currency <> 'KRW'
  then
    raise exception 'SAJU_CHAT_ORDER_INVALID_PAYMENT';
  end if;

  if chat_order.payment_status in ('paid', 'refunded') then
    select * into issued_pass from public.saju_chat_passes where order_id = chat_order.id;
    if found then
      return issued_pass;
    end if;
  end if;

  if chat_order.payment_status <> 'pending' then
    raise exception 'SAJU_CHAT_ORDER_NOT_PENDING';
  end if;

  if member_id is null or chat_order.user_id is distinct from member_id then
    raise exception 'SAJU_CHAT_ORDER_NO_MEMBER';
  end if;

  -- 기한이 지났더라도 취소되기 전까지는 실제 입금을 확인할 수 있다.
  update public.saju_chat_orders
  set payment_status = 'paid', paid_at = pg_catalog.clock_timestamp(),
    deposit_confirmed_by = p_admin_id
  where id = chat_order.id;

  return public.issue_saju_chat_pass(chat_order.id);
end;
$$;

create function public.expire_saju_chat_unpaid_orders(p_now timestamptz)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  cancelled_count integer;
begin
  if p_now is null or not pg_catalog.isfinite(p_now) then
    raise exception 'SAJU_CHAT_ORDER_INVALID_EXPIRY_TIME';
  end if;

  update public.saju_chat_orders
  set payment_status = 'cancelled'
  where payment_method = 'bank_transfer' and payment_status = 'pending'
    and deposit_due_at <= p_now - interval '72 hours';
  get diagnostics cancelled_count = row_count;
  return cancelled_count;
end;
$$;

create function private.prepare_saju_chat_refund(
  p_order_id uuid,
  p_refund_id uuid,
  p_admin_id uuid,
  p_received_at timestamptz,
  p_eligibility_basis text,
  p_refund_kind text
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

  if not found or p_refund_id is null or p_refund_kind is null
    or p_refund_kind not in ('partial', 'full')
    or (p_refund_kind = 'full' and chat_order.payment_method <> 'bank_transfer')
  then
    raise exception 'PARTIAL_REFUND_INVALID_STATE';
  end if;

  select * into refund
  from public.saju_chat_partial_refunds
  where id = p_refund_id;

  if refund.id is not null and (
    refund.order_id is distinct from p_order_id or refund.refund_kind <> p_refund_kind
  ) then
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
      id, order_id, reviewed_by, received_at, eligibility_basis, refund_kind
    ) values (
      p_refund_id, p_order_id, p_admin_id, p_received_at, p_eligibility_basis, p_refund_kind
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

  if p_refund_kind = 'partial'
    and issued_pass.questions_used in (0, issued_pass.questions_total)
  then
    update public.saju_chat_passes
    set payment_status = 'paid'
    where id = issued_pass.id;

    update public.saju_chat_partial_refunds
    set voided_at = pg_catalog.now()
    where id = refund.id
    returning * into refund;

    return refund;
  end if;

  refund_amount := case when p_refund_kind = 'full' then chat_order.amount
    else chat_order.amount::bigint * remaining_questions / issued_pass.questions_total
  end;

  update public.saju_chat_partial_refunds
  set questions_to_revoke = remaining_questions, expected_amount = refund_amount
  where id = refund.id
  returning * into refund;

  return refund;
end;
$$;

create or replace function public.prepare_saju_chat_partial_refund(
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
begin
  return private.prepare_saju_chat_refund(
    p_order_id, p_refund_id, p_admin_id, p_received_at, p_eligibility_basis, 'partial'
  );
end;
$$;

create function public.prepare_saju_chat_full_refund(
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
begin
  -- 전액 환불 자격은 검토 사유로 남긴다. DB는 질문 종료 뒤 주문 전액을 확정한다.
  return private.prepare_saju_chat_refund(
    p_order_id, p_refund_id, p_admin_id, p_received_at, p_eligibility_basis, 'full'
  );
end;
$$;

-- 기존 void_saju_chat_partial_refund는 같은 잠금을 사용해 두 종류의 준비를 모두 취소한다.

create or replace function public.apply_saju_chat_partial_refund(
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

  if not found or refund.refund_kind <> 'partial'
    or refund.expected_amount is null or refund.voided_at is not null
  then
    raise exception 'PARTIAL_REFUND_INVALID_STATE';
  end if;

  if chat_order.payment_method <> 'portone_test'
    or chat_order.payment_id is distinct from p_payment_id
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

  if chat_order.payment_method <> 'portone_test'
    or chat_order.payment_id is distinct from p_payment_id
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

create function private.apply_saju_chat_bank_refund(
  p_refund_id uuid,
  p_bank_refund_reference text,
  p_refunded_amount integer,
  p_admin_id uuid,
  p_refund_kind text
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
  refund_reference text := pg_catalog.btrim(p_bank_refund_reference);
begin
  select * into chat_order
  from public.saju_chat_orders
  where id = (
    select order_id from public.saju_chat_partial_refunds where id = p_refund_id
  )
  for no key update;

  if not found or chat_order.payment_method <> 'bank_transfer' then
    raise exception 'BANK_REFUND_INVALID_STATE';
  end if;

  select * into refund
  from public.saju_chat_partial_refunds
  where id = p_refund_id and order_id = chat_order.id;

  if not found or refund.refund_kind is distinct from p_refund_kind
    or refund.expected_amount is null or refund.voided_at is not null
  then
    raise exception 'BANK_REFUND_INVALID_STATE';
  end if;

  if refund_reference is null or refund_reference !~ '[^[:space:]]'
    or p_admin_id is null or refund.expected_amount is distinct from p_refunded_amount
    or (refund.applied_at is not null and refund.bank_refund_reference is distinct from refund_reference)
  then
    raise exception 'BANK_REFUND_PAYMENT_MISMATCH';
  end if;

  if refund.applied_at is not null then
    return refund;
  end if;

  select * into issued_pass
  from public.saju_chat_passes
  where order_id = chat_order.id
  for no key update nowait;

  if not found or chat_order.payment_status <> 'paid'
    or issued_pass.payment_status <> 'refund_pending'
    or issued_pass.payment_id is not null or issued_pass.amount <> chat_order.amount
    or refund.questions_to_revoke <> issued_pass.questions_total - issued_pass.questions_used
    or exists (
      select 1 from public.saju_chat_pass_uses
      where pass_id = issued_pass.id and status = 'consumed'
    )
  then
    raise exception 'BANK_REFUND_INVALID_STATE';
  end if;

  begin
    update public.saju_chat_partial_refunds
    set applied_at = pg_catalog.clock_timestamp(), bank_refund_reference = refund_reference,
      applied_by = p_admin_id
    where id = refund.id
    returning * into refund;
  exception when unique_violation then
    raise exception 'BANK_REFUND_PAYMENT_MISMATCH';
  end;

  update public.saju_chat_passes
  set payment_status = case when p_refund_kind = 'full' then 'refunded' else 'partially_refunded' end
  where id = issued_pass.id;

  if p_refund_kind = 'full' then
    update public.saju_chat_orders set payment_status = 'refunded' where id = chat_order.id;
  end if;

  return refund;
end;
$$;

create function public.apply_saju_chat_bank_full_refund(
  p_refund_id uuid,
  p_bank_refund_reference text,
  p_refunded_amount integer,
  p_admin_id uuid
)
returns public.saju_chat_partial_refunds
language plpgsql
security invoker
set search_path = ''
as $$
begin
  return private.apply_saju_chat_bank_refund(
    p_refund_id, p_bank_refund_reference, p_refunded_amount, p_admin_id, 'full'
  );
end;
$$;

create function public.apply_saju_chat_bank_partial_refund(
  p_refund_id uuid,
  p_bank_refund_reference text,
  p_refunded_amount integer,
  p_admin_id uuid
)
returns public.saju_chat_partial_refunds
language plpgsql
security invoker
set search_path = ''
as $$
begin
  return private.apply_saju_chat_bank_refund(
    p_refund_id, p_bank_refund_reference, p_refunded_amount, p_admin_id, 'partial'
  );
end;
$$;

create or replace function public.consume_saju_chat_pass(
  p_user_id uuid,
  p_now timestamptz default pg_catalog.now()
)
returns table (pass_id uuid, remaining integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  chosen_id uuid;
begin
  select candidate.id
  into chosen_id
  from public.saju_chat_passes as candidate
  where candidate.user_id = p_user_id
    and candidate.payment_status = 'paid'
    and candidate.expires_at > p_now
    and candidate.questions_used < candidate.questions_total
    -- 은행 결제 건은 진행 중인 질문을 추적하는 요청 ID 차감 경로만 사용한다.
    and not exists (
      select 1 from public.saju_chat_orders
      where id = candidate.order_id and payment_method = 'bank_transfer'
    )
  order by candidate.expires_at asc
  for update skip locked
  limit 1;

  if chosen_id is null then
    return;
  end if;

  return query
  update public.saju_chat_passes as pass
  set questions_used = pass.questions_used + 1
  where pass.id = chosen_id
  returning pass.id, pass.questions_total - pass.questions_used;
end;
$$;

create or replace function public.release_saju_chat_pass(p_pass_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  next_remaining integer;
begin
  update public.saju_chat_passes as pass
  set questions_used = pass.questions_used - 1
  where pass.id = p_pass_id
    and pass.questions_used > 0
    and not exists (
      select 1 from public.saju_chat_orders
      where id = pass.order_id and payment_method = 'bank_transfer'
    )
  returning pass.questions_total - pass.questions_used
  into next_remaining;

  if not found then
    return null;
  end if;

  return next_remaining;
end;
$$;

create or replace function public.consume_saju_chat_pass_use(
  p_request_id uuid,
  p_user_id uuid,
  p_thread_id uuid,
  p_now timestamptz default pg_catalog.now()
)
returns table (pass_id uuid, remaining integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  pass_use public.saju_chat_pass_uses%rowtype;
  chosen_id uuid;
begin
  -- 아직 행이 없는 요청도 같은 ID의 첫 차감을 기다리게 한다.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('saju_chat_pass_use:' || p_request_id::text, 0)
  );

  select * into pass_use
  from public.saju_chat_pass_uses as uses
  where uses.request_id = p_request_id
  for update;

  if found then
    if pass_use.user_id is distinct from p_user_id then
      raise exception 'SAJU_CHAT_PASS_USE_MISMATCH';
    end if;

    if pass_use.status <> 'consumed' then
      raise exception 'SAJU_CHAT_PASS_USE_SETTLED';
    end if;

    return query
    select pass.id, pass.questions_total - pass.questions_used
    from public.saju_chat_passes as pass
    where pass.id = pass_use.pass_id;
    return;
  end if;

  -- 파기 함수와 같은 순서로 대화방을 잡은 뒤 상담권을 고른다.
  perform thread.id
  from public.saju_chat_threads as thread
  where thread.id = p_thread_id
  for key share;

  select candidate.id into chosen_id
  from public.saju_chat_passes as candidate
  where candidate.user_id = p_user_id
    and candidate.payment_status = 'paid'
    and candidate.expires_at > p_now
    and candidate.questions_used < candidate.questions_total
    and not exists (
      select 1 from public.saju_chat_partial_refunds
      where order_id = candidate.order_id and voided_at is null
    )
  order by candidate.expires_at asc
  for update skip locked
  limit 1;

  if not found then
    return;
  end if;

  insert into public.saju_chat_pass_uses (request_id, pass_id, user_id, thread_id)
  values (p_request_id, chosen_id, p_user_id, p_thread_id);

  return query
  update public.saju_chat_passes as pass
  set questions_used = pass.questions_used + 1
  where pass.id = chosen_id
  returning pass.id, pass.questions_total - pass.questions_used;
end;
$$;

revoke all on function
  private.check_saju_chat_refund_payment_method(),
  private.check_saju_chat_order_payment_method_change(),
  public.confirm_saju_chat_order_deposit(uuid, uuid),
  public.expire_saju_chat_unpaid_orders(timestamptz),
  private.prepare_saju_chat_refund(uuid, uuid, uuid, timestamptz, text, text),
  public.prepare_saju_chat_full_refund(uuid, uuid, uuid, timestamptz, text),
  private.apply_saju_chat_bank_refund(uuid, text, integer, uuid, text),
  public.apply_saju_chat_bank_full_refund(uuid, text, integer, uuid),
  public.apply_saju_chat_bank_partial_refund(uuid, text, integer, uuid)
from public, anon, authenticated, service_role;

grant execute on function
  private.check_saju_chat_refund_payment_method(),
  private.check_saju_chat_order_payment_method_change(),
  public.confirm_saju_chat_order_deposit(uuid, uuid),
  public.expire_saju_chat_unpaid_orders(timestamptz),
  private.prepare_saju_chat_refund(uuid, uuid, uuid, timestamptz, text, text),
  public.prepare_saju_chat_full_refund(uuid, uuid, uuid, timestamptz, text),
  private.apply_saju_chat_bank_refund(uuid, text, integer, uuid, text),
  public.apply_saju_chat_bank_full_refund(uuid, text, integer, uuid),
  public.apply_saju_chat_bank_partial_refund(uuid, text, integer, uuid)
to service_role;

-- 되돌리기: 아래 SQL의 주석을 풀어 실행한다. 은행 주문이 있으면 기록 보존을 위해 중단한다.
-- BEGIN ROLLBACK
-- begin;
--
-- lock table public.saju_chat_orders, public.saju_chat_partial_refunds in access exclusive mode;
--
-- do $$
-- begin
--   if exists (select 1 from public.saju_chat_orders where payment_method = 'bank_transfer') then
--     raise exception 'SAJU_CHAT_BANK_TRANSFER_ROLLBACK_HAS_ORDERS';
--   end if;
-- end;
-- $$;
--
-- create or replace function public.issue_saju_chat_pass(p_order_id uuid)
-- returns public.saju_chat_passes
-- language plpgsql
-- security definer
-- set search_path = ''
-- as $$
-- declare
--   member_id uuid;
--   chat_order public.saju_chat_orders%rowtype;
--   issued_pass public.saju_chat_passes%rowtype;
-- begin
--   -- 탈퇴와 같은 순서로 회원을 먼저 잠가 주문의 회원 연결 해제와 충돌하지 않게 한다.
--   select member.id into member_id
--   from auth.users as member
--   where member.id = (
--     select chat_order_owner.user_id
--     from public.saju_chat_orders as chat_order_owner
--     where chat_order_owner.id = p_order_id
--   )
--   for key share;
--
--   -- 주문 단위로 발급을 직렬화하고, 잠금을 잡은 뒤 결제와 회원 상태를 확인한다.
--   select * into chat_order
--   from public.saju_chat_orders
--   where id = p_order_id
--   for no key update;
--
--   if not found then
--     raise exception 'SAJU_CHAT_ORDER_NOT_FOUND';
--   end if;
--
--   if chat_order.payment_status <> 'paid' then
--     raise exception 'SAJU_CHAT_ORDER_NOT_PAID';
--   end if;
--
--   if member_id is null or chat_order.user_id is distinct from member_id then
--     raise exception 'SAJU_CHAT_ORDER_NO_MEMBER';
--   end if;
--
--   if chat_order.amount <> 9900 or chat_order.currency <> 'KRW' then
--     raise exception 'SAJU_CHAT_ORDER_INVALID_PAYMENT';
--   end if;
--
--   select * into issued_pass
--   from public.saju_chat_passes
--   where order_id = chat_order.id;
--
--   if found then
--     return issued_pass;
--   end if;
--
--   insert into public.saju_chat_passes (
--     order_id, user_id, amount, questions_total, payment_status, payment_id, paid_at, expires_at
--   )
--   values (
--     chat_order.id, member_id, chat_order.amount, 10, 'paid', chat_order.payment_id,
--     chat_order.paid_at, chat_order.paid_at + interval '336 hours'
--   )
--   returning * into issued_pass;
--
--   return issued_pass;
-- end;
-- $$;
--
-- create or replace function public.prepare_saju_chat_partial_refund(
--   p_order_id uuid,
--   p_refund_id uuid,
--   p_admin_id uuid,
--   p_received_at timestamptz,
--   p_eligibility_basis text
-- )
-- returns public.saju_chat_partial_refunds
-- language plpgsql
-- security invoker
-- set search_path = ''
-- as $$
-- declare
--   chat_order public.saju_chat_orders%rowtype;
--   issued_pass public.saju_chat_passes%rowtype;
--   refund public.saju_chat_partial_refunds%rowtype;
--   remaining_questions integer;
--   refund_amount integer;
-- begin
--   -- 발급·전액 환불과 같은 주문 잠금으로 한 주문의 처리를 직렬화한다.
--   select * into chat_order
--   from public.saju_chat_orders
--   where id = p_order_id
--   for no key update;
--
--   if not found or p_refund_id is null then
--     raise exception 'PARTIAL_REFUND_INVALID_STATE';
--   end if;
--
--   select * into refund
--   from public.saju_chat_partial_refunds
--   where id = p_refund_id;
--
--   if refund.order_id is distinct from p_order_id and refund.id is not null then
--     raise exception 'PARTIAL_REFUND_INVALID_STATE';
--   end if;
--
--   if refund.voided_at is not null or refund.expected_amount is not null then
--     return refund;
--   end if;
--
--   -- 기간 파기가 상담권을 먼저 잠글 수 있으므로, 겹치면 55P03으로 재시도한다.
--   select * into issued_pass
--   from public.saju_chat_passes
--   where order_id = p_order_id
--   for no key update nowait;
--
--   if not found or chat_order.payment_status <> 'paid'
--     or issued_pass.payment_id is distinct from chat_order.payment_id
--     or issued_pass.amount is distinct from chat_order.amount
--     or issued_pass.payment_status <> (case when refund.id is null then 'paid' else 'refund_pending' end)
--   then
--     raise exception 'PARTIAL_REFUND_INVALID_STATE';
--   end if;
--
--   if refund.id is null then
--     insert into public.saju_chat_partial_refunds (
--       id, order_id, reviewed_by, received_at, eligibility_basis
--     ) values (
--       p_refund_id, p_order_id, p_admin_id, p_received_at, p_eligibility_basis
--     )
--     on conflict do nothing
--     returning * into refund;
--
--     if not found then
--       raise exception 'PARTIAL_REFUND_INVALID_STATE';
--     end if;
--
--     update public.saju_chat_passes
--     set payment_status = 'refund_pending'
--     where id = issued_pass.id;
--   end if;
--
--   -- 이미 차감한 질문은 답변 저장이나 횟수 복구가 끝날 때까지 기다린다.
--   if exists (
--     select 1 from public.saju_chat_pass_uses
--     where pass_id = issued_pass.id and status = 'consumed'
--   ) then
--     return refund;
--   end if;
--
--   -- 사용 수에는 차감 기록을 만들기 전 제공한 답변도 포함된다.
--   remaining_questions := issued_pass.questions_total - issued_pass.questions_used;
--
--   if issued_pass.questions_used in (0, issued_pass.questions_total) then
--     update public.saju_chat_passes
--     set payment_status = 'paid'
--     where id = issued_pass.id;
--
--     update public.saju_chat_partial_refunds
--     set voided_at = pg_catalog.now()
--     where id = refund.id
--     returning * into refund;
--
--     return refund;
--   end if;
--
--   refund_amount := chat_order.amount::bigint * remaining_questions / issued_pass.questions_total;
--
--   update public.saju_chat_partial_refunds
--   set questions_to_revoke = remaining_questions, expected_amount = refund_amount
--   where id = refund.id
--   returning * into refund;
--
--   return refund;
-- end;
-- $$;
--
-- create or replace function public.apply_saju_chat_partial_refund(
--   p_refund_id uuid,
--   p_payment_id text,
--   p_cancellation_id text,
--   p_cancelled_amount integer,
--   p_cancelled_total integer
-- )
-- returns public.saju_chat_partial_refunds
-- language plpgsql
-- security invoker
-- set search_path = ''
-- as $$
-- declare
--   chat_order public.saju_chat_orders%rowtype;
--   refund public.saju_chat_partial_refunds%rowtype;
-- begin
--   select * into chat_order
--   from public.saju_chat_orders
--   where id = (
--     select order_id from public.saju_chat_partial_refunds where id = p_refund_id
--   )
--   for no key update;
--
--   if not found then
--     raise exception 'PARTIAL_REFUND_INVALID_STATE';
--   end if;
--
--   select * into refund
--   from public.saju_chat_partial_refunds
--   where id = p_refund_id and order_id = chat_order.id;
--
--   if not found or refund.expected_amount is null or refund.voided_at is not null then
--     raise exception 'PARTIAL_REFUND_INVALID_STATE';
--   end if;
--
--   if chat_order.payment_id is distinct from p_payment_id
--     or p_cancellation_id is null or p_cancellation_id !~ '[^[:space:]]'
--     or refund.expected_amount is distinct from p_cancelled_amount
--     or refund.expected_amount is distinct from p_cancelled_total
--     or (refund.applied_at is not null and refund.portone_cancellation_id is distinct from p_cancellation_id)
--   then
--     raise exception 'PARTIAL_REFUND_PAYMENT_MISMATCH';
--   end if;
--
--   if refund.applied_at is not null then
--     return refund;
--   end if;
--
--   perform id
--   from public.saju_chat_passes
--   where order_id = chat_order.id and payment_status = 'refund_pending'
--     and payment_id = chat_order.payment_id and amount = chat_order.amount
--   for no key update nowait;
--
--   if not found or chat_order.payment_status <> 'paid' then
--     raise exception 'PARTIAL_REFUND_INVALID_STATE';
--   end if;
--
--   begin
--     update public.saju_chat_partial_refunds
--     set applied_at = pg_catalog.now(), portone_cancellation_id = p_cancellation_id
--     where id = refund.id
--     returning * into refund;
--   exception when unique_violation then
--     raise exception 'PARTIAL_REFUND_PAYMENT_MISMATCH';
--   end;
--
--   update public.saju_chat_passes
--   set payment_status = 'partially_refunded'
--   where order_id = chat_order.id;
--
--   return refund;
-- end;
-- $$;
--
-- create or replace function public.apply_saju_chat_full_refund(
--   p_order_id uuid,
--   p_payment_id text,
--   p_refunded_amount integer
-- )
-- returns void
-- language plpgsql
-- security invoker
-- set search_path = ''
-- as $$
-- declare
--   chat_order public.saju_chat_orders%rowtype;
--   issued_pass public.saju_chat_passes%rowtype;
-- begin
--   -- 발급 함수와 같은 주문 잠금을 잡은 뒤 연결된 상담권을 찾는다.
--   select * into chat_order
--   from public.saju_chat_orders
--   where id = p_order_id
--   for no key update;
--
--   if not found then
--     raise exception 'SAJU_CHAT_ORDER_NOT_FOUND';
--   end if;
--
--   if chat_order.payment_id is distinct from p_payment_id
--     or chat_order.amount is distinct from p_refunded_amount
--   then
--     raise exception 'SAJU_CHAT_REFUND_PAYMENT_MISMATCH';
--   end if;
--
--   if chat_order.payment_status not in ('paid', 'refunded') then
--     raise exception 'SAJU_CHAT_ORDER_NOT_PAID';
--   end if;
--
--   -- 보관 기간 정리가 상담권을 먼저 잠글 수 있다. 잠금이 겹치면 55P03으로 중단해 재시도한다.
--   select * into issued_pass
--   from public.saju_chat_passes
--   where order_id = chat_order.id
--   for no key update nowait;
--
--   if found then
--     -- 허용 상태를 두 가지로 유지해 부분 환불 대기와 완료를 모두 차단한다.
--     if issued_pass.payment_id is distinct from chat_order.payment_id
--       or issued_pass.amount is distinct from chat_order.amount
--       or issued_pass.payment_status not in ('paid', 'refunded')
--     then
--       raise exception 'SAJU_CHAT_REFUND_PASS_MISMATCH';
--     end if;
--
--     update public.saju_chat_passes
--     set payment_status = 'refunded'
--     where id = issued_pass.id and payment_status = 'paid';
--   end if;
--
--   -- 미발급 주문에도 환불을 남겨 이후 발급을 막는다.
--   update public.saju_chat_orders
--   set payment_status = 'refunded'
--   where id = chat_order.id and payment_status = 'paid';
-- end;
-- $$;
--
-- create or replace function public.consume_saju_chat_pass(
--   p_user_id uuid,
--   p_now timestamptz default pg_catalog.now()
-- )
-- returns table (pass_id uuid, remaining integer)
-- language plpgsql
-- security definer
-- set search_path = ''
-- as $$
-- declare
--   chosen_id uuid;
-- begin
--   select candidate.id
--   into chosen_id
--   from public.saju_chat_passes as candidate
--   where candidate.user_id = p_user_id
--     and candidate.payment_status = 'paid'
--     and candidate.expires_at > p_now
--     and candidate.questions_used < candidate.questions_total
--   order by candidate.expires_at asc
--   for update skip locked
--   limit 1;
--
--   if chosen_id is null then
--     return;
--   end if;
--
--   return query
--   update public.saju_chat_passes as pass
--   set questions_used = pass.questions_used + 1
--   where pass.id = chosen_id
--   returning pass.id, pass.questions_total - pass.questions_used;
-- end;
-- $$;
--
-- create or replace function public.release_saju_chat_pass(p_pass_id uuid)
-- returns integer
-- language plpgsql
-- security definer
-- set search_path = ''
-- as $$
-- declare
--   next_remaining integer;
-- begin
--   update public.saju_chat_passes as pass
--   set questions_used = pass.questions_used - 1
--   where pass.id = p_pass_id
--     and pass.questions_used > 0
--   returning pass.questions_total - pass.questions_used
--   into next_remaining;
--
--   if not found then
--     return null;
--   end if;
--
--   return next_remaining;
-- end;
-- $$;
--
-- create or replace function public.consume_saju_chat_pass_use(
--   p_request_id uuid,
--   p_user_id uuid,
--   p_thread_id uuid,
--   p_now timestamptz default pg_catalog.now()
-- )
-- returns table (pass_id uuid, remaining integer)
-- language plpgsql
-- security definer
-- set search_path = ''
-- as $$
-- declare
--   pass_use public.saju_chat_pass_uses%rowtype;
--   chosen_id uuid;
-- begin
--   -- 아직 행이 없는 요청도 같은 ID의 첫 차감을 기다리게 한다.
--   perform pg_catalog.pg_advisory_xact_lock(
--     pg_catalog.hashtextextended('saju_chat_pass_use:' || p_request_id::text, 0)
--   );
--
--   select * into pass_use
--   from public.saju_chat_pass_uses as uses
--   where uses.request_id = p_request_id
--   for update;
--
--   if found then
--     if pass_use.user_id is distinct from p_user_id then
--       raise exception 'SAJU_CHAT_PASS_USE_MISMATCH';
--     end if;
--
--     if pass_use.status <> 'consumed' then
--       raise exception 'SAJU_CHAT_PASS_USE_SETTLED';
--     end if;
--
--     return query
--     select pass.id, pass.questions_total - pass.questions_used
--     from public.saju_chat_passes as pass
--     where pass.id = pass_use.pass_id;
--     return;
--   end if;
--
--   -- 파기 함수와 같은 순서로 대화방을 잡은 뒤 상담권을 고른다.
--   perform thread.id
--   from public.saju_chat_threads as thread
--   where thread.id = p_thread_id
--   for key share;
--
--   select candidate.id into chosen_id
--   from public.saju_chat_passes as candidate
--   where candidate.user_id = p_user_id
--     and candidate.payment_status = 'paid'
--     and candidate.expires_at > p_now
--     and candidate.questions_used < candidate.questions_total
--   order by candidate.expires_at asc
--   for update skip locked
--   limit 1;
--
--   if not found then
--     return;
--   end if;
--
--   insert into public.saju_chat_pass_uses (request_id, pass_id, user_id, thread_id)
--   values (p_request_id, chosen_id, p_user_id, p_thread_id);
--
--   return query
--   update public.saju_chat_passes as pass
--   set questions_used = pass.questions_used + 1
--   where pass.id = chosen_id
--   returning pass.id, pass.questions_total - pass.questions_used;
-- end;
-- $$;
--
-- drop trigger saju_chat_refund_payment_method_check on public.saju_chat_partial_refunds;
-- drop trigger saju_chat_order_payment_method_change_check on public.saju_chat_orders;
--
-- drop function public.apply_saju_chat_bank_partial_refund(uuid, text, integer, uuid);
-- drop function public.apply_saju_chat_bank_full_refund(uuid, text, integer, uuid);
-- drop function private.apply_saju_chat_bank_refund(uuid, text, integer, uuid, text);
-- drop function public.prepare_saju_chat_full_refund(uuid, uuid, uuid, timestamptz, text);
-- drop function private.prepare_saju_chat_refund(uuid, uuid, uuid, timestamptz, text, text);
-- drop function public.expire_saju_chat_unpaid_orders(timestamptz);
-- drop function public.confirm_saju_chat_order_deposit(uuid, uuid);
-- drop function private.check_saju_chat_order_payment_method_change();
-- drop function private.check_saju_chat_refund_payment_method();
--
-- alter table public.saju_chat_partial_refunds
--   drop constraint saju_chat_partial_refunds_payment_evidence_check,
--   drop constraint saju_chat_partial_refunds_questions_to_revoke_check,
--   drop column bank_refund_reference,
--   drop column refund_kind,
--   drop column applied_by,
--   add constraint saju_chat_partial_refunds_questions_to_revoke_check check (questions_to_revoke > 0),
--   add constraint saju_chat_partial_refunds_check1
--     check ((applied_at is null) = (portone_cancellation_id is null));
--
-- drop index public.saju_chat_orders_pending_deposit_due_at_idx;
--
-- alter table public.saju_chat_orders
--   drop column payment_method,
--   drop column depositor_name,
--   drop column deposit_due_at,
--   drop column character_key,
--   drop column deposit_confirmed_by,
--   alter column payment_id set not null;
--
-- commit;
-- END ROLLBACK
