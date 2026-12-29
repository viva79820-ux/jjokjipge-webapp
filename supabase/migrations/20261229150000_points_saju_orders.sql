-- 결과지 주문과 포인트 차감·환불은 각각 한 트랜잭션에서 처리한다.
alter table public.saju_orders
  drop constraint saju_orders_payment_method_check,
  add constraint saju_orders_payment_method_check check (
    payment_method in ('portone_test', 'portone_live', 'bank_transfer', 'kcp_test', 'kcp_live', 'points')
    and (payment_method not in ('kcp_test', 'kcp_live') or payment_id is not null)
  ),
  add constraint saju_orders_points_check check (
    payment_method <> 'points' or (
      payment_status in ('paid', 'refunded')
      and payment_id is null
      and paid_at is not null
      and expires_at is not null
    )
  );

-- SELECT RLS는 그대로 적용한다. 잠금 대기 뒤에는 방금 확정된 결제 상태를 비교한다.
create function private.saju_order_payment_status_unchanged(p_order_id uuid, p_payment_status text)
returns boolean
language sql
volatile
security invoker
set search_path = ''
as $$
  select exists (
    select 1 from public.saju_orders o
    where o.id = p_order_id and o.payment_status = p_payment_status
  );
$$;

revoke all on function private.saju_order_payment_status_unchanged(uuid, text)
from public, anon, authenticated, service_role;
grant execute on function private.saju_order_payment_status_unchanged(uuid, text) to authenticated;

alter policy saju_orders_update_status_admin on public.saju_orders
with check (
  (select private.is_admin())
  and (
    payment_method <> 'points'
    or private.saju_order_payment_status_unchanged(id, payment_status)
  )
);

create function public.create_point_saju_order(
  p_request_key uuid, p_user_id uuid, p_product_id uuid, p_amount integer, p_target_year smallint,
  p_customer_name text, p_customer_phone text, p_gender text, p_birth_input jsonb,
  p_chart jsonb, p_chart_version text, p_consent_version text
)
returns table (
  order_id uuid, order_no text, paid_at timestamptz, expires_at timestamptz, replayed boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.saju_orders%rowtype;
  v_product public.saju_products%rowtype;
  v_paid_at timestamptz;
begin
  -- 재요청은 계정 잠금 아래서 먼저 읽되, 환불 중인 기존 주문을 잠그지 않는다.
  if private.lock_point_account(p_user_id, false) is null then
    raise exception 'POINT_BALANCE_INSUFFICIENT';
  end if;
  select o.* into v_order from public.saju_orders o where o.request_key = p_request_key;
  if found then
    if v_order.payment_method <> 'points'
      or (v_order.user_id, v_order.product_id, v_order.amount) is distinct from
        (p_user_id, p_product_id, p_amount)
    then
      raise exception 'POINT_REQUEST_CONFLICT';
    end if;
    return query select v_order.id, v_order.order_no, v_order.paid_at, v_order.expires_at, true;
    return;
  end if;

  select p.* into v_product from public.saju_products p
  where p.id = p_product_id and p.is_visible for share;
  if not found then
    raise exception 'POINT_PRODUCT_UNAVAILABLE';
  end if;
  if v_product.price is distinct from p_amount then
    raise exception 'POINT_PRICE_CHANGED';
  end if;

  v_paid_at := pg_catalog.clock_timestamp();
  insert into public.saju_orders as o (
    request_key, product_id, product_name, amount, target_year, user_id,
    customer_name, customer_phone, gender, birth_input, chart, chart_version,
    payment_status, payment_method, paid_at, expires_at, consent_at, consent_version
  ) values (
    p_request_key, v_product.id, v_product.name, v_product.price, p_target_year,
    p_user_id, p_customer_name, p_customer_phone, p_gender, p_birth_input, p_chart, p_chart_version,
    'paid', 'points', v_paid_at,
    ((v_paid_at at time zone 'Asia/Seoul') + interval '1 year') at time zone 'Asia/Seoul',
    v_paid_at, p_consent_version
  ) on conflict (request_key) do nothing returning o.* into v_order;
  if not found then
    raise exception 'POINT_REQUEST_CONFLICT';
  end if;

  perform public.spend_points(
    p_user_id, v_product.price, 'saju_order', v_order.id, 'saju_order:' || v_order.id
  );
  return query select v_order.id, v_order.order_no, v_order.paid_at, v_order.expires_at, false;
end;
$$;

create function public.refund_point_saju_order(p_order_id uuid, p_admin_id uuid)
returns table (order_id uuid, restored_amount integer, replayed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.saju_orders%rowtype;
  v_spend_id uuid;
begin
  if not exists (select 1 from public.profiles p where p.id = p_admin_id and p.role = 'admin') then
    raise exception using errcode = '42501', message = 'POINT_ADMIN_REQUIRED';
  end if;
  -- 탈퇴와 같은 순서로 회원을 먼저 잠근다. 탈퇴한 주문은 원래 장부에 복원한다.
  perform 1 from auth.users u join public.saju_orders o on o.user_id = u.id
  where o.id = p_order_id and o.payment_method = 'points' for key share of u;
  select o.* into v_order from public.saju_orders o where o.id = p_order_id for no key update;
  if not found or v_order.payment_method <> 'points'
    or v_order.payment_status not in ('paid', 'refunded') then
    raise exception 'POINT_SAJU_ORDER_INVALID_STATE';
  end if;
  if v_order.payment_status = 'refunded' then
    return query select v_order.id, v_order.amount, true;
    return;
  end if;

  select t.id into v_spend_id
  from public.point_transactions t
  where t.type = 'spend' and t.ref_type = 'saju_order' and t.ref_id = v_order.id
    and t.paid_amount::bigint + t.free_amount = v_order.amount;
  if not found then
    raise exception 'POINT_SPEND_NOT_FOUND';
  end if;

  -- 제공 시점과 취소 요청 등 환불 자격은 관리자 서버 호출에서 판단한다.
  perform public.restore_points(
    v_spend_id, v_order.amount, 'AI 사주 결과지 환불', 'saju_order_refund:' || v_order.id, p_admin_id
  );
  update public.saju_orders o
  set payment_status = 'refunded'
  where o.id = v_order.id;

  return query select v_order.id, v_order.amount, false;
end;
$$;

revoke all on function
  public.create_point_saju_order(uuid, uuid, uuid, integer, smallint, text, text, text, jsonb, jsonb, text, text),
  public.refund_point_saju_order(uuid, uuid)
from public, anon, authenticated, service_role;
grant execute on function
  public.create_point_saju_order(uuid, uuid, uuid, integer, smallint, text, text, text, jsonb, jsonb, text, text),
  public.refund_point_saju_order(uuid, uuid)
to service_role;

-- BEGIN ROLLBACK SQL
-- begin;
-- set local lock_timeout = '5s';
-- lock table public.saju_orders in access exclusive mode;
-- do $guard$
-- begin
--   if exists (select 1 from public.saju_orders where payment_method = 'points') then
--     raise exception 'POINTS_SAJU_ORDERS_ROLLBACK_HAS_HISTORY';
--   end if;
-- end;
-- $guard$;
-- alter policy saju_orders_update_status_admin on public.saju_orders
-- with check ((select private.is_admin()));
-- drop function private.saju_order_payment_status_unchanged(uuid, text),
--   public.refund_point_saju_order(uuid, uuid),
--   public.create_point_saju_order(uuid, uuid, uuid, integer, smallint, text, text, text, jsonb, jsonb, text, text);
-- alter table public.saju_orders
--   drop constraint saju_orders_points_check,
--   drop constraint saju_orders_payment_method_check,
--   add constraint saju_orders_payment_method_check check (
--     payment_method in ('portone_test', 'portone_live', 'bank_transfer', 'kcp_test', 'kcp_live')
--     and (payment_method not in ('kcp_test', 'kcp_live') or payment_id is not null)
--   );
-- commit;
-- END ROLLBACK SQL
