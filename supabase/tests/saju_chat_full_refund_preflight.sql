-- 20261208120000까지 적용된 DB에서 관리자 역할로 이 파일 전체를 실행한다.
-- SAJU_CHAT_FULL_REFUND_PREFLIGHT_OK가 나오면 이어서 롤백 확인 SQL을 실행한다.
begin;
set local lock_timeout = '2s';

-- EXACT MIGRATION: 20261208130000_saju_chat_full_refund.sql
-- PG의 전액 환불을 확인한 서버가 호출한다. 금액은 주문과 같은 통화 단위다.
create function public.apply_saju_chat_full_refund(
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

revoke all on function public.apply_saju_chat_full_refund(uuid, text, integer)
from public, anon, authenticated, service_role;
grant execute on function public.apply_saju_chat_full_refund(uuid, text, integer)
to service_role;

-- END EXACT MIGRATION

do $verify$
declare
  member_id uuid := gen_random_uuid();
  prefix text := 'saju-chat-full-refund-preflight-' || replace(member_id::text, '-', '');
  issued_order_id uuid := gen_random_uuid();
  unissued_order_id uuid := gen_random_uuid();
  unpaid_order_id uuid := gen_random_uuid();
  unknown_order_id uuid := gen_random_uuid();
  approved_at timestamptz := now() - interval '1 hour';
  refund_rpc regprocedure := 'public.apply_saju_chat_full_refund(uuid,text,integer)'::regprocedure;
  issued_pass_id uuid;
  test_case record;
  order_before jsonb;
  pass_before jsonb;
  order_after jsonb;
  pass_after jsonb;
  thread_id uuid;
  message_id uuid;
begin
  if not has_function_privilege('service_role', refund_rpc, 'EXECUTE')
    or has_function_privilege('anon', refund_rpc, 'EXECUTE')
    or has_function_privilege('authenticated', refund_rpc, 'EXECUTE')
    or exists (
      select 1 from pg_proc as proc
      cross join lateral aclexplode(proc.proacl) as acl
      where proc.oid = refund_rpc and acl.grantee = 0 and acl.privilege_type = 'EXECUTE'
    )
  then
    raise exception '환불 함수 권한 확인 실패';
  end if;

  insert into auth.users (id, email) values (member_id, prefix || '@example.invalid');

  set local role service_role;
  insert into public.saju_chat_orders (
    id, user_id, request_key, payment_id, amount, currency, payment_status, paid_at
  ) values
    (issued_order_id, member_id, prefix || '-issued', prefix || '-issued', 9900, 'KRW', 'paid', approved_at),
    (unissued_order_id, member_id, prefix || '-unissued', prefix || '-unissued', 9900, 'KRW', 'paid', approved_at),
    (unpaid_order_id, member_id, prefix || '-unpaid', prefix || '-unpaid', 9900, 'KRW', 'pending', null);

  issued_pass_id := (public.issue_saju_chat_pass(issued_order_id)).id;
  perform 1 from public.consume_saju_chat_pass(member_id)
  where pass_id = issued_pass_id and remaining = 9;
  if not found then
    raise exception '환불 전 상담권 차감 확인 실패';
  end if;

  insert into public.saju_chat_threads (user_id, character_key, gender, birth_input, chart, chart_version)
  values (member_id, 'mago', 'female', '{}', '{}', 'refund-preflight')
  returning id into thread_id;
  insert into public.saju_chat_messages (thread_id, role, content, pass_id)
  values (thread_id, 'user', '{"text":"환불 검사"}', issued_pass_id)
  returning id into message_id;

  select to_jsonb(o) into order_before from public.saju_chat_orders as o where o.id = issued_order_id;
  select to_jsonb(p) into pass_before from public.saju_chat_passes as p where p.id = issued_pass_id;

  for test_case in
    select * from (values
      (unknown_order_id, prefix || '-issued', 9900, 'SAJU_CHAT_ORDER_NOT_FOUND'),
      (issued_order_id, prefix || '-unissued', 9900, 'SAJU_CHAT_REFUND_PAYMENT_MISMATCH'),
      (issued_order_id, null, 9900, 'SAJU_CHAT_REFUND_PAYMENT_MISMATCH'),
      (issued_order_id, prefix || '-issued', 9899, 'SAJU_CHAT_REFUND_PAYMENT_MISMATCH'),
      (issued_order_id, prefix || '-issued', 9901, 'SAJU_CHAT_REFUND_PAYMENT_MISMATCH'),
      (issued_order_id, prefix || '-issued', null, 'SAJU_CHAT_REFUND_PAYMENT_MISMATCH'),
      (unpaid_order_id, prefix || '-unpaid', 9900, 'SAJU_CHAT_ORDER_NOT_PAID')
    ) as cases(order_id, payment_id, amount, expected)
  loop
    begin
      perform public.apply_saju_chat_full_refund(test_case.order_id, test_case.payment_id, test_case.amount);
      raise exception '예상한 환불 거절이 발생하지 않음';
    exception when raise_exception then
      if sqlerrm <> test_case.expected then
        raise;
      end if;
    end;
  end loop;

  if (select to_jsonb(o) from public.saju_chat_orders as o where o.id = issued_order_id) is distinct from order_before
    or (select to_jsonb(p) from public.saju_chat_passes as p where p.id = issued_pass_id) is distinct from pass_before
  then
    raise exception '잘못된 환불 요청이 주문 또는 상담권을 변경함';
  end if;

  perform public.apply_saju_chat_full_refund(issued_order_id, prefix || '-issued', 9900);
  select to_jsonb(o) into order_after from public.saju_chat_orders as o where o.id = issued_order_id;
  select to_jsonb(p) into pass_after from public.saju_chat_passes as p where p.id = issued_pass_id;

  if order_after ->> 'payment_status' is distinct from 'refunded'
    or pass_after ->> 'payment_status' is distinct from 'refunded'
    or order_after - 'payment_status' - 'updated_at' is distinct from order_before - 'payment_status' - 'updated_at'
    or pass_after - 'payment_status' - 'updated_at' is distinct from pass_before - 'payment_status' - 'updated_at'
    or not exists (
      select 1 from public.saju_chat_messages
      where id = message_id and pass_id = issued_pass_id and content = '{"text":"환불 검사"}'
    )
  then
    raise exception '주문과 상담권의 환불 상태 또는 결제·사용 기록 확인 실패';
  end if;

  perform public.apply_saju_chat_full_refund(issued_order_id, prefix || '-issued', 9900);
  if exists (select 1 from public.consume_saju_chat_pass(member_id))
    or (select to_jsonb(o) from public.saju_chat_orders as o where o.id = issued_order_id) is distinct from order_after
    or (select to_jsonb(p) from public.saju_chat_passes as p where p.id = issued_pass_id) is distinct from pass_after
  then
    raise exception '환불 재시도 또는 환불 후 차감 차단 확인 실패';
  end if;

  perform public.apply_saju_chat_full_refund(unissued_order_id, prefix || '-unissued', 9900);
  perform public.apply_saju_chat_full_refund(unissued_order_id, prefix || '-unissued', 9900);
  begin
    perform public.issue_saju_chat_pass(unissued_order_id);
    raise exception '환불 주문에서 상담권이 발급됨';
  exception when raise_exception then
    if sqlerrm <> 'SAJU_CHAT_ORDER_NOT_PAID' then
      raise;
    end if;
  end;

  if (select payment_status from public.saju_chat_orders where id = unissued_order_id) is distinct from 'refunded'
    or exists (select 1 from public.saju_chat_passes where order_id = unissued_order_id)
  then
    raise exception '미발급 주문 환불 확인 실패';
  end if;
  reset role;
end;
$verify$;

rollback;
select 'SAJU_CHAT_FULL_REFUND_PREFLIGHT_OK' as result;
