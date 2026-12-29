-- 상담권 주문과 포인트 차감·환불을 한 트랜잭션에서 처리한다.
alter table public.saju_chat_orders
  drop constraint saju_chat_orders_payment_method_check,
  add constraint saju_chat_orders_payment_method_check check (
    (payment_method in ('portone_test', 'portone_live') and payment_id is not null)
    or (
      payment_method = 'bank_transfer' and payment_id is null
      and depositor_name is not null and depositor_name ~ '[^[:space:]]'
      and deposit_due_at is not null and character_key is not null
      and (deposit_confirmed_by is not null) = (payment_status in ('paid', 'refunded'))
    )
    or (
      payment_method in ('kcp_test', 'kcp_live') and payment_id is not null
      and depositor_name is null and deposit_due_at is null and deposit_confirmed_by is null
    )
    or (
      payment_method = 'points' and payment_status in ('paid', 'refunded')
      and payment_id is null and depositor_name is null
      and deposit_due_at is null and deposit_confirmed_by is null
    )
  );

-- 주문 파기는 환불 행만 지운다. 참조하는 쪽에서 삭제하므로 장부에는 전파되지 않는다.
alter table public.saju_chat_partial_refunds
  add column point_restore_id uuid unique references public.point_transactions (id),
  drop constraint saju_chat_partial_refunds_payment_evidence_check,
  add constraint saju_chat_partial_refunds_payment_evidence_check check (
    (applied_at is null and
      pg_catalog.num_nonnulls(portone_cancellation_id, bank_refund_reference, point_restore_id) = 0)
    or (
      applied_at is not null
      and pg_catalog.num_nonnulls(portone_cancellation_id, bank_refund_reference, point_restore_id) = 1
      and (bank_refund_reference is null or (
        bank_refund_reference ~ '[^[:space:]]'
        and bank_refund_reference = pg_catalog.btrim(bank_refund_reference)
        and applied_by is not null
      ))
      and (point_restore_id is null or applied_by is not null)
    )
  );

create or replace function private.check_saju_chat_refund_payment_method()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  order_method text;
begin
  select payment_method into order_method
  from public.saju_chat_orders
  where id = new.order_id
  for share nowait;

  if (new.refund_kind = 'full' and (order_method is null or order_method not in ('bank_transfer', 'points')))
    or (new.bank_refund_reference is not null and order_method is distinct from 'bank_transfer')
    or (new.portone_cancellation_id is not null
      and (order_method is null or order_method not in ('portone_test', 'kcp_test', 'kcp_live')))
    or (new.point_restore_id is not null and order_method is distinct from 'points')
  then
    raise check_violation using
      message = 'SAJU_CHAT_REFUND_PAYMENT_METHOD_MISMATCH',
      constraint = 'saju_chat_refund_payment_method_check';
  end if;

  return new;
end;
$$;

create or replace trigger saju_chat_refund_payment_method_check
before insert or update of order_id, refund_kind, bank_refund_reference, portone_cancellation_id, point_restore_id
on public.saju_chat_partial_refunds
for each row execute function private.check_saju_chat_refund_payment_method();

create or replace function private.prepare_saju_chat_refund(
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
    or (p_refund_kind = 'full' and chat_order.payment_method not in ('bank_transfer', 'points'))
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

create function public.create_point_saju_chat_pass(p_request_key uuid, p_user_id uuid)
returns table (order_id uuid, pass_id uuid, expires_at timestamptz, replayed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  chat_order public.saju_chat_orders%rowtype;
  issued_pass public.saju_chat_passes%rowtype;
begin
  -- 장부가 회원을 먼저 잠근다. 이 잠금 아래에서는 새 주문만 쓰고 기존 주문은 읽기만 한다.
  if private.lock_point_account(p_user_id, false) is null then
    raise exception 'POINT_BALANCE_INSUFFICIENT';
  end if;
  if p_request_key is null then
    raise exception 'POINT_INVALID_INPUT';
  end if;

  select * into chat_order
  from public.saju_chat_orders
  where request_key = p_request_key::text;

  if not found then
    insert into public.saju_chat_orders (
      request_key, user_id, amount, currency, payment_method, payment_status, paid_at
    ) values (
      p_request_key::text, p_user_id, 9900, 'KRW', 'points', 'paid', pg_catalog.clock_timestamp()
    )
    on conflict (request_key) do nothing
    returning * into chat_order;

    if found then
      perform public.spend_points(
        p_user_id, chat_order.amount, 'saju_chat_order', chat_order.id, 'saju_chat_order:' || chat_order.id
      );
      issued_pass := public.issue_saju_chat_pass(chat_order.id);
      return query select chat_order.id, issued_pass.id, issued_pass.expires_at, false;
      return;
    end if;

    -- 다른 회원이나 다른 결제 경로가 같은 요청 키를 먼저 넣었을 수 있다.
    select * into chat_order
    from public.saju_chat_orders
    where request_key = p_request_key::text;
  end if;

  if chat_order.id is null or chat_order.user_id is distinct from p_user_id
    or chat_order.payment_method is distinct from 'points'
  then
    raise exception 'POINT_REQUEST_CONFLICT';
  end if;

  select * into issued_pass
  from public.saju_chat_passes as pass
  where pass.order_id = chat_order.id;

  if not found then
    raise exception 'POINT_REQUEST_CONFLICT';
  end if;

  return query select chat_order.id, issued_pass.id, issued_pass.expires_at, true;
end;
$$;

create function public.apply_saju_chat_point_refund(p_refund_id uuid, p_admin_id uuid)
returns public.saju_chat_partial_refunds
language plpgsql
security definer
set search_path = ''
as $$
declare
  member_id uuid;
  chat_order public.saju_chat_orders%rowtype;
  issued_pass public.saju_chat_passes%rowtype;
  refund public.saju_chat_partial_refunds%rowtype;
  spend_id uuid;
  restore_id uuid;
begin
  if not exists (select 1 from public.profiles where id = p_admin_id and role = 'admin') then
    raise exception 'POINT_REFUND_INVALID_ADMIN';
  end if;

  select member.id into member_id
  from auth.users as member
  join public.saju_chat_orders as orders on orders.user_id = member.id
  join public.saju_chat_partial_refunds as refunds on refunds.order_id = orders.id
  where refunds.id = p_refund_id
  for key share of member;

  select * into chat_order
  from public.saju_chat_orders
  where id = (
    select order_id from public.saju_chat_partial_refunds where id = p_refund_id
  )
  for no key update;

  if not found or chat_order.payment_method <> 'points'
    or chat_order.user_id is distinct from member_id
  then
    raise exception 'POINT_REFUND_INVALID_STATE';
  end if;

  select * into refund
  from public.saju_chat_partial_refunds
  where id = p_refund_id and order_id = chat_order.id
  for no key update;

  if not found or refund.expected_amount is null or refund.voided_at is not null then
    raise exception 'POINT_REFUND_INVALID_STATE';
  end if;

  if refund.applied_at is not null then
    return refund;
  end if;

  -- 기간 파기는 반대로 상담권을 먼저 지운다. 잠금이 겹치면 기다리지 않고 재시도한다.
  select * into issued_pass
  from public.saju_chat_passes
  where order_id = chat_order.id
  for no key update nowait;

  if not found or chat_order.payment_status <> 'paid'
    or issued_pass.payment_status <> 'refund_pending'
    or issued_pass.payment_id is not null or issued_pass.amount <> chat_order.amount
    or refund.questions_to_revoke is distinct from issued_pass.questions_total - issued_pass.questions_used
    or exists (
      select 1 from public.saju_chat_pass_uses
      where pass_id = issued_pass.id and status = 'consumed'
    )
  then
    raise exception 'POINT_REFUND_INVALID_STATE';
  end if;

  -- 탈퇴 후에도 주문 ID와 원래 사용 거래가 남는다. restore_points가 마지막으로 계정을 잠근다.
  select points.id into spend_id
  from public.point_transactions as points
  join public.point_accounts as account on account.id = points.account_id
  where points.type = 'spend' and points.ref_type = 'saju_chat_order'
    and points.ref_id = chat_order.id
    and points.paid_amount + points.free_amount = chat_order.amount
    and account.user_id is not distinct from member_id;

  if not found then
    raise exception 'POINT_SPEND_NOT_FOUND';
  end if;

  restore_id := public.restore_points(
    spend_id, refund.expected_amount, 'AI 대화 상담권 환불', 'saju_chat_refund:' || refund.id, p_admin_id
  );

  update public.saju_chat_partial_refunds
  set applied_at = pg_catalog.clock_timestamp(), point_restore_id = restore_id, applied_by = p_admin_id
  where id = refund.id
  returning * into refund;

  update public.saju_chat_passes
  set payment_status = case when refund.refund_kind = 'full' then 'refunded' else 'partially_refunded' end
  where id = issued_pass.id;

  if refund.refund_kind = 'full' then
    update public.saju_chat_orders set payment_status = 'refunded' where id = chat_order.id;
  end if;

  return refund;
end;
$$;

revoke all on function
  public.create_point_saju_chat_pass(uuid, uuid),
  public.apply_saju_chat_point_refund(uuid, uuid)
from public, anon, authenticated, service_role;

grant execute on function
  public.create_point_saju_chat_pass(uuid, uuid),
  public.apply_saju_chat_point_refund(uuid, uuid)
to service_role;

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
    -- 환불이 답변 완료를 기다려야 하는 주문은 요청 ID 차감 경로만 사용한다.
    and not exists (
      select 1 from public.saju_chat_orders
      where id = candidate.order_id and payment_method in ('bank_transfer', 'points')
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
      where id = pass.order_id and payment_method in ('bank_transfer', 'points')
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

  -- 사용 기록의 회원 외래키가 필요한 잠금을 대화방·상담권보다 먼저 잡는다.
  perform 1 from auth.users where id = p_user_id for key share;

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

-- BEGIN ROLLBACK SQL
-- begin;
-- lock table public.saju_chat_orders, public.saju_chat_partial_refunds in access exclusive mode;
-- do $guard$
-- begin
--   if exists (select 1 from public.saju_chat_orders where payment_method = 'points') then
--     raise exception 'POINTS_SAJU_CHAT_ROLLBACK_HAS_ORDERS';
--   end if;
-- end;
-- $guard$;
--
-- drop function public.create_point_saju_chat_pass(uuid, uuid);
-- drop function public.apply_saju_chat_point_refund(uuid, uuid);
--
-- create or replace trigger saju_chat_refund_payment_method_check
-- before insert or update of order_id, refund_kind, bank_refund_reference, portone_cancellation_id
-- on public.saju_chat_partial_refunds
-- for each row execute function private.check_saju_chat_refund_payment_method();
--
-- alter table public.saju_chat_partial_refunds
--   drop constraint saju_chat_partial_refunds_payment_evidence_check,
--   drop column point_restore_id,
--   add constraint saju_chat_partial_refunds_payment_evidence_check check (
--     (applied_at is null and pg_catalog.num_nonnulls(portone_cancellation_id, bank_refund_reference) = 0)
--     or (
--       applied_at is not null
--       and pg_catalog.num_nonnulls(portone_cancellation_id, bank_refund_reference) = 1
--       and (bank_refund_reference is null or (
--         bank_refund_reference ~ '[^[:space:]]'
--         and bank_refund_reference = pg_catalog.btrim(bank_refund_reference)
--         and applied_by is not null
--       ))
--     )
--   );
--
-- alter table public.saju_chat_orders
--   drop constraint saju_chat_orders_payment_method_check,
--   add constraint saju_chat_orders_payment_method_check check (
--     (payment_method in ('portone_test', 'portone_live') and payment_id is not null)
--     or (
--       payment_method = 'bank_transfer' and payment_id is null
--       and depositor_name is not null and depositor_name ~ '[^[:space:]]'
--       and deposit_due_at is not null and character_key is not null
--       and (deposit_confirmed_by is not null) = (payment_status in ('paid', 'refunded'))
--     )
--     or (
--       payment_method in ('kcp_test', 'kcp_live') and payment_id is not null
--       and depositor_name is null and deposit_due_at is null and deposit_confirmed_by is null
--     )
--   );
--
-- create or replace function private.check_saju_chat_refund_payment_method()
-- returns trigger
-- language plpgsql
-- security invoker
-- set search_path = ''
-- as $$
-- declare
--   order_method text;
-- begin
--   -- 환불 기록을 직접 쓰는 경우에도 주문의 결제 수단 변경과 겹치지 않게 한다.
--   select payment_method into order_method
--   from public.saju_chat_orders
--   where id = new.order_id
--   for share nowait;
--
--   if (order_method is distinct from 'bank_transfer'
--       and (new.refund_kind = 'full' or new.bank_refund_reference is not null))
--     or (new.portone_cancellation_id is not null
--       and (order_method is null or order_method not in ('portone_test', 'kcp_test', 'kcp_live')))
--   then
--     raise check_violation using
--       message = 'SAJU_CHAT_REFUND_PAYMENT_METHOD_MISMATCH',
--       constraint = 'saju_chat_refund_payment_method_check';
--   end if;
--
--   return new;
-- end;
-- $$;
--
-- do $restore$
-- declare
--   change record;
--   definition text;
--   restored text;
-- begin
--   for change in
--     select * from (values
--       ('private.prepare_saju_chat_refund(uuid,uuid,uuid,timestamptz,text,text)'::regprocedure,
--        $old$chat_order.payment_method not in ('bank_transfer', 'points')$old$,
--        $new$chat_order.payment_method <> 'bank_transfer'$new$),
--       ('public.consume_saju_chat_pass(uuid,timestamptz)'::regprocedure,
--        $old$-- 환불이 답변 완료를 기다려야 하는 주문은 요청 ID 차감 경로만 사용한다.$old$,
--        $new$-- 은행 결제 건은 진행 중인 질문을 추적하는 요청 ID 차감 경로만 사용한다.$new$),
--       ('public.consume_saju_chat_pass(uuid,timestamptz)'::regprocedure,
--        $old$payment_method in ('bank_transfer', 'points')$old$, $new$payment_method = 'bank_transfer'$new$),
--       ('public.release_saju_chat_pass(uuid)'::regprocedure,
--        $old$payment_method in ('bank_transfer', 'points')$old$, $new$payment_method = 'bank_transfer'$new$),
--       ('public.consume_saju_chat_pass_use(uuid,uuid,uuid,timestamptz)'::regprocedure,
--        $old$  -- 사용 기록의 회원 외래키가 필요한 잠금을 대화방·상담권보다 먼저 잡는다.
--   perform 1 from auth.users where id = p_user_id for key share;
--
-- $old$, '')
--     ) as edits(signature, before_text, after_text)
--   loop
--     definition := pg_catalog.replace(pg_catalog.pg_get_functiondef(change.signature), E'\r\n', E'\n');
--     restored := pg_catalog.replace(definition,
--       pg_catalog.replace(change.before_text, E'\r\n', E'\n'), change.after_text);
--     if restored = definition then
--       raise exception 'POINTS_SAJU_CHAT_ROLLBACK_FUNCTION_CHANGED: %', change.signature;
--     end if;
--     execute restored;
--   end loop;
-- end;
-- $restore$;
-- commit;
-- END ROLLBACK SQL
