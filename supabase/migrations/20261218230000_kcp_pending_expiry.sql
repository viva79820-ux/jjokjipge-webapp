-- 복귀 없이 닫힌 결제창만 정리한다. 승인 시작 건은 관리자 확인 대상으로 남긴다.
create function public.expire_saju_kcp_pending_orders(p_now timestamptz)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  cancelled_count integer;
begin
  if p_now is null or not pg_catalog.isfinite(p_now) then
    raise exception 'KCP_PENDING_INVALID_EXPIRY_TIME';
  end if;

  update public.saju_orders
  set payment_status = 'cancelled'
  where payment_method in ('kcp_test', 'kcp_live')
    and payment_status = 'pending'
    and kcp_tno is null
    and kcp_approval_started_at is null
    and created_at <= p_now - interval '1 hour';
  get diagnostics cancelled_count = row_count;
  return cancelled_count;
end;
$$;

create function public.expire_saju_chat_kcp_pending_orders(p_now timestamptz)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  cancelled_count integer;
begin
  if p_now is null or not pg_catalog.isfinite(p_now) then
    raise exception 'KCP_PENDING_INVALID_EXPIRY_TIME';
  end if;

  update public.saju_chat_orders
  set payment_status = 'cancelled'
  where payment_method in ('kcp_test', 'kcp_live')
    and payment_status = 'pending'
    and kcp_tno is null
    and kcp_approval_started_at is null
    and created_at <= p_now - interval '1 hour';
  get diagnostics cancelled_count = row_count;
  return cancelled_count;
end;
$$;

create function public.expire_shop_kcp_pending_orders(p_now timestamptz)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  cancelled_count integer;
begin
  if p_now is null or not pg_catalog.isfinite(p_now) then
    raise exception 'KCP_PENDING_INVALID_EXPIRY_TIME';
  end if;

  -- abandon_shop_kcp_order와 같이 상태만 바꾸고, 취소 시각은 기존 트리거가 기록한다.
  update public.orders
  set status = 'cancelled'
  where payment_method in ('kcp_test', 'kcp_live')
    and status = 'pending_payment'
    and kcp_tno is null
    and kcp_approval_started_at is null
    and created_at <= p_now - interval '1 hour';
  get diagnostics cancelled_count = row_count;
  return cancelled_count;
end;
$$;

revoke all on function
  public.expire_saju_kcp_pending_orders(timestamptz),
  public.expire_saju_chat_kcp_pending_orders(timestamptz),
  public.expire_shop_kcp_pending_orders(timestamptz)
from public, anon, authenticated, service_role;

grant execute on function
  public.expire_saju_kcp_pending_orders(timestamptz),
  public.expire_saju_chat_kcp_pending_orders(timestamptz),
  public.expire_shop_kcp_pending_orders(timestamptz)
to service_role;

-- 되돌리기: 호출을 중지한 뒤 함수를 삭제한다. 이미 취소된 주문의 상태는 복원하지 않는다.
-- drop function public.expire_saju_kcp_pending_orders(timestamptz);
-- drop function public.expire_saju_chat_kcp_pending_orders(timestamptz);
-- drop function public.expire_shop_kcp_pending_orders(timestamptz);
