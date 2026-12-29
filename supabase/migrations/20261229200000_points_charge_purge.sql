create index point_charge_orders_cancelled_created_idx
  on public.point_charge_orders (created_at, id) where payment_status = 'cancelled';

create function public.purge_point_charge_orders(p_now timestamptz)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted_count integer;
begin
  if p_now is null or not pg_catalog.isfinite(p_now)
    or p_now > pg_catalog.clock_timestamp()
  then
    raise exception 'POINT_INVALID_INPUT';
  end if;

  -- 주문 시각부터 30일(720시간)이 지난 취소 주문만 지운다.
  with expired as (
    select o.id from public.point_charge_orders o
    where o.payment_status = 'cancelled' and o.created_at < p_now - interval '720 hours'
    order by o.created_at, o.id
    for update skip locked
  )
  delete from public.point_charge_orders o
  using expired where o.id = expired.id;

  get diagnostics v_deleted_count = row_count;
  return v_deleted_count;
end;
$$;

revoke all on function public.purge_point_charge_orders(timestamptz)
from public, anon, authenticated, service_role;
grant execute on function public.purge_point_charge_orders(timestamptz) to service_role;

-- 이미 삭제된 주문은 이 SQL로 복원되지 않는다.
-- BEGIN ROLLBACK SQL
-- begin;
-- drop function public.purge_point_charge_orders(timestamptz);
-- drop index public.point_charge_orders_cancelled_created_idx;
-- commit;
-- END ROLLBACK SQL
